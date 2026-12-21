import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { type SpaceMemberOption } from '@/lib/expenses';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { TransferClient } from '@/components/TransferClient';

export const dynamic = 'force-dynamic';

export default async function CopyMovePage({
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
  const { space, spaces, userId } = g;

  const { expenses, migrationMissing } = await loadSpaceExpensesData(space.id);
  const destinations = spaces.filter(
    s => s.id !== space.id && (s.role === 'owner' || s.role === 'admin' || s.role === 'member')
  );

  const destMembersMap: Record<string, SpaceMemberOption[]> = {};
  if (!migrationMissing) {
    await Promise.all(
      destinations.map(async d => {
        const data = await loadSpaceExpensesData(d.id);
        destMembersMap[d.id] = data.members;
      })
    );
  }

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Copy / Move Expense" subtitle={`From ${space.name}`} />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/002_expenses.sql in Supabase SQL Editor to enable safe expense transfers." />
        ) : (
          <TransferClient
            sourceSpace={space}
            expenses={expenses}
            destinations={destinations}
            destMembersMap={destMembersMap}
            currentUserId={userId}
            initialExpenseId={typeof q.expense === 'string' ? q.expense : undefined}
          />
        )}
      </main>
    </StitchPage>
  );
}
