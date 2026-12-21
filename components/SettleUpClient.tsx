'use client';

import { useActionState, useId, useMemo, useState } from 'react';
import { ArrowRight, HandCoins } from 'lucide-react';
import { recordSettlementAction } from '@/app/expense-actions';
import {
  SETTLEMENT_TOLERANCE_MINOR,
  amountInput,
  computeBalances,
  suggestSettlements,
  todayKolkataISO,
  type ExpenseView,
  type SpaceMemberOption,
  type SplitRow,
} from '@/lib/expenses';
import { money } from '@/lib/spaces';

export function SettleUpClient({
  spaceId,
  currency,
  expenses,
  splits,
  members,
  canWrite,
}: {
  spaceId: string;
  currency: string;
  expenses: ExpenseView[];
  splits: SplitRow[];
  members: SpaceMemberOption[];
  canWrite: boolean;
}) {
  const activeMembers = members.filter(m => m.status === 'active');
  const labelMap = useMemo(() => new Map(members.map(m => [m.user_id, m.label])), [members]);
  const balances = useMemo(() => computeBalances(expenses, splits), [expenses, splits]);
  const suggestions = useMemo(() => suggestSettlements(balances, SETTLEMENT_TOLERANCE_MINOR), [balances]);
  const history = useMemo(() => expenses.filter(e => e.kind === 'settlement'), [expenses]);

  const [state, action, pending] = useActionState(recordSettlementAction, { error: '' });
  const key = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);
  const [fromUser, setFromUser] = useState(suggestions[0]?.from || activeMembers[0]?.user_id || '');
  const [toUser, setToUser] = useState(suggestions[0]?.to || activeMembers[1]?.user_id || '');
  const [amount, setAmount] = useState(suggestions[0] ? amountInput(suggestions[0].amount_minor) : '');
  const [spentOn, setSpentOn] = useState(todayKolkataISO());
  const [notes, setNotes] = useState('');

  return (
    <>
      {/* Member Balances */}
      <section className="stitch-card liquid-glass">
        <h2 style={{ fontSize: 15.5, marginBottom: 10 }}>Net Balances</h2>
        <div className="stitch-row-list">
          {members.map(m => {
            const net = balances.get(m.user_id) || 0;
            const settled = Math.abs(net) <= SETTLEMENT_TOLERANCE_MINOR;
            return (
              <div key={m.user_id} className="stitch-row">
                <div>
                  <p style={{ fontSize: 13.5, fontWeight: 600 }}>{m.label}</p>
                  <p className="muted small">{m.role}{m.status === 'removed' ? ' · removed' : ''}</p>
                </div>
                <span
                  className="mono"
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: settled ? 'var(--platinum)' : net > 0 ? 'var(--success)' : 'var(--error)',
                  }}
                >
                  {settled ? 'Settled' : `${net > 0 ? '+' : '-'}${money(Math.abs(net), currency)}`}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Suggested Settlements */}
      <section className="stitch-card liquid-glass">
        <div className="section-head" style={{ marginBottom: 10 }}>
          <h2 style={{ fontSize: 15.5 }}>Suggested Settlements</h2>
          <span className="badge badge-muted mono">±0.50 tol</span>
        </div>
        {suggestions.length > 0 ? (
          <div className="stitch-row-list">
            {suggestions.map((s, idx) => (
              <div key={idx} className="stitch-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                  <strong>{labelMap.get(s.from) || 'Member'}</strong>
                  <ArrowRight size={13} className="muted" aria-hidden="true" />
                  <strong>{labelMap.get(s.to) || 'Member'}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="mono" style={{ fontSize: 13.5, color: 'var(--crystal-white)' }}>
                    {money(s.amount_minor, currency)}
                  </span>
                  {canWrite && (
                    <button
                      type="button"
                      className="chip chip-default"
                      style={{ minHeight: 30, padding: '2px 10px', fontSize: 11.5 }}
                      onClick={() => {
                        setFromUser(s.from);
                        setToUser(s.to);
                        setAmount(amountInput(s.amount_minor));
                      }}
                    >
                      Use
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">Everyone is settled within the 0.50 currency tolerance.</p>
        )}
      </section>

      {/* Record Settlement Form */}
      {canWrite && activeMembers.length >= 2 && (
        <form action={action} className="stitch-card liquid-glass form-card">
          <h2 style={{ fontSize: 15.5 }}>Record Settlement Payment</h2>
          <input type="hidden" name="space_id" value={spaceId} />
          <input type="hidden" name="idempotency_key" value={key.length >= 8 ? key : `stl-${key}000`} />
          <div className="field-row">
            <label className="field">
              <span>From (payer)</span>
              <select name="from_user" value={fromUser} onChange={e => setFromUser(e.target.value)}>
                {activeMembers.map(m => <option key={m.user_id} value={m.user_id}>{m.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>To (recipient)</span>
              <select name="to_user" value={toUser} onChange={e => setToUser(e.target.value)}>
                {activeMembers.map(m => <option key={m.user_id} value={m.user_id}>{m.label}</option>)}
              </select>
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>Amount ({currency})</span>
              <input type="text" name="amount" inputMode="decimal" className="mono" required value={amount} onChange={e => setAmount(e.target.value)} />
            </label>
            <label className="field">
              <span>Date</span>
              <input type="date" name="spent_on" className="mono" required value={spentOn} onChange={e => setSpentOn(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Notes (optional)</span>
            <input type="text" name="notes" placeholder="e.g. UPI / Bank transfer ref" value={notes} onChange={e => setNotes(e.target.value)} />
          </label>
          {state.error && <p className="error-box" role="alert">{state.error}</p>}
          {state.ok && <p className="notice" role="status"><strong>Settlement recorded</strong>Excluded from spending totals and budgets.</p>}
          <button type="submit" className="btn btn-primary btn-full" disabled={pending}>
            {pending ? 'Recording…' : 'Confirm Settlement'}
          </button>
        </form>
      )}

      {/* Settlement History */}
      <section className="stitch-card liquid-glass">
        <h2 style={{ fontSize: 15.5, marginBottom: 8 }}>Settlement History</h2>
        {history.length > 0 ? (
          <div className="stitch-row-list">
            {history.map(h => (
              <div key={h.id} className="stitch-row">
                <div className="stitch-row-left">
                  <div className="stitch-row-icon"><HandCoins size={15} aria-hidden="true" /></div>
                  <div>
                    <p style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {labelMap.get(h.paid_by) || 'Member'} → {h.splits[0] ? labelMap.get(h.splits[0].user_id) || 'Member' : 'Member'}
                    </p>
                    <p className="muted small">{h.spent_on}{h.notes ? ` · ${h.notes}` : ''}</p>
                  </div>
                </div>
                <span className="mono" style={{ color: 'var(--success)', fontWeight: 600 }}>
                  {money(h.amount_minor, h.currency)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">No settlement payments recorded yet.</p>
        )}
      </section>
    </>
  );
}
