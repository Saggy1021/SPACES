import { requireSpace } from '@/lib/space-guard';
import { createClient } from '@/lib/supabase/server';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { BudgetsClient, type BudgetItem } from '@/components/BudgetsClient';

export const dynamic = 'force-dynamic';

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default async function BudgetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { spaceId } = await params;
  const sp = await searchParams;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  const todayMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
  const monthKey = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : todayMonth;
  const prevMonthKey = shiftMonth(monthKey, -1);
  const nextMonthKey = shiftMonth(monthKey, 1);
  const startDate = `${monthKey}-01`;
  const endDate = `${nextMonthKey}-01`;

  const canManage = space.role === 'owner' || space.role === 'admin';
  const supabase = await createClient();

  const [budgetsRes, expensesRes] = await Promise.all([
    supabase
      .from('category_budgets')
      .select('id, category, month_key, limit_minor')
      .eq('space_id', space.id)
      .in('month_key', ['default', monthKey]),
    supabase
      .from('expenses')
      .select('category, amount_minor, kind')
      .eq('space_id', space.id)
      .neq('kind', 'settlement')
      .gte('spent_on', startDate)
      .lt('spent_on', endDate),
  ]);

  const migrationMissing = Boolean(budgetsRes.error && (budgetsRes.error.code === '42P01' || budgetsRes.error.code === 'PGRST205'));

  // Resolve month-specific override over 'default' template
  const resolvedMap = new Map<string, BudgetItem>();
  for (const r of budgetsRes.data ?? []) {
    const existing = resolvedMap.get(r.category);
    if (!existing || r.month_key === monthKey) {
      resolvedMap.set(r.category, {
        id: String(r.id),
        category: String(r.category),
        month_key: String(r.month_key),
        limit_minor: Number(r.limit_minor),
        is_override: r.month_key === monthKey,
      });
    }
  }

  const spentByCategory: Record<string, number> = {};
  let totalSpentMinor = 0;
  for (const e of expensesRes.data ?? []) {
    const amt = Number(e.amount_minor);
    const cat = String(e.category || 'General');
    spentByCategory[cat] = (spentByCategory[cat] ?? 0) + amt;
    totalSpentMinor += amt;
  }

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Budgets & Categories" subtitle={space.name} />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/016_category_budgets.sql in Supabase SQL Editor to enable category budgets." />
        ) : (
          <BudgetsClient
            spaceId={space.id}
            currency={space.currency}
            monthKey={monthKey}
            prevMonthKey={prevMonthKey}
            nextMonthKey={nextMonthKey}
            overallBudgetMinor={space.budget_minor}
            totalSpentMinor={totalSpentMinor}
            canManage={canManage}
            budgets={[...resolvedMap.values()].sort((a, b) => a.category.localeCompare(b.category))}
            spentByCategory={spentByCategory}
          />
        )}
      </main>
    </StitchPage>
  );
}
