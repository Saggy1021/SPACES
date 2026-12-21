'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, HandCoins, Plus, Receipt, ScanLine, Search, Upload } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type ExpenseView,
  type SpaceMemberOption,
} from '@/lib/expenses';
import { money } from '@/lib/spaces';

export function ExpensesClient({
  spaceId,
  currency,
  budgetMinor,
  expenses,
  members,
  canWrite,
  currentUserId,
  isManager,
}: {
  spaceId: string;
  currency: string;
  budgetMinor: number;
  expenses: ExpenseView[];
  members: SpaceMemberOption[];
  canWrite: boolean;
  currentUserId: string;
  isManager: boolean;
}) {
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('all');
  const [category, setCategory] = useState('all');
  const [payer, setPayer] = useState('all');

  const labelMap = useMemo(
    () => new Map(members.map(m => [m.user_id, m.label])),
    [members]
  );

  const months = useMemo(
    () => [...new Set(expenses.map(e => e.spent_on.slice(0, 7)))].sort().reverse(),
    [expenses]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter(e => {
      if (month !== 'all' && !e.spent_on.startsWith(month)) return false;
      if (category !== 'all' && e.category !== category) return false;
      if (payer !== 'all' && e.paid_by !== payer) return false;
      if (q) {
        const hay = `${e.title} ${e.merchant} ${e.notes} ${e.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, month, category, payer, search]);

  // Exclude settlements from spending totals and budgets!
  const spendingExpenses = filtered.filter(e => e.kind === 'expense');
  const totalSpentMinor = spendingExpenses.reduce((sum, e) => sum + e.amount_minor, 0);
  const remainingMinor = budgetMinor > 0 ? budgetMinor - totalSpentMinor : null;

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of spendingExpenses) {
      map.set(e.category, (map.get(e.category) || 0) + e.amount_minor);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [spendingExpenses]);

  return (
    <>
      {/* Action Buttons Row */}
      <div style={{ display: 'grid', gridTemplateColumns: canWrite ? 'repeat(3, 1fr)' : '1fr', gap: 8 }}>
        {canWrite && (
          <Link href={`/spaces/${spaceId}/expenses/new`} className="btn btn-primary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <Plus size={14} aria-hidden="true" /> Add
          </Link>
        )}
        {canWrite && (
          <Link href={`/spaces/${spaceId}/expenses/scan`} className="btn btn-secondary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <ScanLine size={14} aria-hidden="true" /> Scan
          </Link>
        )}
        {canWrite && (
          <Link href={`/spaces/${spaceId}/expenses/import`} className="btn btn-secondary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <Upload size={14} aria-hidden="true" /> Import
          </Link>
        )}
      </div>

      {/* Spending Summary Card */}
      <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <p className="muted small">Spending total (excl. settlements)</p>
            <p className="mono" style={{ fontSize: 25, fontWeight: 600, color: 'var(--crystal-white)', marginTop: 2 }}>
              {money(totalSpentMinor, currency)}
            </p>
            {remainingMinor !== null && (
              <p className="small" style={{ color: remainingMinor < 0 ? 'var(--error)' : 'var(--platinum)' }}>
                {remainingMinor >= 0
                  ? `${money(remainingMinor, currency)} remaining of ${money(budgetMinor, currency)}`
                  : `${money(-remainingMinor, currency)} over ${money(budgetMinor, currency)} budget`}
              </p>
            )}
          </div>
          <a
            href={`/spaces/${spaceId}/expenses/export`}
            className="stitch-icon-btn"
            aria-label="Export CSV"
            title="Export CSV"
          >
            <Download size={16} aria-hidden="true" />
          </a>
        </div>

        {byCategory.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: '1px solid var(--border-chrome)' }}>
            {byCategory.slice(0, 4).map(([cat, amt]) => {
              const pct = totalSpentMinor > 0 ? Math.min(100, Math.round((amt / totalSpentMinor) * 100)) : 0;
              return (
                <div key={cat}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span>{cat}</span>
                    <span className="mono muted">{money(amt, currency)} ({pct}%)</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 99, background: 'rgba(185,192,202,0.14)', marginTop: 3, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: 'var(--mat-platinum-metal)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Search & Filters */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--mercury)' }} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search title, merchant, or notes..."
            style={{
              width: '100%',
              minHeight: 42,
              padding: '0 14px 0 36px',
              borderRadius: 9999,
              background: 'rgba(16, 17, 20, 0.85)',
              border: '1px solid var(--border-chrome)',
              color: 'var(--crystal-white)',
              fontSize: 13.5,
            }}
          />
        </div>
        <div className="filter-row">
          <select
            aria-label="Filter by month"
            value={month}
            onChange={e => setMonth(e.target.value)}
            className="chip chip-default"
            style={{ cursor: 'pointer' }}
          >
            <option value="all">All Months</option>
            {months.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <select
            aria-label="Filter by category"
            value={category}
            onChange={e => setCategory(e.target.value)}
            className="chip chip-default"
            style={{ cursor: 'pointer' }}
          >
            <option value="all">All Categories</option>
            {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            <option value="Settlement">Settlement</option>
          </select>
          <select
            aria-label="Filter by payer"
            value={payer}
            onChange={e => setPayer(e.target.value)}
            className="chip chip-default"
            style={{ cursor: 'pointer' }}
          >
            <option value="all">All Payers</option>
            {members.map(m => <option key={m.user_id} value={m.user_id}>{m.label}</option>)}
          </select>
        </div>
      </div>

      {/* Expense List */}
      {filtered.length > 0 ? (
        <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
          <div className="stitch-row-list">
            {filtered.map(exp => {
              const isSettlement = exp.kind === 'settlement';
              const canEditRow = canWrite && (isManager || exp.created_by === currentUserId);
              const payerLabel = labelMap.get(exp.paid_by) || 'Member';
              return (
                <Link
                  key={exp.id}
                  href={canEditRow ? `/spaces/${spaceId}/expenses/${exp.id}/edit` : `/spaces/${spaceId}/settle-up`}
                  className="stitch-row"
                >
                  <div className="stitch-row-left">
                    <div className="stitch-row-icon" aria-hidden="true">
                      {isSettlement ? <HandCoins size={16} /> : <Receipt size={16} />}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {exp.title}
                      </p>
                      <p className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {exp.spent_on} · {isSettlement ? 'Settlement' : exp.category} · Paid by {payerLabel}
                      </p>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flex: 'none' }}>
                    <p
                      className="mono"
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: isSettlement ? 'var(--success)' : 'var(--crystal-white)',
                      }}
                    >
                      {money(exp.amount_minor, exp.currency)}
                    </p>
                    <p className="muted" style={{ fontSize: 11 }}>
                      {exp.splits.length} {exp.splits.length === 1 ? 'share' : 'shares'}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><Receipt size={22} aria-hidden="true" /></div>
          <h2>No expenses found</h2>
          <p>
            {expenses.length === 0
              ? 'Add your first expense to track spending, budgets, and splits.'
              : 'Try adjusting your search or filter selections.'}
          </p>
          {canWrite && expenses.length === 0 && (
            <Link href={`/spaces/${spaceId}/expenses/new`} className="btn btn-primary">
              Add First Expense
            </Link>
          )}
        </section>
      )}
    </>
  );
}
