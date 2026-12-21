'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { LockKeyhole } from 'lucide-react';
import { formatBytes, type FileRow } from '@/lib/files';
import type { SpaceView } from '@/lib/spaces';

export function FileTransferClient({
  sourceSpace,
  files,
  destinations,
}: {
  sourceSpace: SpaceView;
  files: FileRow[];
  destinations: SpaceView[];
}) {
  const router = useRouter();
  const key = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);
  const [fileId, setFileId] = useState(files[0]?.id || '');
  const [destId, setDestId] = useState(destinations[0]?.id || '');
  const [mode, setMode] = useState<'copy' | 'move'>('copy');
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setPending(true);
    try {
      const res = await fetch('/api/files/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId,
          sourceSpaceId: sourceSpace.id,
          destSpaceId: destId,
          mode,
          confirmPrivacy: confirmed,
          idempotencyKey: key.length >= 8 ? key : `ftrf-${key}000`,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; redirect?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Transfer failed.');
        setPending(false);
        return;
      }
      router.push(data.redirect || `/spaces/${destId}/files`);
      router.refresh();
    } catch {
      setError('Network error during file transfer.');
      setPending(false);
    }
  };

  if (files.length === 0 || destinations.length === 0) {
    return (
      <section className="stitch-card liquid-glass empty-state">
        <h2>{files.length === 0 ? 'No files to transfer' : 'No destination spaces available'}</h2>
        <p>{files.length === 0 ? 'Upload a file first before copying or moving.' : 'Create another space with write access first.'}</p>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} className="stitch-card liquid-glass form-card">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" className={`chip ${mode === 'copy' ? 'chip-active' : 'chip-default'}`} style={{ justifyContent: 'center' }} onClick={() => { setMode('copy'); setConfirmed(false); }}>
          Copy to Space
        </button>
        <button type="button" className={`chip ${mode === 'move' ? 'chip-active' : 'chip-default'}`} style={{ justifyContent: 'center' }} onClick={() => { setMode('move'); setConfirmed(false); }}>
          Move to Space
        </button>
      </div>

      <label className="field">
        <span>File</span>
        <select value={fileId} onChange={e => { setFileId(e.target.value); setConfirmed(false); }}>
          {files.map(f => (
            <option key={f.id} value={f.id}>{f.name} ({formatBytes(f.size_bytes)})</option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Destination space</span>
        <select value={destId} onChange={e => { setDestId(e.target.value); setConfirmed(false); }}>
          {destinations.map(d => (
            <option key={d.id} value={d.id}>{d.name} ({d.kind === 'personal' ? 'Private Vault' : 'Shared'})</option>
          ))}
        </select>
      </label>

      <label className="notice" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} style={{ marginTop: 3 }} />
        <span className="small" style={{ color: 'var(--platinum)' }}>
          <LockKeyhole size={12} style={{ verticalAlign: 'middle', marginRight: 4, color: 'var(--champagne)' }} aria-hidden="true" />
          Creates an independent file copy in the destination owner&apos;s Google Drive and verifies SHA-256 integrity. {mode === 'move' ? 'The source file is deleted only after verification succeeds.' : 'The original stays private and unchanged.'}
        </span>
      </label>

      {error && <p className="error-box" role="alert">{error}</p>}

      <button type="submit" className="btn btn-primary btn-full" disabled={pending || !confirmed}>
        {pending ? 'Transferring…' : `Confirm File ${mode === 'copy' ? 'Copy' : 'Move'}`}
      </button>
    </form>
  );
}
