export type RecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'fortnightly'
  | 'monthly'
  | 'quarterly'
  | 'half_yearly'
  | 'yearly'
  | 'custom';

export const RECURRING_TYPES = [
  'Rent',
  'Subscription',
  'EMI',
  'Utility',
  'Insurance',
  'Membership',
  'Recharge',
  'Salary',
  'Other',
] as const;

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Advances a YYYY-MM-DD date while preserving anchorDay (1..31) for month-based
 * frequencies so e.g. Jan 31 -> Feb 28/29 -> Mar 31.
 */
export function advanceRecurringDate(
  isoDate: string,
  frequency: RecurrenceFrequency,
  options: { anchorDay?: number | null; intervalDays?: number | null } = {}
): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));

  if (frequency === 'daily' || frequency === 'weekly' || frequency === 'fortnightly' || frequency === 'custom') {
    const add =
      frequency === 'daily' ? 1
      : frequency === 'weekly' ? 7
      : frequency === 'fortnightly' ? 14
      : Math.max(1, options.intervalDays ?? 30);
    dt.setUTCDate(dt.getUTCDate() + add);
    return dt.toISOString().slice(0, 10);
  }

  const monthsToAdd =
    frequency === 'monthly' ? 1
    : frequency === 'quarterly' ? 3
    : frequency === 'half_yearly' ? 6
    : 12;

  const anchor = options.anchorDay ?? d;
  const totalMonths = (y * 12 + (m - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const clampedDay = Math.min(anchor, daysInMonth(targetYear, targetMonth));

  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Projects an active recurring expense's expected monthly amount in minor units.
 * Used strictly for projection displays (never included in actual spending or balances).
 */
export function projectedMonthlyMinor(
  amountMinor: number,
  frequency: RecurrenceFrequency,
  intervalDays?: number | null
): number {
  switch (frequency) {
    case 'daily': return Math.round(amountMinor * 30);
    case 'weekly': return Math.round((amountMinor * 52) / 12);
    case 'fortnightly': return Math.round((amountMinor * 26) / 12);
    case 'monthly': return amountMinor;
    case 'quarterly': return Math.round(amountMinor / 3);
    case 'half_yearly': return Math.round(amountMinor / 6);
    case 'yearly': return Math.round(amountMinor / 12);
    case 'custom': return Math.round((amountMinor * 30) / Math.max(1, intervalDays ?? 30));
  }
}
