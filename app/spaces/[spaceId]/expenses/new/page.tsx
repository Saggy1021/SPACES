import Link from 'next/link';
import { ScanLine, ShieldAlert } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ExpenseForm } from '@/components/ExpenseForm';

export const dynamic = 'force-dynamic';

export default async function NewExpensePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';
  const { members, migrationMissing } = await loadSpaceExpensesData(space.id);

  return (
    <StitchPage>
      <StitchHeader
        backHref={`/spaces/${space.id}/expenses`}
        title="Add Expense"
        subtitle={space.name}
        right={
          <Link href={`/spaces/${space.id}/expenses/scan`} className="chip chip-default" style={{ minHeight: 34, padding: '4px 10px' }}>
            <ScanLine size={13} aria-hidden="true" /> Scan AI
          </Link>
        }
      />

      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/002_expenses.sql in Supabase SQL Editor first." />
        ) : !canWrite ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><ShieldAlert size={22} aria-hidden="true" /></div>
            <h2>Read-only access</h2>
            <p>Viewers cannot add expenses to {space.name}.</p>
          </section>
        ) : (
          <ExpenseForm
            spaceId={space.id}
            currency={space.currency}
            currentUserId={userId}
            members={members}
            canManage
          />
        )}
      </main>
    </StitchPage>
  );
}
