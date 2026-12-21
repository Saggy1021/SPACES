import Link from 'next/link';
import { LockKeyhole, ShieldAlert } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { isUUID } from '@/lib/spaces';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ExpenseForm } from '@/components/ExpenseForm';

export const dynamic = 'force-dynamic';

export default async function EditExpensePage({
  params,
}: {
  params: Promise<{ spaceId: string; expenseId: string }>;
}) {
  const { spaceId, expenseId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const { expenses, members } = await loadSpaceExpensesData(space.id);
  const expense = isUUID(expenseId) ? expenses.find(e => e.id === expenseId) : undefined;

  if (!expense) {
    return (
      <StitchPage>
        <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Edit Expense" />
        <main className="stitch-main">
          <div className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><LockKeyhole size={22} aria-hidden="true" /></div>
            <h2>Expense unavailable</h2>
            <p>This expense does not exist or you do not have access.</p>
            <Link href={`/spaces/${space.id}/expenses`} className="btn btn-primary">Back to Expenses</Link>
          </div>
        </main>
      </StitchPage>
    );
  }

  const isManager = space.role === 'owner' || space.role === 'admin';
  const canWrite = isManager || space.role === 'member';
  const canManage = canWrite && (isManager || expense.created_by === userId);

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Edit Expense" subtitle={space.name} />
      <main className="stitch-main">
        {!canManage && (
          <div className="notice" role="status">
            <strong><ShieldAlert size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />Read-only</strong>
            Only the expense creator, space owner, or admin can edit or delete this record.
          </div>
        )}
        <ExpenseForm
          spaceId={space.id}
          currency={space.currency}
          currentUserId={userId}
          members={members}
          expense={expense}
          canManage={canManage}
        />
      </main>
    </StitchPage>
  );
}
