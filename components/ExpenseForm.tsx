'use client';

import { useActionState, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRightLeft, Copy, Trash2 } from 'lucide-react';
import {
  createExpenseAction,
  deleteExpenseAction,
  duplicateExpenseAction,
  updateExpenseAction,
} from '@/app/expense-actions';
import {
  EXPENSE_CATEGORIES,
  amountInput,
  parseAmountMinor,
  splitEquallyMinor,
  todayKolkataISO,
  type ExpenseView,
  type SpaceMemberOption,
} from '@/lib/expenses';
import { money } from '@/lib/spaces';

export function ExpenseForm({
  spaceId,
  currency,
  currentUserId,
  members,
  expense,
  canManage,
}: {
  spaceId: string;
  currency: string;
  currentUserId: string;
  members: SpaceMemberOption[];
  expense?: ExpenseView;
  canManage: boolean;
}) {
  const activeMembers = members.filter(m => m.status === 'active');
  const isEdit = Boolean(expense);
  const [state, action, pending] = useActionState(
    isEdit ? updateExpenseAction : createExpenseAction,
    { error: '' }
  );

  const generatedKey = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);
  const [idempotencyKey] = useState(generatedKey.length >= 8 ? generatedKey : `exp-${generatedKey}000`);

  const [amount, setAmount] = useState(expense ? amountInput(expense.amount_minor) : '');
  const [title, setTitle] = useState(expense?.title || '');
  const [merchant, setMerchant] = useState(expense?.merchant || '');
  const [category, setCategory] = useState(
    expense?.category && expense.category !== 'Settlement' ? expense.category : 'General'
  );
  const [spentOn, setSpentOn] = useState(expense?.spent_on || todayKolkataISO());
  const [notes, setNotes] = useState(expense?.notes || '');
  const [paidBy, setPaidBy] = useState(
    expense?.paid_by || activeMembers.find(m => m.user_id === currentUserId)?.user_id || activeMembers[0]?.user_id || currentUserId
  );
  const [selected, setSelected] = useState<string[]>(
    expense && expense.splits.length > 0
      ? expense.splits.map(s => s.user_id)
      : activeMembers.map(m => m.user_id)
  );

  const minor = parseAmountMinor(amount);
  const previewSplits = useMemo(
    () => (minor && selected.length > 0 ? splitEquallyMinor(minor, selected) : []),
    [minor, selected]
  );

  const labelMap = useMemo(
    () => new Map(members.map(m => [m.user_id, m.label])),
    [members]
  );

  const toggleParticipant = (uid: string) => {
    setSelected(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

  return (
    <>
      <form action={action} className="stitch-card liquid-glass form-card">
        <input type="hidden" name="space_id" value={spaceId} />
        {expense && <input type="hidden" name="id" value={expense.id} />}
        {!expense && <input type="hidden" name="idempotency_key" value={idempotencyKey} />}

        <div className="field-row">
          <label className="field">
            <span>Amount ({currency})</span>
            <input
              type="text"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              className="mono"
              required
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Date</span>
            <input
              type="date"
              name="spent_on"
              required
              className="mono"
              value={spentOn}
              onChange={e => setSpentOn(e.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span>Title</span>
          <input
            type="text"
            name="title"
            maxLength={80}
            required
            placeholder="e.g. Groceries, Fiber Internet"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </label>

        <div className="field-row">
          <label className="field">
            <span>Category</span>
            <select name="category" value={category} onChange={e => setCategory(e.target.value)}>
              {EXPENSE_CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Merchant (optional)</span>
            <input
              type="text"
              name="merchant"
              maxLength={80}
              placeholder="e.g. Local market"
              value={merchant}
              onChange={e => setMerchant(e.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span>Paid by</span>
          <select name="paid_by" value={paidBy} onChange={e => setPaidBy(e.target.value)}>
            {activeMembers.map(m => (
              <option key={m.user_id} value={m.user_id}>
                {m.label}{m.user_id === currentUserId ? ' (You)' : ''}
              </option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend>Equal split participants</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {activeMembers.length > 1 && (
              <button
                type="button"
                className="chip chip-default"
                onClick={() => setSelected([paidBy])}
              >
                Only payer
              </button>
            )}
            {activeMembers.length > 1 && (
              <button
                type="button"
                className="chip chip-default"
                onClick={() => setSelected(activeMembers.map(m => m.user_id))}
              >
                All ({activeMembers.length})
              </button>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {activeMembers.map(m => {
              const checked = selected.includes(m.user_id);
              const splitAmt = previewSplits.find(s => s.user_id === m.user_id)?.share_minor;
              return (
                <label
                  key={m.user_id}
                  className="stitch-row"
                  style={{ padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border-chrome)', cursor: 'pointer' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
                    <input
                      type="checkbox"
                      name="participants"
                      value={m.user_id}
                      checked={checked}
                      onChange={() => toggleParticipant(m.user_id)}
                    />
                    <span>{m.label}{m.user_id === currentUserId ? ' (You)' : ''}</span>
                  </span>
                  <span className="mono small muted">
                    {checked && splitAmt !== undefined ? money(splitAmt, currency) : '—'}
                  </span>
                </label>
              );
            })}
          </div>
          {previewSplits.length > 0 && minor && (
            <p className="muted small" style={{ marginTop: 8 }}>
              Split total verified: {money(previewSplits.reduce((s, r) => s + r.share_minor, 0), currency)} ({previewSplits.length}{' '}
              {previewSplits.length === 1 ? 'person' : 'people'}).
            </p>
          )}
        </fieldset>

        <label className="field">
          <span>Notes (optional)</span>
          <input
            type="text"
            name="notes"
            maxLength={500}
            placeholder="Add context or bill reference"
            value={notes}
            onChange={e => setNotes(e.target.value)}
          />
        </label>

        {state.error && <p className="error-box" role="alert">{state.error}</p>}

        <div className="form-actions">
          <Link href={`/spaces/${spaceId}/expenses`} className="btn btn-secondary">
            Cancel
          </Link>
          <button type="submit" className="btn btn-primary" disabled={pending || !canManage}>
            {pending ? 'Saving…' : isEdit ? 'Save Changes' : 'Save Expense'}
          </button>
        </div>
      </form>

      {expense && canManage && (
        <section className="stitch-card liquid-glass" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <Link
            href={`/spaces/${spaceId}/transfer?expense=${expense.id}`}
            className="btn btn-secondary"
            style={{ padding: '8px 6px', fontSize: 12 }}
          >
            <ArrowRightLeft size={13} aria-hidden="true" /> Transfer
          </Link>
          <form action={duplicateExpenseAction} style={{ display: 'contents' }}>
            <input type="hidden" name="id" value={expense.id} />
            <input type="hidden" name="space_id" value={spaceId} />
            <button type="submit" className="btn btn-secondary" style={{ padding: '8px 6px', fontSize: 12 }}>
              <Copy size={13} aria-hidden="true" /> Duplicate
            </button>
          </form>
          <form action={deleteExpenseAction} style={{ display: 'contents' }}>
            <input type="hidden" name="id" value={expense.id} />
            <input type="hidden" name="space_id" value={spaceId} />
            <button type="submit" className="btn btn-danger" style={{ padding: '8px 6px', fontSize: 12 }}>
              <Trash2 size={13} aria-hidden="true" /> Delete
            </button>
          </form>
        </section>
      )}
      {expense && (
        <p className="muted small" style={{ textAlign: 'center' }}>
          Created by {labelMap.get(expense.created_by) || 'Member'} · Currency locked to {expense.currency}
        </p>
      )}
    </>
  );
}
