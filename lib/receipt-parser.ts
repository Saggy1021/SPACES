export type PaymentStatus = 'succeeded' | 'pending' | 'failed' | 'refunded' | 'unknown';

export interface ParsedReceipt {
  title: string | null;
  merchant: string | null;
  amountMinor: number | null;
  amountDisplay: string | null;
  currency: string | null;
  spentOn: string | null; // YYYY-MM-DD
  spentTime: string | null; // HH:MM
  category: string;
  paymentMethod: string | null;
  txReference: string | null;
  status: PaymentStatus;
  notes: string;
  warnings: string[];
  ambiguousFields: string[];
}

/**
 * Extensible extraction provider interface.
 * Default implementation runs locally in the browser with zero external API calls.
 */
export interface ReceiptExtractionProvider {
  id: string;
  label: string;
  extractText(source: Blob, onProgress?: (pct: number) => void): Promise<string>;
}

const EXCLUDE_AMOUNT_LINE =
  /\b(sub\s*-?\s*total|tax|gst|cgst|sgst|igst|vat|discount|coupon|promo|cashback|reward|balance|available|opening|closing|round\s*off|tip|delivery\s*fee|packing|platform\s*fee)\b/i;

const TOTAL_PRIORITY_LINE =
  /\b(grand\s*total|total\s*paid|amount\s*paid|paid\s*to|you\s*paid|net\s*payable|final\s*amount|bill\s*total|total\s*amount|total\s*:|amount\s*:|debited)\b/i;

const CURRENCY_PATTERNS: Array<{ code: string; re: RegExp }> = [
  { code: 'INR', re: /(?:₹|\bINR\b|\bRs\.?\s*)/i },
  { code: 'USD', re: /(?:\$|\bUSD\b)/i },
  { code: 'EUR', re: /(?:€|\bEUR\b)/i },
  { code: 'GBP', re: /(?:£|\bGBP\b)/i },
  { code: 'AED', re: /\bAED\b/i },
  { code: 'SGD', re: /\bSGD\b/i },
  { code: 'AUD', re: /\bAUD\b/i },
  { code: 'CAD', re: /\bCAD\b/i },
];

const CATEGORY_RULES: Array<{ category: string; re: RegExp }> = [
  { category: 'Food & Dining', re: /\b(zomato|swiggy|restaurant|cafe|coffee|pizza|burger|biryani|kitchen|bakery|dine|eats|domino|mcdonald|kfc|starbucks)\b/i },
  { category: 'Groceries', re: /\b(blinkit|zepto|instamart|bigbasket|dmart|grocery|supermarket|mart|fresh|vegetables|kirana)\b/i },
  { category: 'Shopping', re: /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance\s*digital|mall|store)\b/i },
  { category: 'Fuel', re: /\b(petrol|diesel|fuel|hpcl|bpcl|ioc|indian\s*oil|shell|pump)\b/i },
  { category: 'Utilities', re: /\b(electricity|bescom|tata\s*power|adani\s*power|water\s*bill|gas\s*bill|broadband|jio|airtel|vodafone|recharge|wifi)\b/i },
  { category: 'Travel', re: /\b(uber|ola|rapido|irctc|indigo|air\s*india|makemytrip|goibibo|flight|train|metro|hotel|booking|toll|fastag)\b/i },
  { category: 'Health', re: /\b(pharmacy|apollo|1mg|medplus|hospital|clinic|doctor|diagnostic|health)\b/i },
];

/**
 * Parses Indian (e.g. 1,25,000.50) and standard international amounts into integer minor units.
 */
export function parseAmountToMinor(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '').trim();
  if (!cleaned) return null;

  // Normalize comma grouping like 1,25,000.50 or 1,250.00
  const normalized = cleaned.replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num <= 0 || num > 9_999_999_999) return null;
  return Math.round(num * 100);
}

function detectCurrency(text: string): string | null {
  for (const { code, re } of CURRENCY_PATTERNS) {
    if (re.test(text)) return code;
  }
  return null;
}

