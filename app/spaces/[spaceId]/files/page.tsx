import Link from 'next/link';
import { ArrowRightLeft, CalendarClock, Download, ExternalLink, FileText, FolderOpen, Trash2, Upload } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceFilesData } from '@/lib/files-data';
import { formatBytes } from '@/lib/files';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function FilesLockerPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { spaceId } = await params;
  const q = await searchParams;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const { files, drive, migrationMissing } = await loadSpaceFilesData(space.id);
  const filter = typeof q.filter === 'string' ? q.filter : 'all';

  let spaceFolderId: string | null = null;
  try {
    const client = await createClient();
    const { data: fRow } = await client.from('space_drive_folders').select('space_folder_id').eq('space_id', space.id).maybeSingle();
    spaceFolderId = fRow?.space_folder_id || null;
  } catch {
    spaceFolderId = null;
  }

  const filtered = files.filter(f => {
    if (filter === 'all') return true;
    if (filter === 'expiring') return Boolean(f.expiry_date);
    return f.category.toLowerCase() === filter.toLowerCase();
  });

  const isManager = space.role === 'owner' || space.role === 'admin';
  const canWrite = isManager || space.role === 'member';

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Files Locker"
          subtitle={`${space.name} · ${drive.connected ? 'Drive connected' : 'Drive not connected'}`}
          right={
            <Link href={`/spaces/${space.id}/files/expiries`} className="stitch-icon-btn" aria-label="Expiry Tracker">
              <CalendarClock size={16} aria-hidden="true" />
            </Link>
          }
        />
        <SpaceTabs spaceId={space.id} active="files" />
      </header>

      <main className="stitch-main">
        <div style={{ display: 'grid', gridTemplateColumns: spaceFolderId ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)', gap: 8 }}>
          <Link href={`/spaces/${space.id}/files/upload`} className="btn btn-primary" style={{ padding: '8px 8px', fontSize: 12 }}>
            <Upload size={13} aria-hidden="true" /> Upload
          </Link>
          <Link href={`/spaces/${space.id}/files/transfer`} className="btn btn-secondary" style={{ padding: '8px 8px', fontSize: 12 }}>
            <ArrowRightLeft size={13} aria-hidden="true" /> Transfer
          </Link>
          {spaceFolderId && (
            <a
              href={`https://drive.google.com/drive/folders/${encodeURIComponent(spaceFolderId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
              style={{ padding: '8px 8px', fontSize: 12 }}
            >
              <ExternalLink size={13} aria-hidden="true" /> Open Drive
            </a>
          )}
        </div>

        <div className="filter-row">
          {[
            { key: 'all', label: 'All' },
            { key: 'receipt', label: 'Receipts' },
            { key: 'document', label: 'Documents' },
            { key: 'photo', label: 'Photos' },
            { key: 'video', label: 'Videos' },
            { key: 'other files', label: 'Other Files' },
            { key: 'expiring', label: 'Expiring' },
          ].map(item => (
            <Link
              key={item.key}
              href={`/spaces/${space.id}/files${item.key === 'all' ? '' : `?filter=${encodeURIComponent(item.key)}`}`}
              className={`chip ${filter === item.key ? 'chip-active' : 'chip-default'}`}
            >
              {item.label}
            </Link>
          ))}
        </div>

        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/003_files.sql and 004_drive_sharing.sql in Supabase SQL Editor." />
        )}
        {!migrationMissing && !drive.connected && (
          <PreviewBanner text="Connect Google Drive from onboarding or Account to provision the Spaces folder hierarchy." />
        )}

        {filtered.length > 0 ? (
          <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
            <div className="stitch-row-list">
              {filtered.map(file => {
                const canDelete = canWrite && (isManager || file.uploaded_by === userId);
                return (
                  <div key={file.id} className="stitch-row">
                    <div className="stitch-row-left">
                      <div className="stitch-row-icon" aria-hidden="true"><FileText size={16} /></div>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {file.name}
                        </p>
                        <p className="muted small">
                          {file.category} · {formatBytes(file.size_bytes)}
                          {file.expiry_date ? ` · Exp ${file.expiry_date}` : ''}
                        </p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                      <a href={`/api/files/${file.id}/download?spaceId=${space.id}`} className="stitch-icon-btn sm" aria-label={`Download ${file.name}`}>
                        <Download size={14} aria-hidden="true" />
                      </a>
                      {canDelete && (
                        <form action={`/api/files/${file.id}/delete`} method="post">
                          <input type="hidden" name="space_id" value={space.id} />
                          <button type="submit" className="stitch-icon-btn sm" aria-label={`Delete ${file.name}`}>
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><FolderOpen size={22} aria-hidden="true" /></div>
            <h2>No files stored yet</h2>
            <p>Files uploaded here are organised inside the owner&apos;s Google Drive under Spaces/{space.name}.</p>
          </section>
        )}
      </main>
    </StitchPage>
  );
}
