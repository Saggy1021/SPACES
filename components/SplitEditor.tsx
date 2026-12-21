'use client';

import { useMemo } from 'react';
import { calculateSplits, type SplitAllocationResult, type SplitMethod } from '@/lib/splits';

export interface SplitMember {
  id: string;
  label: string;
}

interface Props {
  totalMinor: number;
  currency: string;
  members: SplitMember[];
  method: SplitMethod;
  selectedIds: string[];
  values: Record<string, string>;
  onMethodChange: (method: SplitMethod) => void;
  onSelectedChange: (ids: string[]) => void;
  onValuesChange: (values: Record<string, string>) => void;
}

const METHODS: Array<{ id: SplitMethod; label: string }> = [
  { id: 'equal', label: 'Equal' },
  { id: 'percentage', label: '%' },
  { id: 'exact', label: 'Exact' },
  { id: 'shares', label: 'Shares' },
];

export function evaluateSplitState(
  totalMinor: number,
  method: SplitMethod,
  selectedIds: string[],
  values: Record<string, string>
): { ok: true; allocations: SplitAllocationResult[] } | { ok: false; error: string; remainderMinor: number } {
  const inputs = selectedIds.map(userId => {
    const raw = values[userId] ?? '';
    if (method === 'equal') return { userId };
    if (method === 'exact') {
      const num = Number.parseFloat(raw);
      return { userId, value: Number.isFinite(num) ? Math.round(num * 100) : -1 };
    }
    if (method === 'percentage') {
      const num = Number.parseFloat(raw);
      return { userId, value: Number.isFinite(num) ? num : -1 };
    }
    // shares
    const num = Number.parseInt(raw, 10);
    return { userId, value: Number.isFinite(num) ? num : 0 };
  });

  const res = calculateSplits(totalMinor, method, inputs);
  if (res.ok) return { ok: true, allocations: res.allocations };
  return { ok: false, error: res.error, remainderMinor: res.remainderMinor };
}

export function SplitEditor({
  totalMinor,
  currency,
  members,
  method,
  selectedIds,
  values,
  onMethodChange,
  onSelectedChange,
  onValuesChange,
}: Props) {
  const outcome = useMemo(
    () => evaluateSplitState(totalMinor, method, selectedIds, values),
    [totalMinor, method, selectedIds, values]
  );

  const allocMap = useMemo(() => {
    const m = new Map<string, number>();
    if (outcome.ok) {
      for (const a of outcome.allocations) m.set(a.user_id, a.share_minor);
    }
    return m;
  }, [outcome]);

  const toggle = (id: string) => {
    const exists = selectedIds.includes(id);
    onSelectedChange(exists ? selectedIds.filter(x => x !== id) : [...selectedIds, id]);
  };

  const resetToEqual = () => {
    onMethodChange('equal');
    onValuesChange({});
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {/* Method tabs */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {METHODS.map(m => (
          <button
            key={m.id}
            type="button"
            className={`chip ${method === m.id ? 'chip-active' : 'chip-default'}`}
            onClick={() => onMethodChange(m.id)}
          >
            {m.label}
          </button>
        ))}
        <button type="button" className="btn btn-secondary" onClick={resetToEqual} style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 11.5 }}>
          Reset to Equal
        </button>
      </div>

      {/* Quick selection */}
      <div style={{ display: 'flex', gap: 8, fontSize: 11.5 }} className="muted">
        <button type="button" onClick={() => onSelectedChange(members.map(m => m.id))} style={{ background: 'none', border: 'none', color: 'var(--platinum)', cursor: 'pointer', padding: 0 }}>
          Select All
        </button>
        <span>·</span>
        <button type="button" onClick={() => onSelectedChange([])} style={{ background: 'none', border: 'none', color: 'var(--platinum)', cursor: 'pointer', padding: 0 }}>
          Clear All
        </button>
        <span style={{ marginLeft: 'auto' }}>{selectedIds.length} selected</span>
      </div>

      {/* Participant rows */}
      <div style={{ display: 'grid', gap: 6 }}>
        {members.map(m => {
          const checked = selectedIds.includes(m.id);
          const share = allocMap.get(m.id);
          return (
            <div
              key={m.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 8px',
                borderRadius: 10,
                background: checked ? 'rgba(255,255,255,0.04)' : 'transparent',
                border: '1px solid rgba(255,255,255,0.07)',
              }}
            >
              <input type="checkbox" checked={checked} onChange={() => toggle(m.id)} />
              <span style={{ fontSize: 13, flex: 1 }}>{m.label}</span>

              {checked && method !== 'equal' && (
                <input
                  type="number"
                  step={method === 'shares' ? '1' : '0.01'}
                  min={method === 'shares' ? '1' : '0'}
                  value={values[m.id] ?? ''}
                  onChange={e => onValuesChange({ ...values, [m.id]: e.target.value })}
                  placeholder={method === 'percentage' ? '%' : method === 'exact' ? currency : 'wt'}
                  style={{ width: 84, padding: '4px 6px', fontSize: 12.5, textAlign: 'right' }}
                />
              )}

              {checked && share !== undefined && (
                <span className="mono small muted" style={{ minWidth: 74, textAlign: 'right' }}>
                  {currency} {(share / 100).toFixed(2)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Validation summary */}
      {totalMinor > 0 && !outcome.ok && (
        <p className="small" style={{ color: '#fca5a5' }}>
          {outcome.error}
          {outcome.remainderMinor !== 0 && ` (Remaining: ${currency} ${(outcome.remainderMinor / 100).toFixed(2)})`}
        </p>
      )}
    </div>
  );
}
