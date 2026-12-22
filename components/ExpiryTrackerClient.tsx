'use client';

import { useState } from 'react';
import { Archive, CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import {
  createDocumentExpiryAction,
  deleteDocumentExpiryAction,
  renewDocumentExpiryAction,
  setDocumentExpiryStatusAction,
} from '@/app/expiry-actions';
import { money } from '@/lib/spaces';

export interface ExpiryDoc {
  id: string;
  title: string;
  doc_type: string;
  provider: string;
  expiry_date: string;
  renewal_cost_minor: number | null;
  status: 'active' | 'archived';
  reminder_offsets: number[];
  file_id: string | null;
}

const DOC_TYPES = [
  'Passport',
  'Driving Licence',
  'Insurance',
  'Vehicle',
  'Warranty',
  'Agreement',
  'Membership',
  'Credit Card',
  'Custom',
];

const OFFSET_OPTIONS = [90, 60, 30, 14, 7, 1, 0];

function daysUntil(isoDate: string): number {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00Z`);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

interface Props {
  spaceId: string;
  currency: string;
  canWrite: boolean;
  docs: ExpiryDoc[];
  files: Array<{ id: string; name: string }>;
}

export function ExpiryTrackerClient({ spaceId, currency, canWrite, docs, files }: Props) {
  const [filter, setFilter] = useState<'all' | 'expired' | '7d' | '30d' | '90d' | 'valid' | 'archived'>('all');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [renewDocId, setRenewDocId] = useState<string | null>(null);
  const [newExpiry, setNewExpiry] = useState('');
  const [renewCost, setRenewCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add form state
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState('Insurance');
  const [provider, setProvider] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [costInput, setCostInput] = useState('');
  const [notes, setNotes] = useState('');
  const [fileId, setFileId] = useState('');
  const [offsets, setOffsets] = useState<number[]>([30, 7, 1, 0]);

  const counts = { expired: 0, d7: 0, d30: 0, d90: 0 };
  for (const d of docs) {
    if (d.status !== 'active') continue;
    const left = daysUntil(d.expiry_date);
    if (left < 0) counts.expired++;
    else if (left <= 7) counts.d7++;
    else if (left <= 30) counts.d30++;
    else if (left <= 90) counts.d90++;
  }

  const visible = docs.filter(d => {
    const left = daysUntil(d.expiry_date);
    if (filter === 'archived' && d.status !== 'archived') return false;
    if (filter !== 'archived' && filter !== 'all' && d.status !== 'active') return false;
    if (filter === 'expired' && left >= 0) return false;
    if (filter === '7d' && (left < 0 || left > 7)) return false;
    if (filter === '30d' && (left < 0 || left > 30)) return false;
    if (filter === '90d' && (left < 0 || left > 90)) return false;
    if (filter === 'valid' && left <= 90) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return d.title.toLowerCase().includes(q) || d.doc_type.toLowerCase().includes(q) || d.provider.toLowerCase().includes(q);
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const costNum = costInput ? Number.parseFloat(costInput) : NaN;
    const res = await createDocumentExpiryAction({
      spaceId,
      title: title.trim(),
      docType,
      provider: provider.trim(),
      issueDate: null,
      expiryDate,
      renewalCostMinor: Number.isFinite(costNum) && costNum >= 0 ? Math.round(costNum * 100) : null,
      notes: notes.trim(),
      fileId: fileId || null,
      reminderOffsets: offsets,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setTitle('');
    setProvider('');
    setExpiryDate('');
    setCostInput('');
    setNotes('');
    setFileId('');
    setShowForm(false);
  };

  const handleRenew = async (docId: string) => {
    if (!newExpiry) {
      setError('Select the new expiry date.');
      return;
    }
    setBusy(true);
    setError(null);
    const costNum = renewCost ? Number.parseFloat(renewCost) : NaN;
    const res = await renewDocumentExpiryAction({
      spaceId,
      documentId: docId,
      newExpiryDate: newExpiry,
      renewalCostMinor: Number.isFinite(costNum) && costNum >= 0 ? Math.round(costNum * 100) : null,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRenewDocId(null);
    setNewExpiry('');
    setRenewCost('');
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Summary strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 10 }}>
          <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#fca5a5' }}>{counts.expired}</div>
          <div className="muted" style={{ fontSize: 11 }}>Expired</div>
        </div>
        <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 10 }}>
          <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#fcd34d' }}>{counts.d7}</div>
          <div className="muted" style={{ fontSize: 11 }}>≤ 7 days</div>
        </div>
        <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 10 }}>
          <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>{counts.d30}</div>
          <div className="muted" style={{ fontSize: 11 }}>≤ 30 days</div>
        </div>
        <div className="stitch-card liquid-glass" style={{ textAlign: 'center', padding: 10 }}>
          <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#86efac' }}>{counts.d90}</div>
          <div className="muted" style={{ fontSize: 11 }}>≤ 90 days</div>
        </div>
      </div>

      {canWrite && (
        <button type="button" className="btn btn-primary btn-full" onClick={() => setShowForm(v => !v)}>
          <Plus size={15} aria-hidden="true" /> {showForm ? 'Close Form' : 'Add Document'}
        </button>
      )}

      {error && <p className="error-box" role="alert">{error}</p>}

      {showForm && canWrite && (
        <form onSubmit={handleCreate} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ fontSize: 15 }}>Track Document Expiry</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Document Name</span>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Car Insurance" required />
            </label>
            <label className="field">
              <span>Type</span>
              <select value={docType} onChange={e => setDocType(e.target.value)}>
                {DOC_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Expiry Date</span>
              <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} required />
            </label>
            <label className="field">
              <span>Renewal Cost ({currency})</span>
              <input type="number" step="0.01" min="0" value={costInput} onChange={e => setCostInput(e.target.value)} placeholder="Optional" />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">
              <span>Provider (optional)</span>
              <input value={provider} onChange={e => setProvider(e.target.value)} placeholder="e.g. HDFC Ergo" />
            </label>
            <label className="field">
              <span>Link File (optional)</span>
              <select value={fileId} onChange={e => setFileId(e.target.value)}>
                <option value="">No linked file</option>
                {files.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          </div>
          <div>
            <span className="small muted" style={{ display: 'block', marginBottom: 4 }}>Reminder offsets (days before expiry)</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {OFFSET_OPTIONS.map(off => {
                const active = offsets.includes(off);
                return (
                  <button
                    key={off}
                    type="button"
                    className={`chip ${active ? 'chip-active' : 'chip-default'}`}
                    onClick={() => setOffsets(prev => active ? prev.filter(x => x !== off) : [...prev, off])}
                  >
                    {off === 0 ? 'On day' : `${off}d`}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="field">
            <span>Notes (avoid sensitive ID numbers)</span>
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional reminder note" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Document'}
          </button>
        </form>
      )}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {(['all', 'expired', '7d', '30d', '90d', 'valid', 'archived'] as const).map(f => (
          <button key={f} type="button" className={`chip ${filter === f ? 'chip-active' : 'chip-default'}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f.toUpperCase()}
          </button>
        ))}
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search…"
          style={{ marginLeft: 'auto', maxWidth: 150, padding: '6px 10px', fontSize: 12.5 }}
        />
      </div>

      {/* Document list */}
      {visible.length === 0 ? (
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><CalendarClock size={22} aria-hidden="true" /></div>
          <h2>No documents in this view</h2>
          <p>Track passports, insurance, warranties, and renewals here.</p>
        </section>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {visible.map(d => {
            const left = daysUntil(d.expiry_date);
            const badgeColor = d.status === 'archived' ? 'var(--muted)' : left < 0 ? '#fca5a5' : left <= 30 ? '#fcd34d' : '#86efac';
            return (
              <section key={d.id} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <strong style={{ fontSize: 14.5 }}>{d.title}</strong>
                    <p className="muted small">
                      {d.doc_type}{d.provider ? ` · ${d.provider}` : ''} · Expires {d.expiry_date}
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="mono small" style={{ color: badgeColor, fontWeight: 600 }}>
                      {d.status === 'archived' ? 'Archived' : left < 0 ? `${Math.abs(left)}d overdue` : `${left}d left`}
                    </span>
                    {d.renewal_cost_minor !== null && (
                      <div className="mono muted" style={{ fontSize: 11.5 }}>{money(d.renewal_cost_minor, currency)}</div>
                    )}
                  </div>
                </div>

                {canWrite && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {d.status === 'active' && (
                      <>
                        <button type="button" className="btn btn-primary" onClick={() => setRenewDocId(renewDocId === d.id ? null : d.id)}>
                          <CheckCircle2 size={13} aria-hidden="true" /> Mark Renewed
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setDocumentExpiryStatusAction(spaceId, d.id, 'archived')}>
                          <Archive size={13} aria-hidden="true" /> Archive
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        if (window.confirm(`Delete "${d.title}"?`)) deleteDocumentExpiryAction(spaceId, d.id);
                      }}
                    >
                      <Trash2 size={13} aria-hidden="true" /> Delete
                    </button>
                  </div>
                )}

                {renewDocId === d.id && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <input type="date" value={newExpiry} onChange={e => setNewExpiry(e.target.value)} required />
                    <input type="number" step="0.01" min="0" value={renewCost} onChange={e => setRenewCost(e.target.value)} placeholder={`Cost (${currency})`} />
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => handleRenew(d.id)}>Save</button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
