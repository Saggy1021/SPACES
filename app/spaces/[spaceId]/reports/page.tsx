import { BarChart3 } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Reports & Analytics" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="6-month spending trends, member breakdowns, CSV and PDF exports arrive in Slice 13." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><BarChart3 size={22} aria-hidden="true" /></div>
          <h2>No report data yet</h2>
          <p>Analytics will generate automatically from real {space.currency} transactions.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, width: '100%', marginTop: 6 }}>
            <button type="button" className="btn btn-secondary" disabled>Export CSV</button>
            <button type="button" className="btn btn-primary" disabled>PDF Summary</button>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
