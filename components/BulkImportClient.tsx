'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileText, Images, ShieldCheck, Upload } from 'lucide-react';
import {
  detectCsvMapping,
  parseBankStatementCsv,
  parseCsvMatrix,
  type ParsedStatementRow,
} from '@/lib/csv-import';
import { parsePdfStatementText } from '@/lib/pdf-import';
import { parseReceiptText } from '@/lib/receipt-parser';
import { createExpenseWithSplitsAction } from '@/app/split-actions';
import { calculateSplits } from '@/lib/splits';
import { money } from '@/lib/spaces';

interface Props {
  spaceId: string;
  spaceName: string;
  spaceKind: 'personal' | 'shared';
  currency: string;
  currentUserId: string;
  canWrite: boolean;
  members: Array<{ id: string; label: string }>;
}

export function BulkImportClient({
  spaceId,
  spaceName,
  spaceKind,
  currency,
  currentUserId,
  canWrite,
  members,
}: Props) {
  const router = useRouter();
  const csvRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<ParsedStatementRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(spaceKind === 'personal');
  const [summary, setSummary] = useState<{ ok: number; skipped: number; failed: number } | null>(null);

  const handleCsvFile = async (file: File | null) => {
    setError(null);
    setSummary(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('CSV file exceeds 5 MB limit.');
      return;
    }
    try {
      const text = await file.text();
      const matrix = parseCsvMatrix(text);
      if (matrix.length < 2) {
        setError('CSV file needs a header row and at least one transaction row.');
        return;
      }
      const mapping = detectCsvMapping(matrix[0]);
      const parsed = parseBankStatementCsv(matrix, mapping, true);
      setRows(parsed);
      setFileName(file.name);
    } catch {
      setError('Could not read CSV file.');
    }
  };

  const handleMultiScreenshots = async (files: FileList | null) => {
    setError(null);
    setSummary(null);
    if (!files || files.length === 0) return;
    const list = Array.from(files).slice(0, 10);
    setScanStatus(`Preparing local OCR for ${list.length} screenshot(s)…`);
    try {
      const tesseractMod = await import('tesseract.js');
      const extracted: ParsedStatementRow[] = [];
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 10 * 1024 * 1024) {
          continue;
        }
        setScanStatus(`Scanning ${i + 1} / ${list.length}: ${f.name}`);
        const res = await tesseractMod.recognize(f, 'eng', {
          workerPath: '/tesseract/worker.min.js',
          corePath: '/tesseract',
          langPath: '/tesseract/lang',
          cacheMethod: 'none',
        });
        const parsed = parseReceiptText(res.data?.text ?? '');
        const warnings = [...parsed.warnings];
        if (parsed.amountMinor === null) warnings.push('Missing amount');
        if (!parsed.spentOn) warnings.push('Missing date');
        extracted.push({
          rowKey: `img-${Date.now()}-${i}`,
          title: parsed.title ?? f.name.replace(/\.[^.]+$/, ''),
          merchant: parsed.merchant ?? '',
          description: parsed.notes,
          amountMinor: parsed.amountMinor,
          spentOn: parsed.spentOn,
          direction: parsed.status === 'refunded' ? 'refund' : 'debit',
          category: parsed.category,
          txReference: parsed.txReference,
          selected: parsed.status !== 'failed' && parsed.status !== 'pending' && parsed.amountMinor !== null && parsed.spentOn !== null,
          warnings,
        });
      }
      setRows(prev => [...prev, ...extracted]);
      setFileName(`${list.length} screenshot(s)`);
    } catch {
      setError('Could not scan screenshots locally.');
    } finally {
      setScanStatus(null);
    }
  };

  const handlePdfFile = async (file: File | null) => {
    setError(null);
    setSummary(null);
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('PDF exceeds 10 MB limit.');
      return;
    }
    setScanStatus('Extracting PDF statement locally…');
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      const buf = await file.arrayBuffer();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
      const maxPages = Math.min(doc.numPages, 20);
      const pagesText: string[] = [];
      for (let p = 1; p <= maxPages; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        pagesText.push(content.items.map(item => ('str' in item ? item.str : '')).join(' '));
      }
      const parsed = parsePdfStatementText(pagesText);
      if (parsed.length === 0) {
        setError('No selectable transactions found in this PDF. Try exporting as CSV or uploading screenshots.');
      } else {
        setRows(prev => [...prev, ...parsed]);
        setFileName(file.name);
      }
    } catch {
      setError('Could not read PDF. Password-protected or unsupported PDFs should be exported as CSV.');
    } finally {
      setScanStatus(null);
    }
  };

  const selectedRows = rows.filter(r => r.selected && r.amountMinor !== null && r.spentOn !== null);
  const selectedTotal = selectedRows.reduce((s, r) => s + (r.amountMinor ?? 0), 0);

  const toggleRow = (rowKey: string) => {
    setRows(prev => prev.map(r => (r.rowKey === rowKey ? { ...r, selected: !r.selected } : r)));
  };

  const selectAll = () => setRows(prev => prev.map(r => ({ ...r, selected: r.amountMinor !== null && r.spentOn !== null })));
  const deselectAll = () => setRows(prev => prev.map(r => ({ ...r, selected: false })));
  const selectDebitsOnly = () =>
    setRows(prev =>
      prev.map(r => ({
        ...r,
        selected: r.direction === 'debit' && r.amountMinor !== null && r.spentOn !== null && !r.warnings.includes('Duplicate within batch'),
      }))
    );

  const handleImport = async () => {
    if (!canWrite) {
      setError('Viewers cannot import expenses.');
      return;
    }
    if (spaceKind === 'shared' && !privacyConfirmed) {
      setError(`Please confirm importing these transactions into ${spaceName}.`);
      return;
    }
    if (selectedRows.length === 0) {
      setError('Select at least one valid transaction to import.');
      return;
    }

    setImporting(true);
    setError(null);
    let ok = 0;
    let skipped = rows.length - selectedRows.length;
    let failed = 0;

    const participantIds = spaceKind === 'personal' ? [currentUserId] : members.map(m => m.id);

    for (const row of selectedRows) {
      if (!row.amountMinor || !row.spentOn) {
        skipped++;
        continue;
      }
      const splitRes = calculateSplits(
        row.amountMinor,
        'equal',
        participantIds.map(userId => ({ userId }))
      );
      if (!splitRes.ok) {
        failed++;
        continue;
      }
      const idempotencyKey = `imp-${fileName ?? 'csv'}-${row.rowKey}`.slice(0, 95);
      const res = await createExpenseWithSplitsAction({
        spaceId,
        title: row.title,
        merchant: row.merchant,
        category: row.category,
        notes: row.txReference ? `Ref: ${row.txReference}` : 'Imported from CSV',
        amountMinor: row.amountMinor,
        spentOn: row.spentOn,
        paidBy: currentUserId,
        idempotencyKey,
        splitMethod: 'equal',
        allocations: splitRes.allocations,
      });
      if (res.ok) ok++;
      else failed++;
    }

    setImporting(false);
    setSummary({ ok, skipped, failed });
    if (ok > 0 && failed === 0) {
      router.refresh();
    }
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="stitch-card liquid-glass" style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
        <ShieldCheck size={18} style={{ color: 'var(--platinum)', flexShrink: 0 }} aria-hidden="true" />
        <span className="muted">Statements are parsed locally in your browser. Files are never sent to external AI services.</span>
      </div>

      {/* 3 Stitch source cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        <button
          type="button"
          className="stitch-card liquid-glass"
          style={{ textAlign: 'center', padding: 14, cursor: 'pointer' }}
          onClick={() => imgRef.current?.click()}
        >
          <Images size={20} style={{ color: 'var(--crystal-white)', marginBottom: 6 }} aria-hidden="true" />
          <p className="small" style={{ fontWeight: 600 }}>Screenshots</p>
        </button>
        <button
          type="button"
          className="stitch-card liquid-glass"
          style={{ textAlign: 'center', padding: 14, cursor: 'pointer' }}
          onClick={() => pdfRef.current?.click()}
        >
          <FileText size={20} style={{ color: 'var(--platinum)', marginBottom: 6 }} aria-hidden="true" />
          <p className="small" style={{ fontWeight: 600 }}>Bank PDF</p>
        </button>
        <button
          type="button"
          className="stitch-card liquid-glass"
          style={{ textAlign: 'center', padding: 14, cursor: 'pointer', borderColor: 'var(--platinum)' }}
          onClick={() => csvRef.current?.click()}
        >
          <FileSpreadsheet size={20} style={{ color: 'var(--champagne)', marginBottom: 6 }} aria-hidden="true" />
          <p className="small" style={{ fontWeight: 600 }}>CSV File</p>
        </button>
      </div>

      <input
        ref={imgRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={e => handleMultiScreenshots(e.target.files)}
      />
      <input
        ref={pdfRef}
        type="file"
        accept=".pdf,application/pdf"
        hidden
        onChange={e => handlePdfFile(e.target.files?.[0] ?? null)}
      />
      <input
        ref={csvRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={e => handleCsvFile(e.target.files?.[0] ?? null)}
      />

      {scanStatus && (
        <div className="stitch-card liquid-glass small" style={{ color: 'var(--platinum)' }}>
          {scanStatus}
        </div>
      )}

      <button type="button" className="btn btn-secondary btn-full" onClick={() => csvRef.current?.click()}>
        <Upload size={15} aria-hidden="true" /> {fileName ? `Loaded: ${fileName}` : 'Choose Bank Statement CSV'}
      </button>

      {error && <p className="error-box" role="alert">{error}</p>}

      {summary && (
        <div className="stitch-card liquid-glass" style={{ display: 'flex', gap: 12, fontSize: 13 }}>
          <CheckCircle2 size={18} style={{ color: 'var(--platinum)', flexShrink: 0 }} aria-hidden="true" />
          <span>
            Imported: <strong>{summary.ok}</strong> · Skipped: <strong>{summary.skipped}</strong> · Failed: <strong>{summary.failed}</strong>
          </span>
        </div>
      )}

      {rows.length > 0 && (
        <section className="stitch-card liquid-glass" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ fontSize: 15 }}>Review Transactions ({selectedRows.length}/{rows.length})</h2>
            <span className="mono small">{money(selectedTotal, currency)}</span>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="chip chip-default" onClick={selectAll}>Select All</button>
            <button type="button" className="chip chip-default" onClick={selectDebitsOnly}>Debits Only</button>
            <button type="button" className="chip chip-default" onClick={deselectAll}>Clear</button>
          </div>

          <div style={{ display: 'grid', gap: 6, maxHeight: 340, overflowY: 'auto' }}>
            {rows.map(r => (
              <label
                key={r.rowKey}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: r.selected ? 'rgba(255,255,255,0.04)' : 'transparent',
                  border: '1px solid rgba(255,255,255,0.07)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <input type="checkbox" checked={r.selected} onChange={() => toggleRow(r.rowKey)} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {r.title}
                  </div>
                  <div className="muted small">
                    {r.spentOn ?? 'No date'} · {r.direction} · {r.category}
                  </div>
                  {r.warnings.length > 0 && (
                    <div style={{ color: '#fcd34d', fontSize: 11, display: 'flex', gap: 4, alignItems: 'center' }}>
                      <AlertTriangle size={11} aria-hidden="true" /> {r.warnings.join(', ')}
                    </div>
                  )}
                </div>
                <span className="mono" style={{ whiteSpace: 'nowrap', color: r.direction === 'credit' ? '#86efac' : undefined }}>
                  {r.amountMinor !== null ? money(r.amountMinor, currency) : '—'}
                </span>
              </label>
            ))}
          </div>

          {spaceKind === 'shared' && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#fcd34d' }}>
              <input type="checkbox" checked={privacyConfirmed} onChange={e => setPrivacyConfirmed(e.target.checked)} />
              I confirm importing selected transactions into {spaceName} (visible to members).
            </label>
          )}

          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={importing || !canWrite || selectedRows.length === 0}
            onClick={handleImport}
          >
            {importing ? 'Importing…' : `Import ${selectedRows.length} Transaction(s)`}
          </button>
        </section>
      )}
    </div>
  );
}
