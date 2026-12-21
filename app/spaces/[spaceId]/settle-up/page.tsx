import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { SettleUpClient } from '@/components/SettleUpClient';

export const dynamic = 'force-dynamic';

export default async function SettleUpPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;
  const { expenses, splits, members, migrationMissing } = await loadSpaceExpensesData(space.id);
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Balances & Settle Up" subtitle={space.name} />
      <main className="stitch-main">
        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/002_expenses.sql in Supabase SQL Editor to enable balances and settlements." />
        )}
        <SettleUpClient
          spaceId={space.id}
          currency={space.currency}
          expenses={expenses}
          splits={splits}
          members={members}
          canWrite={canWrite && !migrationMissing}
        />
      </main>
    </StitchPage>
  );
}
