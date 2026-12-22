'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { lockPersonalSpaceNowAction, savePersonalLockAction } from '@/app/lock-actions';

interface Props {
  userEmail: string;
  initialEnabled: boolean;
  initialMethod: 'pin6' | 'password';
  initialTimeout: number;
}

export function SecuritySettingsClient({
  userEmail,
  initialEnabled,
  initialMethod,
  initialTimeout,
}: Props) {
  const [wasEnabled, setWasEnabled] = useState(initialEnabled);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [method, setMethod] = useState<'pin6' | 'password'>(initialMethod);
  const [timeoutMinutes, setTimeoutMinutes] = useState(initialTimeout === 0 ? 1 : initialTimeout);
  const [secret, setSecret] = useState('');
  const [currentSecret, setCurrentSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    const res = await savePersonalLockAction({
      enabled,
      lockMethod: method,
      secret,
      currentSecret,
      timeoutMinutes,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setWasEnabled(enabled);
    setSecret('');
    setCurrentSecret('');
    setMsg(enabled ? 'Personal Space lock saved.' : 'Personal Space lock disabled.');
  };

  const handleLockNow = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    const result = await lockPersonalSpaceNowAction();
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setMsg('Personal Space locked on all sessions.');
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <form onSubmit={handleSave} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="stitch-row-icon"><LockKeyhole size={17} aria-hidden="true" /></div>
          <div>
            <h2 style={{ fontSize: 15.5 }}>Personal Space Vault Lock</h2>
            <p className="muted small">Server-verified scrypt hash · 5-attempt cooldown · RLS always active</p>
          </div>
        </div>

        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          Enable extra Personal Space lock
        </label>

        {wasEnabled && (
          <label className="field">
            <span>Current PIN or Password (required to update/disable)</span>
            <input
              type="password"
              value={currentSecret}
              onChange={e => setCurrentSecret(e.target.value)}
              placeholder="Enter current credential"
              required
            />
          </label>
        )}

        {enabled && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="field">
                <span>Unlock Method</span>
                <select value={method} onChange={e => setMethod(e.target.value as 'pin6' | 'password')}>
                  <option value="pin6">6-digit PIN</option>
                  <option value="password">Custom Password</option>
                </select>
              </label>
              <label className="field">
                <span>Auto-lock timeout</span>
                <select value={timeoutMinutes} onChange={e => setTimeoutMinutes(Number(e.target.value))}>
                  <option value={1}>1 minute (minimum)</option>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                </select>
              </label>
            </div>

            <label className="field">
              <span>{method === 'pin6' ? 'New 6-digit PIN' : 'New Password (min 8 chars)'}</span>
              <input
                type="password"
                inputMode={method === 'pin6' ? 'numeric' : 'text'}
                maxLength={method === 'pin6' ? 6 : 128}
                value={secret}
                onChange={e => setSecret(e.target.value)}
                placeholder={wasEnabled ? 'Leave blank to keep current' : method === 'pin6' ? '••••••' : '••••••••'}
                required={!wasEnabled}
              />
            </label>
          </>
        )}

        {error && <p className="error-box" role="alert">{error}</p>}
        {msg && <p className="small" style={{ color: 'var(--platinum)' }}>{msg}</p>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Lock Settings'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleLockNow}>
            Lock Now
          </button>
        </div>

        <Link href="/personal/unlock" className="btn btn-secondary btn-full">
          Open Unlock Screen
        </Link>
      </form>

      <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
        <h2 style={{ fontSize: 15.5 }}>Active Session</h2>
        <div className="stitch-row">
          <div className="stitch-row-left">
            <div className="stitch-row-icon"><ShieldCheck size={17} aria-hidden="true" /></div>
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Current browser session</p>
              <p className="muted small">{userEmail}</p>
            </div>
          </div>
          <span className="badge badge-champagne">Active</span>
        </div>
      </section>
    </div>
  );
}
