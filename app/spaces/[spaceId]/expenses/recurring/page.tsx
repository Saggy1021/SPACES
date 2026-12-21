import { RefreshCw } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function RecurringExpensesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Recurring Expenses" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Automated idempotent recurring bill schedules arrive in Slice 8." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><RefreshCw size={22} aria-hidden="true" /></div>
          <h2>No scheduled bills</h2>
          <p>Monthly rent, utilities, and subscriptions for {space.name} will be managed here.</p>
        </section>
      </main>
    </StitchPage>
  );
}
