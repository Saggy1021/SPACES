export type TxDirection = 'debit' | 'credit' | 'refund' | 'transfer' | 'unknown';

export interface ParsedStatementRow {
  rowKey: string;
  title: string;
  merchant: string;
  description: string;
  amountMinor: number | null;
  spentOn: string | null; // YYYY-MM-DD
  direction: TxDirection;
  category: string;
  txReference: string | null;
  selected: boolean;
  warnings: string[];
}

export interface CsvColumnMapping {
  dateCol: number;
  descCol: number;
  debitCol: number;
  creditCol: number;
  amountCol: number;
  refCol: number;
}

/**
 * RFC-4180-safe CSV line parser supporting quoted fields and escaped quotes.
 */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCsvMatrix(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(splitCsvLine);
}

/**
 * Auto-detects common Indian & international bank statement column headers.
 * Never maps running balance columns as expense amounts.
 */
export function detectCsvMapping(headers: string[]): CsvColumnMapping {
  const norm = headers.map(h => h.toLowerCase().trim());
  const find = (re: RegExp, exclude?: RegExp) =>
    norm.findIndex(h => re.test(h) && (!exclude || !exclude.test(h)));

  return {
    dateCol: find(/\b(txn|transaction|value|posting)?\s*date\b/),
    descCol: find(/\b(description|narration|particulars|merchant|remarks|details)\b/),
    debitCol: find(/\b(debit|withdrawal|dr|spent|outflow)\b/, /balance/),
    creditCol: find(/\b(credit|deposit|cr|inflow)\b/, /balance/),
    amountCol: find(/\b(amount|txn\s*amount)\b/, /balance|debit|credit|withdrawal|deposit/),
    refCol: find(/\b(ref|utr|reference|chq|cheque|txn\s*id|order\s*id)\b/),
  };
}

function parseIndianMinor(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d.,-]/g, '').replace(/^[.,]+|[.,]+$/g, '').trim();
  if (!cleaned) return null;
  const normalized = cleaned.replace(/,/g, '');
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num === 0) return null;
  return Math.round(num * 100);
}

function parseDateIso(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

function guessCategory(desc: string): string {
  if (/\b(zomato|swiggy|restaurant|cafe|food|pizza|burger|starbucks)\b/i.test(desc)) return 'Food & Dining';
  if (/\b(blinkit|zepto|bigbasket|dmart|grocery|instamart)\b/i.test(desc)) return 'Groceries';
  if (/\b(amazon|flipkart|myntra|ajio|meesho)\b/i.test(desc)) return 'Shopping';
  if (/\b(uber|ola|rapido|irctc|indigo|metro|fuel|petrol|diesel)\b/i.test(desc)) return 'Travel';
  if (/\b(electricity|jio|airtel|broadband|recharge|bill)\b/i.test(desc)) return 'Rent & Utilities';
  return 'General';
}

function classifyDirection(desc: string, debitMinor: number | null, creditMinor: number | null, signedMinor: number | null): { direction: TxDirection; amountMinor: number | null } {
  if (/\b(refund|reversal|cashback|reversed)\b/i.test(desc)) {
    const amt = Math.abs(creditMinor ?? debitMinor ?? signedMinor ?? 0) || null;
    return { direction: 'refund', amountMinor: amt };
  }
  if (/\b(self\s*transfer|own\s*account|neft.*self|sweep|neft\s*in)\b/i.test(desc)) {
    const amt = Math.abs(debitMinor ?? creditMinor ?? signedMinor ?? 0) || null;
    return { direction: 'transfer', amountMinor: amt };
  }
  if (debitMinor !== null && debitMinor !== 0) {
    return { direction: 'debit', amountMinor: Math.abs(debitMinor) };
  }
  if (creditMinor !== null && creditMinor !== 0) {
    return { direction: 'credit', amountMinor: Math.abs(creditMinor) };
  }
  if (signedMinor !== null) {
    return {
      direction: signedMinor < 0 ? 'debit' : 'credit',
      amountMinor: Math.abs(signedMinor),
    };
  }
  return { direction: 'unknown', amountMinor: null };
}

export function parseBankStatementCsv(
  matrix: string[][],
  mapping: CsvColumnMapping,
  hasHeader = true
): ParsedStatementRow[] {
  const rows = hasHeader ? matrix.slice(1) : matrix;
  const seenBatchKeys = new Set<string>();

  return rows.map((cols, idx) => {
    const desc = (mapping.descCol >= 0 ? cols[mapping.descCol] : '') || '';
    const rawDate = mapping.dateCol >= 0 ? cols[mapping.dateCol] : '';
    const debitMinor = mapping.debitCol >= 0 ? parseIndianMinor(cols[mapping.debitCol]) : null;
    const creditMinor = mapping.creditCol >= 0 ? parseIndianMinor(cols[mapping.creditCol]) : null;
    const signedMinor = mapping.amountCol >= 0 ? parseIndianMinor(cols[mapping.amountCol]) : null;
    const txRef = (mapping.refCol >= 0 ? cols[mapping.refCol]?.trim() : '') || null;

    const spentOn = parseDateIso(rawDate);
    const { direction, amountMinor } = classifyDirection(desc, debitMinor, creditMinor, signedMinor);
    const warnings: string[] = [];
    if (!spentOn) warnings.push('Missing/invalid date');
    if (amountMinor === null) warnings.push('Missing amount');

    const batchKey = `${spentOn ?? ''}|${amountMinor ?? ''}|${desc.toLowerCase().slice(0, 24)}`;
    if (amountMinor !== null && seenBatchKeys.has(batchKey)) {
      warnings.push('Duplicate within batch');
    } else {
      seenBatchKeys.add(batchKey);
    }

    const title = desc.slice(0, 60) || `Transaction ${idx + 1}`;
    const isAutoSelected = direction === 'debit' && spentOn !== null && amountMinor !== null && !warnings.includes('Duplicate within batch');

    return {
      rowKey: `row-${idx}-${txRef ?? amountMinor ?? 0}`,
      title,
      merchant: title.slice(0, 40),
      description: desc,
      amountMinor,
      spentOn,
      direction,
      category: guessCategory(desc),
      txReference: txRef,
      selected: isAutoSelected,
      warnings,
    };
  });
}