function detectStatus(text: string): PaymentStatus {
  if (/\b(payment\s*failed|transaction\s*failed|declined|unsuccessful|\bfailed\b)\b/i.test(text)) return 'failed';
  if (/\b(refunded|refund\s*processed|reversed|cashback\s*credited)\b/i.test(text)) return 'refunded';
  if (/\b(pending|processing|awaiting|in\s*progress|initiated)\b/i.test(text)) return 'pending';
  if (/\b(paid|successful|success|completed|sent\s*to|debited|thank\s*you\s*for\s*your\s*order)\b/i.test(text)) return 'succeeded';
  return 'unknown';
}

function detectPaymentMethod(text: string): string | null {
  if (/\b(google\s*pay|gpay)\b/i.test(text)) return 'Google Pay (UPI)';
  if (/\bphonepe\b/i.test(text)) return 'PhonePe (UPI)';
  if (/\bpaytm\b/i.test(text)) return 'Paytm';
  if (/\bbhim\b/i.test(text)) return 'BHIM (UPI)';
  if (/\bupi\b/i.test(text)) return 'UPI';
  if (/\b(credit\s*card|visa|mastercard|rupay|amex)\b/i.test(text)) return 'Credit Card';
  if (/\bdebit\s*card\b/i.test(text)) return 'Debit Card';
  if (/\b(neft|rtgs|imps|net\s*banking)\b/i.test(text)) return 'Bank Transfer';
  if (/\bcash\b/i.test(text)) return 'Cash';
  return null;
}

function detectCategory(text: string): string {
  for (const rule of CATEGORY_RULES) {
    if (rule.re.test(text)) return rule.category;
  }
  return 'General';
}

