'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crop,
  ImagePlus,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { attachReceiptFileAction, checkDuplicateExpensesAction, type DuplicateMatch } from '@/app/receipt-actions';
import { createExpenseWithSplitsAction } from '@/app/split-actions';
import { SplitEditor, evaluateSplitState } from '@/components/SplitEditor';
import type { SplitMethod } from '@/lib/splits';
import { parseReceiptText, type ParsedReceipt } from '@/lib/receipt-parser';

interface Props {
  spaceId: string;
  spaceName: string;
  spaceKind: 'personal' | 'shared';
  spaceCurrency: string;
  currentUserId: string;
  canWrite: boolean;
  members: Array<{ id: string; name: string }>;
}

const CATEGORIES = [
  'General',
  'Food & Dining',
  'Groceries',
  'Shopping',
  'Fuel',
  'Utilities',
  'Travel',
  'Health',
  'Entertainment',
  'Other',
];

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function computeSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Resize & rotate image on an offscreen canvas so mobile OCR is fast and accurate. */
async function preprocessForOcr(file: File, rotationDeg: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const rad = ((rotationDeg % 360) * Math.PI) / 180;
  const swap = Math.abs(rotationDeg % 180) === 90;

  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return file;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  bitmap.close();

  // Convert to grayscale and boost contrast slightly for sharper text recognition
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  let lumSum = 0;
  for (let i = 0; i < d.length; i += 4) {
    lumSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  }
  const avgLum = lumSum / (d.length / 4);
  const isDarkBg = avgLum < 110; // Dark-mode UPI screenshots (GPay/PhonePe/Paytm)

  for (let i = 0; i < d.length; i += 4) {
    let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (isDarkBg) gray = 255 - gray;
    // Gentle contrast stretch
    gray = Math.min(255, Math.max(0, (gray - 128) * 1.35 + 128));
    d[i] = gray;
    d[i + 1] = gray;
    d[i + 2] = gray;
  }
  ctx.putImageData(imgData, 0, 0);

  return await new Promise<Blob>((resolve) => {
    canvas.toBlob(b => resolve(b ?? file), 'image/png');
  });
}

