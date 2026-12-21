import Link from 'next/link';
import { CalendarClock, FolderOpen, Upload } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function FilesLockerPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Files Locker"
          subtitle={`${space.name} · Google Drive`}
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
          {['All Files', 'Documents', 'Receipts', 'Expiring Soon'].map((f, i) => (
            <span key={f} className={`chip ${i === 0 ? 'chip-active' : 'chip-default'}`}>{f}</span>
          ))}
        </div>

        <PreviewBanner text="Owner-only Google Drive connection (drive.file) and private uploads arrive in Slice 3." />

        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><FolderOpen size={22} aria-hidden="true" /></div>
          <h2>No files stored yet</h2>
          <p>Receipts and private documents for {space.name} will be stored in the space owner&apos;s Google Drive folder.</p>
          <Link href={`/spaces/${space.id}/files/upload`} className="btn btn-primary">
            <Upload size={15} aria-hidden="true" /> Upload File
          </Link>
        </section>
      </main>
    </StitchPage>
  );
}
