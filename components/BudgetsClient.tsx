'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ChevronLeft, ChevronRight, Copy, PieChart, Plus, Trash2 } from 'lucide-react';
import {
  copyPreviousMonthBudgetsAction,
  deleteBudgetAction,
  upsertBudgetAction,
} from '@/app/budget-actions';
import { EXPENSE_CATEGORIES } from '@/lib/expenses';
import { money } from '@/lib/spaces';

export interface BudgetItem {
  id: string;
  category: string;
  month_key: string;
  limit_minor: number;
  is_override: boolean;
}

interface Props {
  spaceId: string;
  currency: string;
  monthKey: string;
  prevMonthKey: string;
  nextMonthKey: string;
  overallBudgetMinor: number;
  totalSpentMinor: number;
  canManage: boolean;
  budgets: BudgetItem[];
  spentByCategory: Record<string, number>;
}

export function BudgetsClient({
  spaceId,
  currency,
  monthKey,
  prevMonthKey,
  nextMonthKey,
  overallBudgetMinor,
  totalSpentMinor,
  canManage,
  budgets,
  spentByCategory,
}: Props) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [limitInput, setLimitInput] = useState('');
  const [asDefault, setAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const budgetedCats = new Set(budgets.map(b => b.category));
  const totalCategoryBudget = budgets.reduce((s, b) => s + b.limit_minor, 0);
  const effectiveBudget = overallBudgetMinor > 0 ? overallBudgetMinor : totalCategoryBudget;
  const remaining = effectiveBudget - totalSpentMinor;
  const overallPct = effectiveBudget > 0 ? Math.round((totalSpentMinor / effectiveBudget) * 100) : 0;

  const unbudgeted = Object.entries(spentByCategory)
    .filter(([cat, amt]) => amt > 0 && !budgetedCats.has(cat))
    .sort((a, b) => b[1] - a[1]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const num = Number.parseFloat(limitInput);
    if (!Number.isFinite(num) || num < 0) {
      setError('Enter a valid budget limit (0 or greater).');
      return;
    }
    setBusy(true);
    const res = await upsertBudgetAction({
      spaceId,
      category,
      monthKey: asDefault ? 'default' : monthKey,
      limitMinor: Math.round(num * 100),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setLimitInput('');
    setShowForm(false);
    setMsg(`Saved budget for ${category}.`);
  };

  const handleCopyPrev = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    const res = await copyPreviousMonthBudgetsAction(spaceId, prevMonthKey, monthKey);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setMsg(`Copied ${res.copied} budget(s) from ${prevMonthKey}.`);
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Month selector */}
      <div className="stitch-card liquid-glass" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => router.push(`/spaces/${spaceId}/budgets?month=${prevMonthKey}`)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <strong className="mono" style={{ fontSize: 15 }}>{monthKey}</strong>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => router.push(`/spaces/${spaceId}/budgets?month=${nextMonthKey}`)}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Overall summary */}
      <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <p className="muted small">Monthly Spending vs Budget</p>
            <p className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {money(totalSpentMinor, currency)}
              {effectiveBudget > 0 && (
                <span className="muted small" style={{ fontWeight: 400 }}> / {money(effectiveBudget, currency)}</span>
              )}
            </p>
          </div>
          {effectiveBudget > 0 && (
            <span className="mono" style={{ fontWeight: 600, color: overallPct >= 100 ? '#fca5a5' : overallPct >= 80 ? '#fcd34d' : 'var(--platinum)' }}>
              {overallPct}%
            </span>
          )}
        </div>

        {effectiveBudget > 0 && (
          <>
            <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${Math.min(100, overallPct)}%`,
                  background: overallPct >= 100 ? '#f87171' : overallPct >= 80 ? '#fbbf24' : 'var(--platinum)',
                }}
              />
            </div>
            <p className="muted small">
              {remaining >= 0
                ? `${money(remaining, currency)} remaining`
                : `${money(Math.abs(remaining), currency)} over budget`}
            </p>
          </>
        )}

        {canManage && (
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-primary" onClick={() => setShowForm(v => !v)}>
              <Plus size={14} aria-hidden="true" /> {showForm ? 'Close' : 'Add Budget'}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleCopyPrev}>
              <Copy size={14} aria-hidden="true" /> Copy {prevMonthKey}
            </button>
          </div>
        )}
      </section>

      {error && <p className="error-box" role="alert">{error}</p>}
      {msg && <p className="small" style={{ color: 'var(--platinum)' }}>{msg}</p>}

      {showForm && canManage && (
        <form onSubmit={handleSave} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ fontSize: 15 }}>Set Category Budget</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Category</span>
              <select value={category} onChange={e => setCategory(e.target.value)}>
                {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Limit ({currency})</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={limitInput}
                onChange={e => setLimitInput(e.target.value)}
                placeholder="0.00"
                required
              />
            </label>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
            <input type="checkbox" checked={asDefault} onChange={e => setAsDefault(e.target.checked)} />
            Save as default monthly template (applies to future months)
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Budget'}
          </button>
        </form>
      )}

      {/* Category budgets */}
      {budgets.length === 0 ? (
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><PieChart size={22} aria-hidden="true" /></div>
          <h2>No category budgets for {monthKey}</h2>
          <p>{canManage ? 'Add a category limit or copy last month’s budgets.' : 'Owners and admins can configure budgets here.'}</p>
        </section>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {budgets.map(b => {
            const spent = spentByCategory[b.category] ?? 0;
            const pct = b.limit_minor > 0 ? Math.round((spent / b.limit_minor) * 100) : 0;
            const isOver = b.limit_minor > 0 && pct >= 100;
            const isWarn = b.limit_minor > 0 && pct >= 80 && pct < 100;
            return (
              <section key={b.id} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>{b.category}</strong>
                    <span className="muted small" style={{ marginLeft: 8 }}>
                      {b.is_override ? monthKey : 'Default'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="mono small">
                      {money(spent, currency)} / {money(b.limit_minor, currency)}
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        aria-label={`Delete ${b.category} budget`}
                        className="btn btn-secondary"
                        style={{ padding: '4px 6px' }}
                        onClick={() => deleteBudgetAction(spaceId, b.id)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ height: 5, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.min(100, pct)}%`,
                      background: isOver ? '#f87171' : isWarn ? '#fbbf24' : 'var(--platinum)',
                    }}
                  />
                </div>
                {(isOver || isWarn) && (
                  <p className="small" style={{ color: isOver ? '#fca5a5' : '#fcd34d', display: 'flex', gap: 5, alignItems: 'center' }}>
                    <AlertTriangle size={13} aria-hidden="true" />
                    {isOver ? `Over budget (${pct}%)` : `Approaching limit (${pct}%)`}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Unbudgeted spending */}
      {unbudgeted.length > 0 && (
        <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 6 }}>
          <h2 style={{ fontSize: 14 }}>Unbudgeted Spending</h2>
          {unbudgeted.map(([cat, amt]) => (
            <div key={cat} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span className="muted">{cat}</span>
              <span className="mono">{money(amt, currency)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
