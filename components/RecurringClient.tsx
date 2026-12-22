'use client';

import { useState } from 'react';
import { Pause, Play, Plus, RefreshCw, SkipForward, Square, CheckCircle2, Pencil } from 'lucide-react';
import {
  createRecurringAction,
  recordRecurringAction,
  setRecurringStatusAction,
  skipRecurringAction,
  updateRecurringWithSplitsAction,
} from '@/app/recurring-actions';
import { RECURRING_TYPES, projectedMonthlyMinor, type RecurrenceFrequency } from '@/lib/recurring';
import { SplitEditor, evaluateSplitState } from '@/components/SplitEditor';
import type { SplitMethod } from '@/lib/splits';

export interface RecurringRow {
  id: string;
  title: string;
  merchant: string;
  expense_type: string;
  category: string;
  amount_minor: number;
  currency: string;
  frequency: RecurrenceFrequency;
  interval_days: number | null;
  next_due_date: string;
  end_date: string | null;
  auto_record: boolean;
  is_emi: boolean;
  emi_total_installments: number | null;
  emi_recorded_installments: number;
  status: 'active' | 'paused' | 'completed' | 'needs_review' | 'ended';
}

interface Props {
  spaceId: string;
  spaceCurrency: string;
  currentUserId: string;
  canWrite: boolean;
  members: Array<{ id: string; label: string }>;
  items: RecurringRow[];
}

