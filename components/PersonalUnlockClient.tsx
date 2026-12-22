'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Delete, Fingerprint, LockKeyhole } from 'lucide-react';
import { unlockPersonalSpaceAction } from '@/app/lock-actions';

interface Props {
  personalId: string;
  enabled: boolean;
  lockMethod: 'pin6' | 'password';
}

export function PersonalUnlockClient({ personalId, enabled, lockMethod }: Props) {
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (value: string) => {
    setBusy(true);
    setError(null);
    const res = await unlockPersonalSpaceAction(value);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setPin('');
      return;
    }
    router.push(`/spaces/${personalId}`);
    router.refresh();
  };

  const pressDigit = (d: string) => {
    if (busy || pin.length >= 6) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 6) void submit(next);
  };

  if (!enabled) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, textAlign: 'center' }}>
        <div className="empty-icon" style={{ width: 62, height: 62 }}>
          <LockKeyhole size={26} aria-hidden="true" />
        </div>
        <div>
          <h1 style={{ fontSize: 23 }}>Personal Space</h1>
          <p className="muted small" style={{ maxWidth: 300, marginTop: 6 }}>
            Optional PIN/password lock is currently off. Your vault is still isolated by PostgreSQL RLS.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-full" onClick={() => router.push(`/spaces/${personalId}`)}>
          Open Personal Space
        </button>
      </div>
    );
  }

  if (lockMethod === 'password') {
    return (
      <form
        onSubmit={e => { e.preventDefault(); void submit(password); }}
        style={{ display: 'grid', gap: 14, width: '100%', maxWidth: 320, textAlign: 'center' }}
      >
        <div className="empty-icon" style={{ width: 62, height: 62, margin: '0 auto' }}>
          <LockKeyhole size={26} aria-hidden="true" />
        </div>
        <h1 style={{ fontSize: 23 }}>Unlock Personal Space</h1>
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="Enter vault password"
          required
          style={{ textAlign: 'center' }}
        />
        {error && <p className="error-box" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-full" disabled={busy}>
          {busy ? 'Verifying…' : 'Unlock Vault'}
        </button>
      </form>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, textAlign: 'center' }}>
      <div className="empty-icon" style={{ width: 62, height: 62 }}>
        <LockKeyhole size={26} aria-hidden="true" />
      </div>

      <div>
        <h1 style={{ fontSize: 23 }}>Personal Space Lock</h1>
        <p className="muted small" style={{ maxWidth: 300, marginTop: 6 }}>
          Enter your 6-digit PIN to unlock this session.
        </p>
      </div>

      <div className="pin-dots" aria-label={`${pin.length} of 6 digits entered`}>
        {[0, 1, 2, 3, 4, 5].map(i => (
          <span key={i} className={`pin-dot${i < pin.length ? ' active' : ''}`} />
        ))}
      </div>

      {error && <p className="error-box" role="alert" style={{ maxWidth: 300 }}>{error}</p>}

      <div className="pin-keypad" aria-label="6-digit PIN keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => (
          <button key={n} type="button" className="pin-key" disabled={busy} onClick={() => pressDigit(n)}>{n}</button>
        ))}
        <button type="button" className="pin-key" disabled aria-label="Biometric unavailable">
          <Fingerprint size={20} aria-hidden="true" />
        </button>
        <button type="button" className="pin-key" disabled={busy} onClick={() => pressDigit('0')}>0</button>
        <button type="button" className="pin-key" disabled={busy || pin.length === 0} aria-label="Backspace" onClick={() => setPin(p => p.slice(0, -1))}>
          <Delete size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