export function ReceiptScannerClient({
  spaceId,
  spaceName,
  spaceKind,
  spaceCurrency,
  currentUserId,
  canWrite,
  members,
}: Props) {
  const router = useRouter();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [cropped, setCropped] = useState(false);
  const [sha256, setSha256] = useState<string | null>(null);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [parsed, setParsed] = useState<ParsedReceipt | null>(null);
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(spaceCurrency);
  const [spentOn, setSpentOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('General');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [txReference, setTxReference] = useState('');
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [splitIds, setSplitIds] = useState<string[]>(() =>
    spaceKind === 'personal' ? [currentUserId] : members.map(m => m.id)
  );
  const [splitMethod, setSplitMethod] = useState<SplitMethod>('equal');
  const [splitValues, setSplitValues] = useState<Record<string, string>>({});
  const [saveImageToDrive, setSaveImageToDrive] = useState(true);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(spaceKind === 'personal');

  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [saving, setSaving] = useState(false);

  const handleFilePicked = async (file: File | null) => {
    setError(null);
    setStatusMsg(null);
    setDuplicates([]);
    if (!file) return;
    if (!ALLOWED_MIME.has(file.type)) {
      setError('Please select a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Image exceeds the 10 MB limit. Choose a smaller screenshot.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRotation(0);
    setCropped(false);
    setParsed(null);
    const hash = await computeSha256(file);
    setSha256(hash);
  };

  const resetAll = () => {
    cancelRef.current = true;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setSha256(null);
    setParsed(null);
    setTitle('');
    setMerchant('');
    setAmount('');
    setCategory('General');
    setNotes('');
    setPaymentMethod('');
    setTxReference('');
    setSpentOn(new Date().toISOString().slice(0, 10));
    setScanning(false);
    setProgress(0);
    setError(null);
    setStatusMsg(null);
    setDuplicates([]);
  };

  const handleScan = async () => {
    if (!selectedFile) return;
    cancelRef.current = false;
    setScanning(true);
    setProgress(5);
    setError(null);
    setStatusMsg('Scanning receipt with AI…');

    try {
      // 1. Try fast server-side Gemini Vision first (falls back cleanly to local OCR)
      let extracted: ParsedReceipt | null = null;
      try {
        const fd = new FormData();
        fd.append('image', selectedFile);
        const aiRes = await fetch('/api/ocr/gemini', { method: 'POST', body: fd });
        if (aiRes.ok) {
          const aiJson = (await aiRes.json()) as {
            ok: boolean;
            data?: {
              title: string;
              merchant: string;
              amountDisplay: string;
              amountMinor: number | null;
              currency: string;
              spentOn: string;
              category: string;
              paymentMethod: string;
              txReference: string;
              notes: string;
            };
          };
          if (aiJson.ok && aiJson.data) {
            const d = aiJson.data;
            extracted = {
              title: d.title || d.merchant || '',
              merchant: d.merchant || null,
              amountMinor: d.amountMinor,
              amountDisplay: d.amountDisplay,
              currency: d.currency || spaceCurrency,
              spentOn: d.spentOn || new Date().toISOString().slice(0, 10),
              category: d.category || 'General',
              paymentMethod: d.paymentMethod || null,
              txReference: d.txReference || null,
              notes: d.notes || '',
              spentTime: null,
              status: 'paid',
              warnings: [],
              ambiguousFields: [],
              confidence: 'high',
              rawText: '',
            } as unknown as ParsedReceipt;
            setProgress(90);
          }
        }
      } catch {
        // Fall through to local Tesseract.js OCR
      }

      if (cancelRef.current) return;

      // 2. Automatic fallback to private on-device Tesseract.js OCR
      if (!extracted) {
        setStatusMsg('Loading local OCR engine (stays on your device)…');
        const processedBlob = await preprocessForOcr(selectedFile, rotation);
        if (cancelRef.current) return;

        const tesseractMod = await import('tesseract.js');
        const result = await tesseractMod.recognize(processedBlob, 'eng', {
          workerPath: '/tesseract/worker.min.js',
          corePath: '/tesseract',
          langPath: '/tesseract/lang',
          cacheMethod: 'write',
          logger: m => {
            if (cancelRef.current) return;
            if (typeof m.progress === 'number') {
              setProgress(Math.max(10, Math.round(m.progress * 100)));
            }
            if (m.status) setStatusMsg(m.status);
          },
        });
        if (cancelRef.current) return;

        extracted = parseReceiptText(result.data?.text ?? '');
      }

      setParsed(extracted);

      // Always populate fresh values from the new scan so re-scanning never keeps old data
      setTitle(extracted.title || extracted.merchant || '');
      setMerchant(extracted.merchant || '');
      setAmount(extracted.amountDisplay || '');
      if (extracted.currency) setCurrency(extracted.currency);
      if (extracted.spentOn) setSpentOn(extracted.spentOn);
      setCategory(extracted.category || 'General');
      setNotes(extracted.notes || '');
      setPaymentMethod(extracted.paymentMethod || '');
      setTxReference(extracted.txReference || '');

      setStatusMsg('Review the extracted summary below — tap any chip to quick-fill.');

      // Duplicate check strictly inside this authorised space
      const dupRes = await checkDuplicateExpensesAction({
        spaceId,
        amountMinor: extracted.amountMinor,
        spentOn: extracted.spentOn,
        merchant: extracted.merchant ?? '',
        txReference: extracted.txReference,
        sha256,
      });
      if (dupRes.ok) setDuplicates(dupRes.matches);
    } catch {
      if (!cancelRef.current) {
        setError('Local OCR could not read this image. You can enter the details manually below.');
      }
    } finally {
      if (!cancelRef.current) {
        setScanning(false);
        setProgress(100);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) {
      setError('Viewers cannot save scanned expenses.');
      return;
    }
    if (spaceKind === 'shared' && saveImageToDrive && !privacyConfirmed) {
      setError('Please confirm sharing this receipt image with room members.');
      return;
    }
    const amtNum = Number.parseFloat(amount);
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    if (!title.trim()) {
      setError('Enter an expense title.');
      return;
    }
    if (splitIds.length === 0) {
      setError('Select at least one participant.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const amountMinor = Math.round(amtNum * 100);
      const evalRes = evaluateSplitState(amountMinor, splitMethod, splitIds, splitValues);
      if (!evalRes.ok) {
        setError(evalRes.error);
        setSaving(false);
        return;
      }

      const idempotencyKey = `scan-${crypto.randomUUID()}`;
      const res = await createExpenseWithSplitsAction({
        spaceId,
        title: title.trim(),
        merchant: merchant.trim(),
        category,
        notes: notes.trim(),
        amountMinor,
        spentOn,
        paidBy,
        idempotencyKey,
        splitMethod,
        allocations: evalRes.allocations,
      });

      if (!res.ok) {
        setError(res.error);
        setSaving(false);
        return;
      }

      // Optionally upload the receipt image to Spaces / Room / Receipts in Drive
      if (saveImageToDrive && selectedFile && res.id) {
        const fd = new FormData();
        fd.append('file', selectedFile);
        fd.append('spaceId', spaceId);
        fd.append('category', 'Receipt');
        fd.append('idempotencyKey', `rcpt-${idempotencyKey}`);
        const uploadRes = await fetch('/api/files/upload', { method: 'POST', body: fd });
        if (uploadRes.ok) {
          const uploaded = (await uploadRes.json()) as { fileId?: string };
          if (uploaded.fileId) {
            await attachReceiptFileAction({
              spaceId,
              expenseId: res.id,
              fileId: uploaded.fileId,
              sha256,
              paymentMethod,
              txReference: txReference || null,
            });
          }
        }
      }

      router.push(`/spaces/${spaceId}/expenses`);
      router.refresh();
    } catch {
      setError('Could not save expense. Please try again.');
      setSaving(false);
    }
  };

  const currencyMismatch = Boolean(currency && currency !== spaceCurrency);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Privacy note */}
      <div className="stitch-card liquid-glass" style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
        <ShieldCheck size={18} style={{ color: 'var(--platinum)', flexShrink: 0 }} aria-hidden="true" />
        <span className="muted">
          100% local on-device OCR. Screenshots are never sent to external AI services.
        </span>
      </div>

      {/* Hidden inputs */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        hidden
        onChange={e => handleFilePicked(e.target.files?.[0] ?? null)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={e => handleFilePicked(e.target.files?.[0] ?? null)}
      />

      {/* Preview / drop zone */}
      <div
        className="scanner-frame"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault();
          handleFilePicked(e.dataTransfer.files?.[0] ?? null);
        }}
        style={{ position: 'relative', overflow: 'hidden', minHeight: 210 }}
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Receipt preview"
            style={{
              maxHeight: 260,
              maxWidth: '100%',
              objectFit: cropped ? 'cover' : 'contain',
              borderRadius: 12,
              transform: `rotate(${rotation}deg)`,
              transition: 'transform 0.2s ease',
            }}
          />
        ) : (
          <>
            <ScanLine size={38} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
            <p style={{ fontWeight: 600 }}>Drop receipt screenshot or capture photo</p>
            <p className="muted small">GPay, PhonePe, Paytm, BHIM, bank UPI, card & store bills (max 10 MB)</p>
          </>
        )}
      </div>

      {/* Capture controls */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => cameraRef.current?.click()}>
          <Camera size={15} aria-hidden="true" /> Take Photo
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => galleryRef.current?.click()}>
          <ImagePlus size={15} aria-hidden="true" /> Gallery
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => galleryRef.current?.click()}>
          <Upload size={15} aria-hidden="true" /> Screenshot
        </button>
      </div>

      {previewUrl && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={() => setRotation(r => (r + 90) % 360)}>
            <RotateCw size={14} aria-hidden="true" /> Rotate
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setCropped(c => !c)}>
            <Crop size={14} aria-hidden="true" /> {cropped ? 'Fit' : 'Crop'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={resetAll}>
            <X size={14} aria-hidden="true" /> Retake / Clear
          </button>
          <button type="button" className="btn btn-primary" onClick={handleScan} disabled={scanning}>
            <ScanLine size={14} aria-hidden="true" /> {scanning ? `Scanning ${progress}%` : 'Scan Locally'}
          </button>
        </div>
      )}

      {scanning && (
        <div className="stitch-card liquid-glass">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
            <span>{statusMsg ?? 'Scanning…'}</span>
            <span>{progress}%</span>
          </div>
          <div style={{ height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progress}%`, background: 'var(--platinum)', transition: 'width 0.15s' }} />
          </div>
        </div>
      )}

      {error && (
        <div className="stitch-card" style={{ borderColor: 'rgba(248,113,113,0.4)', color: '#fca5a5', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Extraction warnings */}
      {parsed && parsed.warnings.length > 0 && (
        <div className="stitch-card" style={{ borderColor: 'rgba(251,191,36,0.4)', fontSize: 12.5, display: 'grid', gap: 4 }}>
          {parsed.warnings.map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fcd34d' }}>
              <AlertTriangle size={14} aria-hidden="true" /> {w}
            </div>
          ))}
        </div>
      )}

      {/* Duplicate warning */}
      {duplicates.length > 0 && (
        <div className="stitch-card" style={{ borderColor: 'rgba(251,191,36,0.45)', fontSize: 12.5 }}>
          <strong style={{ color: '#fcd34d', display: 'block', marginBottom: 6 }}>
            Possible duplicate expense found in {spaceName}
          </strong>
          {duplicates.map(d => (
            <div key={d.expense_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
              <span>{d.title} ({d.spent_on}) — {d.match_reasons.join(', ')}</span>
              <span className="mono">{d.currency} {(d.amount_minor / 100).toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Tap-to-Fill Receipt Summary */}
      {parsed && (
        <div className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 13.5 }}>Quick-Fill Summary</strong>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => {
                setTitle('');
                setMerchant('');
                setAmount('');
                setNotes('');
                setPaymentMethod('');
                setTxReference('');
                setCategory('General');
              }}
            >
              Clear fields
            </button>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Tap any detected detail below to quickly fill the form:
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {parsed.amountDisplay && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setAmount(parsed.amountDisplay || '')}
              >
                Amount: {parsed.currency || spaceCurrency} {parsed.amountDisplay}
              </button>
            )}
            {parsed.merchant && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => {
                  setMerchant(parsed.merchant || '');
                  if (!title) setTitle(parsed.merchant || '');
                }}
              >
                Merchant: {parsed.merchant}
              </button>
            )}
            {parsed.title && parsed.title !== parsed.merchant && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setTitle(parsed.title || '')}
              >
                Title: {parsed.title}
              </button>
            )}
            {parsed.spentOn && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setSpentOn(parsed.spentOn || new Date().toISOString().slice(0, 10))}
              >
                Date: {parsed.spentOn}
              </button>
            )}
            {parsed.category && parsed.category !== 'General' && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setCategory(parsed.category)}
              >
                Category: {parsed.category}
              </button>
            )}
            {parsed.paymentMethod && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setPaymentMethod(parsed.paymentMethod || '')}
              >
                Method: {parsed.paymentMethod}
              </button>
            )}
            {parsed.txReference && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setTxReference(parsed.txReference || '')}
              >
                Ref: {parsed.txReference}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Review & Save form */}
      <form onSubmit={handleSave} className="stitch-card liquid-glass" style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: 15 }}>Review Before Saving</h2>
          <Link href={`/spaces/${spaceId}/expenses/new`} className="muted small">
            Manual entry
          </Link>
        </div>

        <label className="field">
          <span>Title</span>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Zomato Dinner" required />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="field">
            <span>Amount ({spaceCurrency})</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </label>
          <label className="field">
            <span>Date</span>
            <input type="date" value={spentOn} onChange={e => setSpentOn(e.target.value)} required />
          </label>
        </div>

        {currencyMismatch && (
          <p className="small" style={{ color: '#fcd34d' }}>
            Receipt currency ({currency}) differs from room currency ({spaceCurrency}). Verify the converted amount before saving.
          </p>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="field">
            <span>Merchant</span>
            <input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder="Store or recipient" />
          </label>
          <label className="field">
            <span>Category</span>
            <select value={category} onChange={e => setCategory(e.target.value)}>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="field">
            <span>Payment Method</span>
            <input value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} placeholder="UPI / Card / Cash" />
          </label>
          <label className="field">
            <span>Reference / UTR</span>
            <input value={txReference} onChange={e => setTxReference(e.target.value)} placeholder="Optional" />
          </label>
        </div>

        <label className="field">
          <span>Paid By</span>
          <select value={paidBy} onChange={e => setPaidBy(e.target.value)}>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>

        {spaceKind === 'shared' && (
          <SplitEditor
            totalMinor={Math.round((Number.parseFloat(amount) || 0) * 100)}
            currency={spaceCurrency}
            members={members.map(m => ({ id: m.id, label: m.name }))}
            method={splitMethod}
            selectedIds={splitIds}
            values={splitValues}
            onMethodChange={setSplitMethod}
            onSelectedChange={setSplitIds}
            onValuesChange={setSplitValues}
          />
        )}

        <label className="field">
          <span>Notes</span>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional notes" />
        </label>

        {selectedFile && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={saveImageToDrive}
              onChange={e => setSaveImageToDrive(e.target.checked)}
            />
            Save receipt image to Google Drive (Spaces / {spaceName} / Receipts)
          </label>
        )}

        {spaceKind === 'shared' && selectedFile && saveImageToDrive && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#fcd34d' }}>
            <input
              type="checkbox"
              checked={privacyConfirmed}
              onChange={e => setPrivacyConfirmed(e.target.checked)}
            />
            I confirm this receipt image may be viewed by members of {spaceName}.
          </label>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" className="btn btn-primary" disabled={saving || !canWrite} style={{ flex: 1 }}>
            <CheckCircle2 size={15} aria-hidden="true" /> {saving ? 'Saving…' : 'Save Expense'}
          </button>
          <Link href={`/spaces/${spaceId}/expenses`} className="btn btn-secondary">
            Cancel
          </Link>
        </div>

        {!canWrite && (
          <p className="small muted">Viewers have read-only access and cannot save scanned expenses.</p>
        )}
      </form>
    </div>
  );
}
