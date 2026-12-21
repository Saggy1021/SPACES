'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CloudUpload } from 'lucide-react';
import { ALLOWED_MIME_TYPES, FILE_CATEGORIES, VERCEL_SAFE_PROXY_BYTES, formatBytes } from '@/lib/files';

export function UploadFileClient({ spaceId }: { spaceId: string }) {
  const router = useRouter();
  const key = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);

  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState('Document');
  const [expiryDate, setExpiryDate] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!file) {
      setError('Choose a file first.');
      return;
    }
    if (file.size <= 0 || file.size > VERCEL_SAFE_PROXY_BYTES) {
      setError('Direct upload supports files up to 4 MB safely on serverless hosting.');
      return;
    }
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
      setError('Allowed types: PDF, JPG, PNG, WebP, TXT, CSV, DOCX, XLSX.');
      return;
    }

    setPending(true);
    try {
      const fd = new FormData();
      fd.set('space_id', spaceId);
      fd.set('category', category);
      if (expiryDate) fd.set('expiry_date', expiryDate);
      fd.set('idempotency_key', key.length >= 8 ? key : `file-${key}000`);
      fd.set('file', file);

      const res = await fetch('/api/files/upload', { method: 'POST', body: fd });
      const data = (await res.json()) as { ok?: boolean; error?: string; redirect?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Upload failed.');
        setPending(false);
        return;
      }
      router.push(data.redirect || `/spaces/${spaceId}/files`);
      router.refresh();
    } catch {
      setError('Network error during upload.');
      setPending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="stitch-card liquid-glass form-card">
      <label className="scanner-frame" style={{ height: 168, cursor: 'pointer' }}>
        <CloudUpload size={32} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
        <span style={{ fontWeight: 600, fontSize: 14 }}>
          {file ? file.name : 'Tap to choose a file'}
        </span>
        <span className="muted small">
          {file ? formatBytes(file.size) : 'PDF, JPG, PNG, WebP, MP4, WebM, MOV, TXT, CSV, DOCX, XLSX · Max 4 MB direct'}
        </span>
        <input
          type="file"
          accept={ALLOWED_MIME_TYPES.join(',')}
          className="sr-only"
          onChange={e => setFile(e.target.files?.[0] || null)}
        />
      </label>

      <div className="field-row">
        <label className="field">
          <span>Category</span>
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {FILE_CATEGORIES.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Expiry date (optional)</span>
          <input
            type="date"
            className="mono"
            value={expiryDate}
            onChange={e => setExpiryDate(e.target.value)}
          />
        </label>
      </div>

      {error && <p className="error-box" role="alert">{error}</p>}

      <button type="submit" className="btn btn-primary btn-full" disabled={pending || !file}>
        {pending ? 'Uploading to Drive…' : 'Upload File'}
      </button>
    </form>
  );
}
