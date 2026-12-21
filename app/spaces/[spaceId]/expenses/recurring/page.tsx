import { requireSpace } from '@/lib/space-guard';
import { createClient } from '@/lib/supabase/server';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { RecurringClient, type RecurringRow } from '@/components/RecurringClient';

export const dynamic = 'force-dynamic';

export default async function RecurringExpensesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';

  const [{ members }, supabase] = await Promise.all([
    loadSpaceExpensesData(space.id),
    createClient(),
  ]);

  const { data, error } = await supabase
    .from('recurring_expenses')
    .select('*')
    .eq('space_id', space.id)
    .order('next_due_date', { ascending: true });

  const migrationMissing = Boolean(error && (error.code === '42P01' || error.code === 'PGRST205'));

  const items: RecurringRow[] = (data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    title: String(r.title),
    merchant: String(r.merchant ?? ''),
    expense_type: String(r.expense_type ?? 'Other'),
    category: String(r.category ?? 'Bills'),
    amount_minor: Number(r.amount_minor),
    currency: String(r.currency),
    frequency: r.frequency as RecurringRow['frequency'],
    interval_days: r.interval_days === null ? null : Number(r.interval_days),
    next_due_date: String(r.next_due_date),
    end_date: r.end_date ? String(r.end_date) : null,
    auto_record: Boolean(r.auto_record),
    is_emi: Boolean(r.is_emi),
    emi_total_installments: r.emi_total_installments === null ? null : Number(r.emi_total_installments),
    emi_recorded_installments: Number(r.emi_recorded_installments ?? 0),
    status: r.status as RecurringRow['status'],
  }));

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Recurring Expenses" subtitle={space.name} />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/009_recurring_expenses.sql in Supabase SQL Editor to enable recurring schedules." />
        ) : (
          <RecurringClient
            spaceId={space.id}
            spaceCurrency={space.currency}
            currentUserId={userId}
            canWrite={canWrite}
            members={members.map(m => ({ id: m.user_id, label: m.label }))}
            items={items}
          />
        )}
      </main>
    </StitchPage>
  );
}
