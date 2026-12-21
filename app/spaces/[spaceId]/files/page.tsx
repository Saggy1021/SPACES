import Link from 'next/link';
import { CalendarClock, Download, FileText, FolderOpen, Trash2, Upload } from 'lucide-react';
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
        <div className="filter-row">
          {[
            { key: 'all', label: 'All Files' },
            { key: 'document', label: 'Documents' },
            { key: 'receipt', label: 'Receipts' },
            { key: 'expiring', label: 'Expiring' },
          ].map(item => (
            <Link
              key={item.key}
              href={`/spaces/${space.id}/files${item.key === 'all' ? '' : `?filter=${item.key}`}`}
              className={`chip ${filter === item.key ? 'chip-active' : 'chip-default'}`}
            >
              {item.label}
            </Link>
          ))}
        </div>

        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/003_files.sql in your Supabase SQL Editor to enable the Files Locker." />
        )}
        {!migrationMissing && !drive.connected && (
          <PreviewBanner text="Connect your Google Drive from Account to store private files inside this space owner's Drive." />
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
                      <a
                        href={`/api/files/${file.id}/download?spaceId=${space.id}`}
                        className="stitch-icon-btn sm"
                        aria-label={`Download ${file.name}`}
                      >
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
            <p>Receipts and private documents for {space.name} stay private in the owner&apos;s Google Drive folder.</p>
            <Link href={`/spaces/${space.id}/files/upload`} className="btn btn-primary">
              <Upload size={15} aria-hidden="true" /> Upload File
            </Link>
          </section>
        )}
      </main>
    </StitchPage>
  );
}