export function RecurringClient({
  spaceId,
  spaceCurrency,
  currentUserId,
  canWrite,
  members,
  items,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'active' | 'paused' | 'completed' | 'EMI'>('all');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [expenseType, setExpenseType] = useState<string>('Subscription');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [autoRecord, setAutoRecord] = useState(false);
  const [isEmi, setIsEmi] = useState(false);
  const [emiTotal, setEmiTotal] = useState('12');
  const [reminderDays, setReminderDays] = useState('1');
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>('equal');
  const [splitIds, setSplitIds] = useState<string[]>(() =>
    members.length > 0 ? members.map(m => m.id) : [currentUserId]
  );
  const [splitValues, setSplitValues] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeItems = items.filter(i => i.status === 'active');
  const projectedMinor = activeItems.reduce(
    (sum, i) => sum + projectedMonthlyMinor(i.amount_minor, i.frequency, i.interval_days),
    0
  );

  const visible = items.filter(i => {
    if (filter === 'EMI' && !i.is_emi && i.expense_type !== 'EMI') return false;
    if (filter === 'active' && i.status !== 'active') return false;
    if (filter === 'paused' && i.status !== 'paused') return false;
    if (filter === 'completed' && i.status !== 'completed' && i.status !== 'ended') return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return i.title.toLowerCase().includes(q) || i.merchant.toLowerCase().includes(q);
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const num = Number.parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount.');
      return;
    }
    const amountMinor = Math.round(num * 100);
    const splitEval = evaluateSplitState(amountMinor, splitMethod, splitIds, splitValues);
    if (!splitEval.ok) {
      setError(splitEval.error);
      return;
    }

    setSaving(true);
    if (editingId) {
      const upd = await updateRecurringWithSplitsAction({
        spaceId,
        recurringId: editingId,
        title: title.trim(),
        merchant: merchant.trim(),
        expenseType,
        amountMinor,
        paidBy,
        participantIds: splitIds,
        splitMode: splitMethod,
        splitInputs: splitEval.allocations,
        frequency,
        reminderOffsetDays: Number(reminderDays) || 1,
        autoRecord,
      });
      setSaving(false);
      if (!upd.ok) {
        setError(upd.error);
        return;
      }
      setEditingId(null);
      setShowForm(false);
      return;
    }

    const res = await createRecurringAction({
      spaceId,
      title: title.trim(),
      merchant: merchant.trim(),
      expenseType,
      category: expenseType === 'EMI' ? 'Bills' : 'Bills',
      paymentMethod: '',
      notes: '',
      amountMinor,
      paidBy,
      participantIds: splitIds,
      frequency,
      intervalDays: frequency === 'custom' ? 30 : null,
      startDate,
      endDate: null,
      reminderOffsetDays: Number(reminderDays) || 1,
      autoRecord,
      isEmi: isEmi || expenseType === 'EMI',
      emiTotalInstallments: isEmi || expenseType === 'EMI' ? Math.max(1, Number(emiTotal) || 12) : null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (splitMethod !== 'equal') {
      await updateRecurringWithSplitsAction({
        spaceId,
        recurringId: res.id,
        title: title.trim(),
        merchant: merchant.trim(),
        expenseType,
        amountMinor,
        paidBy,
        participantIds: splitIds,
        splitMode: splitMethod,
        splitInputs: splitEval.allocations,
        frequency,
        reminderOffsetDays: Number(reminderDays) || 1,
        autoRecord,
      });
    }
    setTitle('');
    setMerchant('');
    setAmount('');
    setShowForm(false);
  };

  const runAction = async (id: string, fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusyId(id);
    setError(null);
    const res = await fn();
    if (!res.ok) setError(res.error ?? 'Action failed.');
    setBusyId(null);
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Projected monthly total */}
      <section className="stitch-card liquid-glass" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <p className="muted small">Projected monthly recurring</p>
          <p className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
            {spaceCurrency} {(projectedMinor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="muted small">{activeItems.length} active · excluded from actual spend until recorded</p>
        </div>
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setShowForm(v => !v)}>
            <Plus size={15} aria-hidden="true" /> {showForm ? 'Close' : 'Add'}
          </button>
        )}
      </section>

      {error && (
        <div className="stitch-card" style={{ borderColor: 'rgba(248,113,113,0.4)', color: '#fca5a5', fontSize: 13 }}>
          {error}
        </div>
      )}

      {showForm && canWrite && (
        <form onSubmit={handleCreate} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ fontSize: 15 }}>New Recurring Schedule</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Name</span>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Home Rent" required />
            </label>
            <label className="field">
              <span>Type</span>
              <select value={expenseType} onChange={e => { setExpenseType(e.target.value); if (e.target.value === 'EMI') setIsEmi(true); }}>
                {RECURRING_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Amount ({spaceCurrency})</span>
              <input type="number" step="0.01" min="0.01" value={amount} onChange={e => setAmount(e.target.value)} required />
            </label>
            <label className="field">
              <span>Frequency</span>
              <select value={frequency} onChange={e => setFrequency(e.target.value as RecurrenceFrequency)}>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="fortnightly">Fortnightly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half_yearly">Half-Yearly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Start Date</span>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} required />
            </label>
            <label className="field">
              <span>Reminder (days before)</span>
              <input type="number" min="0" max="30" value={reminderDays} onChange={e => setReminderDays(e.target.value)} />
            </label>
          </div>

          <label className="field">
            <span>Merchant (optional)</span>
            <input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder="Payee or provider" />
          </label>

          <label className="field">
            <span>Paid By</span>
            <select value={paidBy} onChange={e => setPaidBy(e.target.value)}>
              {members.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>

          {members.length > 1 && (
            <SplitEditor
              totalMinor={Math.round((Number.parseFloat(amount) || 0) * 100)}
              currency={spaceCurrency}
              members={members}
              method={splitMethod}
              selectedIds={splitIds}
              values={splitValues}
              onMethodChange={setSplitMethod}
              onSelectedChange={setSplitIds}
              onValuesChange={setSplitValues}
            />
          )}

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
            <input type="checkbox" checked={isEmi} onChange={e => setIsEmi(e.target.checked)} />
            Track as EMI (auto-complete after set instalments)
          </label>

          {isEmi && (
            <label className="field">
              <span>Total Instalments</span>
              <input type="number" min="1" max="600" value={emiTotal} onChange={e => setEmiTotal(e.target.value)} />
            </label>
          )}

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
            <input type="checkbox" checked={autoRecord} onChange={e => setAutoRecord(e.target.checked)} />
            Enable automatic recording when due (never triggers bank payments)
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Schedule'}
          </button>
        </form>
      )}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {(['all', 'active', 'EMI', 'paused', 'completed'] as const).map(f => (
          <button
            key={f}
            type="button"
            className={`chip ${filter === f ? 'chip-active' : 'chip-default'}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search…"
          style={{ marginLeft: 'auto', maxWidth: 160, padding: '6px 10px', fontSize: 12.5 }}
        />
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><RefreshCw size={22} aria-hidden="true" /></div>
          <h2>No recurring schedules</h2>
          <p>Add rent, EMIs, subscriptions, or bills to track upcoming payments.</p>
        </section>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {visible.map(item => (
            <section key={item.id} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <strong style={{ fontSize: 14.5 }}>{item.title}</strong>
                  <p className="muted small">
                    {item.expense_type} · {item.frequency} · Due {item.next_due_date}
                    {item.auto_record ? ' · Auto' : ' · Manual'}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {item.currency} {(item.amount_minor / 100).toFixed(2)}
                  </div>
                  <span className="small muted">{item.status}</span>
                </div>
              </div>

              {item.is_emi && item.emi_total_installments && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }} className="muted">
                    <span>EMI instalments recorded: {item.emi_recorded_installments} / {item.emi_total_installments}</span>
                    <span>{item.emi_total_installments - item.emi_recorded_installments} left</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.08)', marginTop: 4, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.min(100, Math.round((item.emi_recorded_installments / item.emi_total_installments) * 100))}%`,
                        background: 'var(--platinum)',
                      }}
                    />
                  </div>
                </div>
              )}

              {canWrite && (item.status === 'active' || item.status === 'paused') && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {item.status === 'active' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === item.id}
                        onClick={() => runAction(item.id, () => recordRecurringAction(spaceId, item.id))}
                      >
                        <CheckCircle2 size={13} aria-hidden="true" /> Record
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyId === item.id}
                        onClick={() => runAction(item.id, () => skipRecurringAction(spaceId, item.id))}
                      >
                        <SkipForward size={13} aria-hidden="true" /> Skip
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyId === item.id}
                        onClick={() => runAction(item.id, () => setRecurringStatusAction(spaceId, item.id, 'paused'))}
                      >
                        <Pause size={13} aria-hidden="true" /> Pause
                      </button>
                    </>
                  )}
                  {item.status === 'paused' && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busyId === item.id}
                      onClick={() => runAction(item.id, () => setRecurringStatusAction(spaceId, item.id, 'active'))}
                    >
                      <Play size={13} aria-hidden="true" /> Resume
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyId === item.id}
                    onClick={() => {
                      setEditingId(item.id);
                      setTitle(item.title);
                      setMerchant(item.merchant);
                      setExpenseType(item.expense_type);
                      setAmount((item.amount_minor / 100).toFixed(2));
                      setFrequency(item.frequency);
                      setAutoRecord(item.auto_record);
                      setShowForm(true);
                    }}
                  >
                    <Pencil size={13} aria-hidden="true" /> Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyId === item.id}
                    onClick={() => {
                      if (window.confirm(`End "${item.title}"? Past expenses will be kept.`)) {
                        runAction(item.id, () => setRecurringStatusAction(spaceId, item.id, 'ended'));
                      }
                    }}
                  >
                    <Square size={13} aria-hidden="true" /> End
                  </button>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
