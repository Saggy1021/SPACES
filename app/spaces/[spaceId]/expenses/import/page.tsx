import { FileSpreadsheet, FileText, Images } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function BulkImportPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Bulk Import" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Reviewed screenshot, bank PDF, and CSV bulk imports arrive in Slice 11." />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 14 }}>
            <Images size={20} style={{ color: 'var(--crystal-white)', marginBottom: 6 }} aria-hidden="true" />
            <p className="small" style={{ fontWeight: 600 }}>Screenshots</p>
          </div>
          <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 14 }}>
            <FileText size={20} style={{ color: 'var(--platinum)', marginBottom: 6 }} aria-hidden="true" />
            <p className="small" style={{ fontWeight: 600 }}>Bank PDF</p>
          </div>
          <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 14 }}>
            <FileSpreadsheet size={20} style={{ color: 'var(--champagne)', marginBottom: 6 }} aria-hidden="true" />
            <p className="small" style={{ fontWeight: 600 }}>CSV File</p>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-full" disabled>Upload (Slice 11)</button>
      </main>
    </StitchPage>
  );
}
