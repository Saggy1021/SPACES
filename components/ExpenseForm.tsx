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
  todayKolkataISO,
  type ExpenseView,
  type SpaceMemberOption,
} from '@/lib/expenses';
import { SplitEditor, evaluateSplitState } from '@/components/SplitEditor';
import type { SplitMethod } from '@/lib/splits';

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

  const [splitMethod, setSplitMethod] = useState<SplitMethod>(expense?.split_method ?? 'equal');
  const [splitValues, setSplitValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (expense?.split_inputs && Array.isArray(expense.split_inputs)) {
      for (const item of expense.split_inputs) {
        if (item.user_id && item.input_value !== undefined && item.input_value !== null) {
          init[item.user_id] =
            expense.split_method === 'exact'
              ? (Number(item.input_value) / 100).toFixed(2)
              : String(item.input_value);
        }
      }
    }
    return init;
  });

  const minor = parseAmountMinor(amount);
  const splitEval = useMemo(
    () => (minor ? evaluateSplitState(minor, splitMethod, selected, splitValues) : { ok: false as const, error: 'Enter amount first.', remainderMinor: 0 }),
    [minor, splitMethod, selected, splitValues]
  );

  const labelMap = useMemo(
    () => new Map(members.map(m => [m.user_id, m.label])),
    [members]
  );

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
          <legend>Split between members</legend>
          <input type="hidden" name="split_method" value={splitMethod} />
          <input
            type="hidden"
            name="allocations_json"
            value={splitEval.ok ? JSON.stringify(splitEval.allocations) : ''}
          />
          {selected.map(uid => (
            <input key={uid} type="hidden" name="participants" value={uid} />
          ))}
          <SplitEditor
            totalMinor={minor ?? 0}
            currency={currency}
            members={activeMembers.map(m => ({
              id: m.user_id,
              label: `${m.label}${m.user_id === currentUserId ? ' (You)' : ''}`,
            }))}
            method={splitMethod}
            selectedIds={selected}
            values={splitValues}
            onMethodChange={setSplitMethod}
            onSelectedChange={setSelected}
            onValuesChange={setSplitValues}
          />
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
          <button type="submit" className="btn btn-primary" disabled={pending || !canManage || !splitEval.ok}>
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