function extractTxReference(text: string): string | null {
  const m = text.match(/\b(?:UTR|UPI\s*(?:Ref|Transaction)?\s*(?:ID|No\.?)?|Transaction\s*ID|Txn\s*ID|Ref(?:erence)?\s*(?:No\.?|ID)?|Order\s*ID)[:\s#-]*([A-Z0-9]{6,32})\b/i);
  return m ? m[1] : null;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06',
  jul: '07', july: '07', aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

function extractDate(text: string): string | null {
  // YYYY-MM-DD
  let m = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

  // DD/MM/YYYY or DD-MM-YYYY
  m = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;

  // DD Mon YYYY (e.g., 21 Dec 2026)
  m = text.match(/\b(0?[1-9]|[12]\d|3[01])\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*,?\s*(20\d{2})\b/i);
  if (m) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon) return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
  }

  return null;
}

function extractTime(text: string): string | null {
  const m = text.match(/\b(0?[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)\b/i);
  if (m) {
    let h = Number(m[1]);
    const isPm = m[3].toUpperCase() === 'PM';
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m[2]}`;
  }
  const m24 = text.match(/\b([01]\d|2[0-3]):([0-5]\d)\b/);
  return m24 ? `${m24[1]}:${m24[2]}` : null;
}

function extractAmount(lines: string[]): { minor: number | null; display: string | null; ambiguous: boolean } {
  const amountRegex = /(?:₹|\bINR\b|\bRs\.?\s*|\$|€|£|\bAED\b|\bSGD\b)?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

  const extractLineAmounts = (line: string): Array<{ raw: string; minor: number }> => {
    const found: Array<{ raw: string; minor: number }> = [];
    let match: RegExpExecArray | null;
    amountRegex.lastIndex = 0;
    while ((match = amountRegex.exec(line)) !== null) {
      const full = match[0];
      const numPart = match[1];
      // Skip bare 4-digit years like 2025/2026 or long IDs
      if (/^20\d{2}$/.test(numPart) && !/[₹$€£]|INR|Rs/i.test(full)) continue;
      if (numPart.replace(/,/g, '').length > 10) continue;
      const minor = parseAmountToMinor(numPart);
      if (minor !== null && minor >= 100) {
        found.push({ raw: numPart, minor });
      }
    }
    return found;
  };

  // Pass 1: Total / Paid lines that are NOT excluded (subtotal/tax/discount/balance/cashback)
  const priorityCandidates: Array<{ raw: string; minor: number }> = [];
  for (const line of lines) {
    if (EXCLUDE_AMOUNT_LINE.test(line)) continue;
    if (TOTAL_PRIORITY_LINE.test(line)) {
      const nums = extractLineAmounts(line);
      if (nums.length > 0) priorityCandidates.push(nums[nums.length - 1]);
    }
  }
  if (priorityCandidates.length > 0) {
    const best = priorityCandidates[priorityCandidates.length - 1];
    return { minor: best.minor, display: (best.minor / 100).toFixed(2), ambiguous: priorityCandidates.length > 1 && new Set(priorityCandidates.map(c => c.minor)).size > 1 };
  }

  // Pass 2: Standalone currency-prefixed lines (excluding balance/tax/discount/cashback)
  const currencyCandidates: Array<{ raw: string; minor: number }> = [];
  for (const line of lines) {
    if (EXCLUDE_AMOUNT_LINE.test(line)) continue;
    if (/[₹$€£]|\bINR\b|\bRs\.?/i.test(line)) {
      const nums = extractLineAmounts(line);
      if (nums.length > 0) currencyCandidates.push(nums[nums.length - 1]);
    }
  }
  if (currencyCandidates.length > 0) {
    // Pick the largest non-excluded currency amount
    currencyCandidates.sort((a, b) => b.minor - a.minor);
    return { minor: currencyCandidates[0].minor, display: (currencyCandidates[0].minor / 100).toFixed(2), ambiguous: currencyCandidates.length > 1 };
  }

  return { minor: null, display: null, ambiguous: true };
}

function extractMerchant(lines: string[]): string | null {
  for (const line of lines) {
    const paidTo = line.match(/\b(?:paid\s*to|sent\s*to|to|merchant|store|vendor|billed\s*by)[:\s-]+([A-Za-z0-9&.,' -]{2,60})/i);
    if (paidTo) {
      const candidate = paidTo[1].trim().replace(/[|]+$/g, '');
      if (candidate.length >= 2 && !/^\d+$/.test(candidate)) return candidate.slice(0, 80);
    }
  }
  // Fallback: first clean non-generic header line
  for (const line of lines.slice(0, 4)) {
    const trimmed = line.trim();
    if (
      trimmed.length >= 3 &&
      trimmed.length <= 50 &&
      !/^\d/.test(trimmed) &&
      !/\b(tax\s*invoice|receipt|payment|successful|completed|failed|pending|transaction|upi|gst|date|time|total)\b/i.test(trimmed)
    ) {
      return trimmed;
    }
  }
  return null;
}

/**
 * Pure parser: converts raw OCR text into structured, reviewable receipt fields.
 * Never invents missing amounts, dates, currencies, or merchant names.
 */
export function parseReceiptText(rawText: string): ParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const status = detectStatus(rawText);
  const currency = detectCurrency(rawText);
  const amount = extractAmount(lines);
  const merchant = extractMerchant(lines);
  const spentOn = extractDate(rawText);
  const spentTime = extractTime(rawText);
  const paymentMethod = detectPaymentMethod(rawText);
  const txReference = extractTxReference(rawText);
  const category = detectCategory(`${merchant ?? ''} ${rawText}`);

  const warnings: string[] = [];
  const ambiguousFields: string[] = [];

  if (status === 'failed') warnings.push('Payment appears FAILED. Do not save as a confirmed expense.');
  if (status === 'pending') warnings.push('Payment appears PENDING. Confirm settlement before saving.');
  if (status === 'refunded') warnings.push('Screenshot mentions a REFUND. Verify before recording.');

  if (amount.minor === null) ambiguousFields.push('amount');
  else if (amount.ambiguous) warnings.push('Multiple amounts detected — please verify the final total.');

  if (!currency) ambiguousFields.push('currency');
  if (!spentOn) ambiguousFields.push('date');
  if (!merchant) ambiguousFields.push('merchant');

  const notesParts: string[] = [];
  if (paymentMethod) notesParts.push(`Via ${paymentMethod}`);
  if (txReference) notesParts.push(`Ref: ${txReference}`);
  if (spentTime) notesParts.push(`Time: ${spentTime}`);

  return {
    title: merchant ? merchant.slice(0, 80) : null,
    merchant,
    amountMinor: amount.minor,
    amountDisplay: amount.display,
    currency,
    spentOn,
    spentTime,
    category,
    paymentMethod,
    txReference,
    status,
    notes: notesParts.join(' · '),
    warnings,
    ambiguousFields,
  };
}
