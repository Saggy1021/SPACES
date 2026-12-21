import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceFilesData } from '@/lib/files-data';
import { getDriveConfig } from '@/lib/drive';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { UploadFileClient } from '@/components/UploadFileClient';

export const dynamic = 'force-dynamic';

export default async function UploadFilePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;
  const driveConfigured = Boolean(getDriveConfig());
  const { drive, migrationMissing } = await loadSpaceFilesData(space.id);

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/files`} title="Upload to Drive" subtitle={space.name} />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/003_files.sql in Supabase SQL Editor first." />
        ) : !driveConfigured ? (
          <PreviewBanner text="Add GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and DRIVE_TOKEN_ENCRYPTION_KEY in .env.local to enable Google Drive uploads." />
        ) : !drive.ownerIsCaller ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><ShieldAlert size={22} aria-hidden="true" /></div>
            <h2>Owner upload only (for now)</h2>
            <p>Only the owner of {space.name} can upload directly to their Google Drive until cross-member Drive brokering is enabled.</p>
          </section>
        ) : !drive.connected ? (
          <section className="stitch-card liquid-glass empty-state">
            <h2>Connect Google Drive first</h2>
            <p>Separate read/write consent for files created by Spaces (<code>drive.file</code>) is requested from Account.</p>
            <Link href="/account" className="btn btn-primary">Go to Account &amp; Drive</Link>
          </section>
        ) : (
          <UploadFileClient spaceId={space.id} />
        )}
      </main>
    </StitchPage>
  );
}
