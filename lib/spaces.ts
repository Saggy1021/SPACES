export const COLORS = ['#2f6f6a','#b5532f','#5b4fb3','#c08a1a','#2b6cb0','#a63d6e','#4b7a2c','#5a6472'] as const;
export const CURRENCIES = ['INR','USD','EUR','GBP','AED','SGD','AUD','CAD'] as const;
export const ICONS = ['🏠','💼','👨‍👩‍👧','✈️','📁','🛒','🎓','🚗','🎨','🏡','🐾','🎉'] as const;
export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type Space = {
  id: string; owner_id: string; kind: 'personal' | 'shared'; name: string;
  icon: string; color: string; currency: string; budget_minor: number;
  timezone: string; created_at: string; updated_at: string;
};
export type SpaceView = Space & { role: Role };
export function money(minor: number, currency: string) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(minor / 100);
}
export function parseBudget(value: string): number | null {
  if (!value.trim()) return 0;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, decimal = ''] = value.trim().split('.');
  const minor = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  return minor <= 999999999999 ? minor : null;
}
export function budgetInput(minor: number) {
  return minor ? (minor / 100).toFixed(2) : '';
}
export function isUUID(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
