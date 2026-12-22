import Link from 'next/link';
import { BarChart3, Download } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/spaces';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ReportPrintButton } from '@/components/ReportPrintButton';
import { ReportPdfButton } from '@/components/ReportPdfButton';

export const dynamic = 'force-dynamic';

const RANGES = [
  { id: 'this_month', label: 'This Month' },
  { id: '3m', label: '3M' },
  { id: '6m', label: '6M' },
  { id: 'this_year', label: 'Year' },
  { id: 'all', label: 'All' },
] as const;

function getRangeStart(range: string): string | null {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (range === 'this_month') return `${y}-${String(m + 1).padStart(2, '0')}-01`;
  if (range === '3m') {
    const d = new Date(Date.UTC(y, m - 2, 1));
    return d.toISOString().slice(0, 10);
  }
  if (range === '6m') {
    const d = new Date(Date.UTC(y, m - 5, 1));
    return d.toISOString().slice(0, 10);
  }
  if (range === 'this_year') return `${y}-01-01`;
  return null;
}

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const { spaceId } = await params;
  const sp = await searchParams;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  const range = RANGES.some(r => r.id === sp.range) ? (sp.range as string) : '6m';
  const startDate = getRangeStart(range);

  const supabase = await createClient();
  let expQuery = supabase
    .from('expenses')
    .select('title, category, amount_minor, spent_on, kind')
    .eq('space_id', space.id)
    .neq('kind', 'settlement')
    .order('spent_on', { ascending: false })
    .limit(500);
  if (startDate) expQuery = expQuery.gte('spent_on', startDate);

  const { data: expenses } = await expQuery;
  const rows = expenses ?? [];

  let totalMinor = 0;
  let largest: { title: string; amount: number } | null = null;
  const byCategory = new Map<string, number>();
  const byMonth = new Map<string, number>();

  for (const r of rows) {
    const amt = Number(r.amount_minor);
    const cat = String(r.category || 'General');
    const mon = String(r.spent_on).slice(0, 7);
    totalMinor += amt;
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + amt);
    byMonth.set(mon, (byMonth.get(mon) ?? 0) + amt);
    if (!largest || amt > largest.amount) {
      largest = { title: String(r.title), amount: amt };
    }
  }

  const categoryRows = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const monthRows = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-6);
  const maxMonth = Math.max(1, ...monthRows.map(m => m[1]));
  const topCategory = categoryRows[0];

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Reports & Analytics" subtitle={space.name} />
      <main className="stitch-main">
        {/* Range selector */}
        <div className="filter-row">
          {RANGES.map(r => (
            <Link
              key={r.id}
              href={`/spaces/${space.id}/reports?range=${r.id}`}
              className={`chip ${range === r.id ? 'chip-active' : 'chip-default'}`}
            >
              {r.label}
            </Link>
          ))}
        </div>

        {/* Summary KPIs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <section className="stitch-card liquid-glass">
            <p className="muted small">Total Spending</p>
            <p className="mono" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
              {money(totalMinor, space.currency)}
            </p>
            <p className="muted small">{rows.length} expense(s)</p>
          </section>
          <section className="stitch-card liquid-glass">
            <p className="muted small">Top Category</p>
            <p style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
              {topCategory ? topCategory[0] : '—'}
            </p>
            <p className="mono muted small">
              {topCategory ? money(topCategory[1], space.currency) : 'No spend'}
            </p>
          </section>
        </div>

        {largest && (
          <section className="stitch-card liquid-glass" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <p className="muted small">Largest Expense</p>
              <p style={{ fontWeight: 600, fontSize: 14 }}>{largest.title}</p>
            </div>
            <span className="mono" style={{ fontWeight: 700 }}>{money(largest.amount, space.currency)}</span>
          </section>
        )}

        {rows.length === 0 ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><BarChart3 size={22} aria-hidden="true" /></div>
            <h2>No report data yet</h2>
            <p>Add expenses in {space.name} to view trends and breakdowns.</p>
          </section>
        ) : (
          <>
            {/* Monthly trend */}
            <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
              <h2 style={{ fontSize: 15 }}>Monthly Spending Trend</h2>
              <div style={{ display: 'grid', gap: 8 }}>
                {monthRows.map(([mon, amt]) => (
                  <div key={mon} style={{ display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                      <span className="mono muted">{mon}</span>
                      <span className="mono">{money(amt, space.currency)}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${Math.round((amt / maxMonth) * 100)}%`, background: 'var(--platinum)' }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Category breakdown */}
            <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
              <h2 style={{ fontSize: 15 }}>Category Breakdown</h2>
              <div style={{ display: 'grid', gap: 8 }}>
                {categoryRows.map(([cat, amt]) => {
                  const pct = totalMinor > 0 ? Math.round((amt / totalMinor) * 100) : 0;
                  return (
                    <div key={cat} style={{ display: 'grid', gap: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                        <span>{cat} <span className="muted">({pct}%)</span></span>
                        <span className="mono">{money(amt, space.currency)}</span>
                      </div>
                      <div style={{ height: 5, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pct}%`, background: 'var(--champagne)' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* Export actions */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <Link href={`/spaces/${space.id}/expenses/export`} className="btn btn-secondary">
            <Download size={14} aria-hidden="true" /> CSV
          </Link>
          <ReportPrintButton />
          <ReportPdfButton
            spaceName={space.name}
            currency={space.currency}
            rangeLabel={RANGES.find(r => r.id === range)?.label ?? range}
            totalFormatted={money(totalMinor, space.currency)}
            expenseCount={rows.length}
            categories={categoryRows.map(([name, amt]) => ({
              name,
              amountFormatted: money(amt, space.currency),
              pct: totalMinor > 0 ? Math.round((amt / totalMinor) * 100) : 0,
            }))}
            months={monthRows.map(([month, amt]) => ({
              month,
              amountFormatted: money(amt, space.currency),
            }))}
          />
        </div>
      </main>
    </StitchPage>
  );
}
