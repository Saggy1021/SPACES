import { Camera, CloudUpload, FileUp } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function UploadFilePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/files`} title="Upload to Drive" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Drive uploads are disabled until Slice 3 owner OAuth and server-side validation are built." />
        <div className="scanner-frame" style={{ height: 190 }}>
          <CloudUpload size={34} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
          <p style={{ fontWeight: 600 }}>Private Google Drive Locker</p>
          <p className="muted small">Files stay private inside the owner&apos;s Spaces folder.</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-secondary" disabled><FileUp size={15} aria-hidden="true" /> Choose Files</button>
          <button type="button" className="btn btn-secondary" disabled><Camera size={15} aria-hidden="true" /> Take Photo</button>
        </div>
        <button type="button" className="btn btn-primary btn-full" disabled>Upload (Slice 3)</button>
      </main>
    </StitchPage>
  );
}
