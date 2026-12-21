import { PieChart } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { money } from '@/lib/spaces';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function BudgetsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Budgets & Categories" subtitle={space.name} />
      <main className="stitch-main">
        <section className="stitch-card liquid-glass">
          <p className="muted small">Overall Monthly Budget</p>
          <p className="mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>
            {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : 'No budget set'}
          </p>
        </section>
        <PreviewBanner text="Per-category budgets and 80%/100% alert thresholds arrive in Slice 10." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><PieChart size={22} aria-hidden="true" /></div>
          <h2>No category budgets yet</h2>
          <p>Custom categories and alert thresholds will be configured here.</p>
        </section>
      </main>
    </StitchPage>
  );
}
