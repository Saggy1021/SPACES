import type { ParsedStatementRow, TxDirection } from './csv-import';

/**
 * Extracts structured transaction rows from plain text extracted across PDF pages.
 * Runs locally with zero external API calls.
 */
export function parsePdfStatementText(pagesText: string[]): ParsedStatementRow[] {
  const rows: ParsedStatementRow[] = [];
  const seen = new Set<string>();

  const dateLineRe = /\b(\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/;
  const amountRe = /(?:₹|INR|Rs\.?\s*)?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{2})|\d+\.\d{2})/gi;

  let idx = 0;
  for (const page of pagesText) {
    const lines = page
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      const dm = line.match(dateLineRe);
      if (!dm) continue;

      const amounts: number[] = [];
      amountRe.lastIndex = 0;
      let am: RegExpExecArray | null;
      while ((am = amountRe.exec(line)) !== null) {
        const val = Number.parseFloat(am[1].replace(/,/g, ''));
        if (Number.isFinite(val) && val > 0) amounts.push(Math.round(val * 100));
      }
      if (amounts.length === 0) continue;

      // Normalize date to YYYY-MM-DD
      let spentOn = dm[1];
      if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(spentOn)) {
        const [d, m, y] = spentOn.split(/[-/]/);
        spentOn = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      } else {
        spentOn = spentOn.replace(/\//g, '-');
      }

      // First amount on line is typically the transaction amount (last is often running balance)
      const amountMinor = amounts[0];
      const desc = line
        .replace(dateLineRe, '')
        .replace(amountRe, '')
        .replace(/\b(DR|CR|DEBIT|CREDIT)\b/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 60) || `PDF Row ${idx + 1}`;

      let direction: TxDirection = 'debit';
      if (/\b(refund|reversal|cashback)\b/i.test(line)) direction = 'refund';
      else if (/\b(salary|deposit|credit|\bcr\b)\b/i.test(line)) direction = 'credit';
      else if (/\b(self\s*transfer|own\s*account)\b/i.test(line)) direction = 'transfer';

      const warnings: string[] = [];
      const key = `${spentOn}|${amountMinor}|${desc.toLowerCase().slice(0, 20)}`;
      if (seen.has(key)) warnings.push('Duplicate within batch');
      else seen.add(key);

      rows.push({
        rowKey: `pdf-${idx++}-${amountMinor}`,
        title: desc,
        merchant: desc.slice(0, 40),
        description: desc,
        amountMinor,
        spentOn,
        direction,
        category: 'General',
        txReference: null,
        selected: direction === 'debit' && !warnings.includes('Duplicate within batch'),
        warnings,
      });
    }
  }

  return rows;
}
