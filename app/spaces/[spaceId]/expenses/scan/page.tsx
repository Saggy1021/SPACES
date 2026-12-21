import { Camera, ImagePlus, ScanLine } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function ReceiptScannerPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="AI Receipt Scanner" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="AI receipt extraction with review-before-save arrives in Slice 7." />

        <div className="scanner-frame">
          <ScanLine size={38} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
          <p style={{ fontWeight: 600 }}>Position receipt inside frame</p>
          <p className="muted small">Extracted amounts will always be reviewed before saving.</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-secondary" disabled><Camera size={16} aria-hidden="true" /> Camera</button>
          <button type="button" className="btn btn-secondary" disabled><ImagePlus size={16} aria-hidden="true" /> Gallery</button>
        </div>

        <section className="stitch-card liquid-glass">
          <h2 style={{ fontSize: 15, marginBottom: 6 }}>Review Extracted Details</h2>
          <p className="muted small">No receipt scanned yet.</p>
        </section>
      </main>
    </StitchPage>
  );
}
