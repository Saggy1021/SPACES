'use client';

import { useActionState, useId, useState } from 'react';
import Link from 'next/link';
import { LockKeyhole, ShieldAlert } from 'lucide-react';
import { transferExpenseAction } from '@/app/expense-actions';
import { type ExpenseView, type SpaceMemberOption } from '@/lib/expenses';
import { money, type SpaceView } from '@/lib/spaces';

export function TransferClient({
  sourceSpace,
  expenses,
  destinations,
  destMembersMap,
  currentUserId,
  initialExpenseId,
}: {
  sourceSpace: SpaceView;
  expenses: ExpenseView[];
  destinations: SpaceView[];
  destMembersMap: Record<string, SpaceMemberOption[]>;
  currentUserId: string;
  initialExpenseId?: string;
}) {
  const [state, action, pending] = useActionState(transferExpenseAction, { error: '' });
  const key = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);

  const [expenseId, setExpenseId] = useState(
    initialExpenseId && expenses.some(e => e.id === initialExpenseId)
      ? initialExpenseId
      : expenses[0]?.id || ''
  );
  const [mode, setMode] = useState<'copy' | 'move'>('copy');
  const [destId, setDestId] = useState(destinations[0]?.id || '');
  const [confirmed, setConfirmed] = useState(false);

  const selectedExpense = expenses.find(e => e.id === expenseId);
  const selectedDest = destinations.find(d => d.id === destId);
  const destMembers = (destId ? destMembersMap[destId] : undefined)?.filter(m => m.status === 'active') || [];

  const [paidBy, setPaidBy] = useState(currentUserId);
  const [participants, setParticipants] = useState<string[]>([currentUserId]);

  const currencyMismatch = Boolean(selectedExpense && selectedDest && selectedExpense.currency !== selectedDest.currency);
  const isSharedDebt = Boolean(
    selectedExpense && (
      selectedExpense.kind === 'settlement' ||
      selectedExpense.splits.length > 1 ||
      selectedExpense.splits.some(s => s.user_id !== selectedExpense.paid_by)
    )
  );
  const moveBlocked = mode === 'move' && isSharedDebt;

  const resetConsent = () => setConfirmed(false);

  const handleDestChange = (newId: string) => {
    setDestId(newId);
    setConfirmed(false);
    // Default personal-safe: payer = current user, split = current user ONLY (never silently create shared debt!)
    setPaidBy(currentUserId);
    setParticipants([currentUserId]);
  };

  if (expenses.length === 0) {
    return (
      <section className="stitch-card liquid-glass empty-state">
        <h2>No expenses to transfer</h2>
        <p>Add an expense in {sourceSpace.name} before copying or moving it.</p>
        <Link href={`/spaces/${sourceSpace.id}/expenses/new`} className="btn btn-primary">
          Add Expense
        </Link>
      </section>
    );
  }

  if (destinations.length === 0) {
    return (
      <section className="stitch-card liquid-glass empty-state">
        <h2>No destination spaces yet</h2>
        <p>Create another space where you have write permission to copy or move expenses.</p>
        <Link href="/spaces/new" className="btn btn-primary">Create Space</Link>
      </section>
    );
  }

  return (
    <form action={action} className="stitch-card liquid-glass form-card">
      <input type="hidden" name="source_space_id" value={sourceSpace.id} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="idempotency_key" value={key.length >= 8 ? key : `trf-${key}000`} />

      {/* Copy (Default) vs Move */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button
          type="button"
          className={`chip ${mode === 'copy' ? 'chip-active' : 'chip-default'}`}
          style={{ justifyContent: 'center' }}
          onClick={() => { setMode('copy'); resetConsent(); }}
        >
          Copy to Space
        </button>
        <button
          type="button"
          className={`chip ${mode === 'move' ? 'chip-active' : 'chip-default'}`}
          style={{ justifyContent: 'center' }}
          onClick={() => { setMode('move'); resetConsent(); }}
        >
          Move to Space
        </button>
      </div>

      <label className="field">
        <span>Expense to {mode}</span>
        <select name="expense_id" value={expenseId} onChange={e => { setExpenseId(e.target.value); resetConsent(); }}>
          {expenses.map(e => (
            <option key={e.id} value={e.id}>
              {e.title} · {money(e.amount_minor, e.currency)} ({e.spent_on})
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Destination space</span>
        <select name="dest_space_id" value={destId} onChange={e => handleDestChange(e.target.value)}>
          {destinations.map(d => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.kind === 'personal' ? 'Private Vault' : 'Shared'} · {d.currency})
            </option>
          ))}
        </select>
      </label>

      {currencyMismatch && (
        <div className="error-box" role="alert">
          <ShieldAlert size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} aria-hidden="true" />
          Currency mismatch: cannot transfer from {selectedExpense?.currency} to {selectedDest?.currency}. Amounts are never relabelled.
        </div>
      )}

      {moveBlocked && (
        <div className="error-box" role="alert">
          <ShieldAlert size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} aria-hidden="true" />
          Shared expenses with balances or settlements cannot be moved. Switch to <strong>Copy to Space</strong> to preserve history.
        </div>
      )}

      {/* Reconfirm Payer & Split Participants in Destination */}
      {!currencyMismatch && !moveBlocked && destMembers.length > 0 && (
        <>
          <label className="field">
            <span>Paid by (in {selectedDest?.name})</span>
            <select name="paid_by" value={paidBy} onChange={e => { setPaidBy(e.target.value); resetConsent(); }}>
              {destMembers.map(m => (
                <option key={m.user_id} value={m.user_id}>
                  {m.label}{m.user_id === currentUserId ? ' (You)' : ''}
                </option>
              ))}
            </select>
          </label>

          <fieldset>
            <legend>Split among (defaults to you only)</legend>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {destMembers.map(m => {
                const checked = participants.includes(m.user_id);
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
                        onChange={() => {
                          setParticipants(prev =>
                            prev.includes(m.user_id)
                              ? prev.filter(id => id !== m.user_id)
                              : [...prev, m.user_id]
                          );
                          resetConsent();
                        }}
                      />
                      <span>{m.label}{m.user_id === currentUserId ? ' (You)' : ''}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </>
      )}

      {/* Explicit Privacy Confirmation */}
      <label
        className="notice"
        style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}
      >
        <input
          type="checkbox"
          name="confirm_privacy"
          checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span className="small" style={{ color: 'var(--platinum)' }}>
          <LockKeyhole size={12} style={{ verticalAlign: 'middle', marginRight: 4, color: 'var(--champagne)' }} aria-hidden="true" />
          I understand that <strong>{mode === 'copy' ? 'Copy' : 'Move'}</strong> creates an independent record in{' '}
          <strong>{selectedDest?.name}</strong> visible to its members (including future members).{' '}
          {mode === 'copy' ? 'The original stays unchanged.' : 'The original will be removed after verified copy.'}{' '}
          No receipt attachments are included (Slice 3).
        </span>
      </label>

      {state.error && <p className="error-box" role="alert">{state.error}</p>}

      <button
        type="submit"
        className="btn btn-primary btn-full"
        disabled={pending || currencyMismatch || moveBlocked || !confirmed || participants.length === 0}
      >
        {pending ? 'Transferring…' : `Confirm ${mode === 'copy' ? 'Copy' : 'Move'} to ${selectedDest?.name || 'Space'}`}
      </button>
    </form>
  );
}
