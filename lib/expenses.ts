export const EXPENSE_CATEGORIES = [
  'Groceries',
  'Food & Dining',
  'Rent & Utilities',
  'Transport',
  'Shopping',
  'Health',
  'Bills',
  'Travel',
  'Entertainment',
  'General',
] as const;

export const SETTLEMENT_TOLERANCE_MINOR = 50; // 0.50 major currency unit

export type ExpenseRow = {
  id: string;
  space_id: string;
  kind: 'expense' | 'settlement';
  title: string;
  merchant: string;
  category: string;
  notes: string;
  amount_minor: number;
  currency: string;
  spent_on: string;
  paid_by: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  split_method?: 'equal' | 'percentage' | 'exact' | 'shares';
  split_inputs?: Array<{ user_id: string; share_minor?: number; input_value?: number }>;
};

export type SplitRow = {
  expense_id: string;
  space_id: string;
  user_id: string;
  share_minor: number;
};

export type SpaceMemberOption = {
  user_id: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  status: 'active' | 'removed';
  label: string;
};

export type ExpenseView = ExpenseRow & {
  splits: SplitRow[];
};

export type SuggestedSettlement = {
  from: string;
  to: string;
  amount_minor: number;
};

export function parseAmountMinor(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, decimal = ''] = trimmed.split('.');
  const minor = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > 999999999999) return null;
  return minor;
}

export function amountInput(minor: number) {
  return minor > 0 ? (minor / 100).toFixed(2) : '';
}

export function isValidDateISO(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayKolkataISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Deterministic equal split matching 002_expenses.sql:
 * unique sorted participant IDs; remainder distributed +1 minor unit to the
 * first (amount % count) participants so sum(shares) === amountMinor exactly.
 */
export function splitEquallyMinor(
  amountMinor: number,
  participantIds: string[]
): { user_id: string; share_minor: number }[] {
  const clean = [...new Set(participantIds.filter(Boolean))].sort();
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || clean.length === 0) return [];
  const base = Math.floor(amountMinor / clean.length);
  const rem = amountMinor % clean.length;
  return clean.map((user_id, idx) => ({
    user_id,
    share_minor: base + (idx < rem ? 1 : 0),
  }));
}

/**
 * Balance rule:
 * net[payer] += amount_minor
 * for each split participant: net[participant] -= share_minor
 */
export function computeBalances(
  expenses: Pick<ExpenseRow, 'id' | 'amount_minor' | 'paid_by'>[],
  splits: Pick<SplitRow, 'expense_id' | 'user_id' | 'share_minor'>[]
): Map<string, number> {
  const net = new Map<string, number>();
  for (const e of expenses) {
    net.set(e.paid_by, (net.get(e.paid_by) || 0) + Number(e.amount_minor));
  }
  for (const s of splits) {
    net.set(s.user_id, (net.get(s.user_id) || 0) - Number(s.share_minor));
  }
  return net;
}

/**
 * Largest-first greedy creditor/debtor matching with 0.5 major-unit tolerance (50 minor).
 */
export function suggestSettlements(
  netByUser: Map<string, number>,
  toleranceMinor = SETTLEMENT_TOLERANCE_MINOR
): SuggestedSettlement[] {
  const creditors: { user: string; amt: number }[] = [];
  const debtors: { user: string; amt: number }[] = [];

  for (const [user, balance] of netByUser.entries()) {
    if (balance > toleranceMinor) creditors.push({ user, amt: balance });
    else if (balance < -toleranceMinor) debtors.push({ user, amt: -balance });
  }

  creditors.sort((a, b) => b.amt - a.amt || a.user.localeCompare(b.user));
  debtors.sort((a, b) => b.amt - a.amt || a.user.localeCompare(b.user));

  const out: SuggestedSettlement[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const pay = Math.min(creditors[ci].amt, debtors[di].amt);
    if (pay > toleranceMinor) {
      out.push({ from: debtors[di].user, to: creditors[ci].user, amount_minor: pay });
    }
    creditors[ci].amt -= pay;
    debtors[di].amt -= pay;
    if (creditors[ci].amt <= toleranceMinor) ci++;
    if (debtors[di].amt <= toleranceMinor) di++;
  }
  return out;
}

/**
 * Neutralize spreadsheet formula injection in CSV values.
 */
export function csvCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildExpensesCsv(
  expenses: ExpenseView[],
  memberLabel: (userId: string) => string
): string {
  const header = ['Date', 'Type', 'Title', 'Merchant', 'Category', 'Amount', 'Currency', 'Paid By', 'Participants', 'Notes'];
  const rows = expenses.map(e => [
    e.spent_on,
    e.kind,
    e.title,
    e.merchant,
    e.category,
    (Number(e.amount_minor) / 100).toFixed(2),
    e.currency,
    memberLabel(e.paid_by),
    e.splits.map(s => `${memberLabel(s.user_id)} (${(Number(s.share_minor) / 100).toFixed(2)})`).join('; '),
    e.notes,
  ]);
  return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
}
