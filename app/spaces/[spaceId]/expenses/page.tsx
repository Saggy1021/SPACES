import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ExpensesClient } from '@/components/ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage({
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
  const { space, userId } = g;
  const { expenses, members, migrationMissing } = await loadSpaceExpensesData(space.id);
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';
  const isManager = space.role === 'owner' || space.role === 'admin';
  const errorMsg = typeof q.error === 'string' ? q.error : '';

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title={`${space.name} Expenses`}
          subtitle={`${space.currency} ledger`}
          right={
            <Link href={`/spaces/${space.id}/expenses/recurring`} className="stitch-icon-btn" aria-label="Recurring Expenses">
              <RefreshCw size={16} aria-hidden="true" />
            </Link>
          }
        />
        <SpaceTabs spaceId={space.id} active="expenses" />
      </header>

      <main className="stitch-main">
        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/002_expenses.sql in your Supabase SQL Editor to enable real expenses." />
        )}
        {errorMsg && <p className="error-box" role="alert">{errorMsg}</p>}
        <ExpensesClient
          spaceId={space.id}
          currency={space.currency}
          budgetMinor={space.budget_minor}
          expenses={expenses}
          members={members}
          canWrite={canWrite && !migrationMissing}
          currentUserId={userId}
          isManager={isManager}
        />
      </main>
    </StitchPage>
  );
}
