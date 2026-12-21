import type { SpaceView } from './spaces';

export type RoomAsset =
  | '/rooms/room-vault.jpg'
  | '/rooms/room-home.jpg'
  | '/rooms/room-office.jpg'
  | '/rooms/room-trip.jpg';

export function getRoomImage(space: Pick<SpaceView, 'kind' | 'name' | 'icon'>): RoomAsset {
  if (space.kind === 'personal') return '/rooms/room-vault.jpg';
  const label = `${space.name} ${space.icon}`.toLowerCase();
  if (/office|work|business|studio|team|company|client|💼|🏢|📁/.test(label)) {
    return '/rooms/room-office.jpg';
  }
  if (/trip|travel|flight|holiday|vacation|tour|tokyo|goa|japan|paris|✈️|🚗/.test(label)) {
    return '/rooms/room-trip.jpg';
  }
  return '/rooms/room-home.jpg';
}

export const SPACE_PRESETS = [
  { label: 'Home', name: 'Home', icon: '🏠', color: '#2f6f6a' },
  { label: 'Family', name: 'Family', icon: '👨‍👩‍👧', color: '#5b4fb3' },
  { label: 'Office', name: 'Office', icon: '💼', color: '#5a6472' },
  { label: 'Trip', name: 'Trip', icon: '✈️', color: '#c08a1a' },
  { label: 'Business', name: 'Business', icon: '📁', color: '#a63d6e' },
  { label: 'Custom', name: '', icon: '🏡', color: '#2f6f6a' },
] as const;

/**
 * Liquid Mercury visual swatch styling mapped to the 8 database-permitted hex values.
 * Does NOT modify supabase/migrations/001_foundation.sql.
 */
export const COLOR_META: Record<string, { label: string; glow: string; secondary: string; swatch: string }> = {
  '#2f6f6a': {
    label: 'Liquid Mercury',
    glow: '#D7DBE2',
    secondary: '#454B55',
    swatch: 'linear-gradient(135deg, #F2F4F7 0%, #858D9B 48%, #24272C 100%)',
  },
  '#b5532f': {
    label: 'Black Chrome',
    glow: '#B9C0CA',
    secondary: '#24272C',
    swatch: 'linear-gradient(135deg, #B9C0CA 0%, #30343B 52%, #101114 100%)',
  },
  '#5b4fb3': {
    label: 'Polished Platinum',
    glow: '#E5E9EF',
    secondary: '#858D9B',
    swatch: 'linear-gradient(135deg, #F2F4F7 0%, #B9C0CA 50%, #454B55 100%)',
  },
  '#c08a1a': {
    label: 'Pale Champagne',
    glow: '#C7BDA9',
    secondary: '#454B55',
    swatch: 'linear-gradient(135deg, #F2F4F7 0%, #C7BDA9 48%, #30343B 100%)',
  },
  '#2b6cb0': {
    label: 'Brushed Titanium',
    glow: '#858D9B',
    secondary: '#30343B',
    swatch: 'linear-gradient(135deg, #B9C0CA 0%, #454B55 55%, #101114 100%)',
  },
  '#a63d6e': {
    label: 'Mirror Chrome',
    glow: '#E5E9EF',
    secondary: '#30343B',
    swatch: 'linear-gradient(135deg, #E5E9EF 0%, #858D9B 42%, #101114 100%)',
  },
  '#4b7a2c': {
    label: 'Smoked Obsidian',
    glow: '#858D9B',
    secondary: '#24272C',
    swatch: 'linear-gradient(135deg, #858D9B 0%, #24272C 56%, #050506 100%)',
  },
  '#5a6472': {
    label: 'Frosted Silver',
    glow: '#D7DBE2',
    secondary: '#454B55',
    swatch: 'linear-gradient(135deg, #F2F4F7 0%, #D7DBE2 44%, #30343B 100%)',
  },
};

export function getAccentGlow(color: string) {
  return COLOR_META[color]?.glow || '#D7DBE2';
}

export function getAccentSecondary(color: string) {
  return COLOR_META[color]?.secondary || '#454B55';
}

export function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatKolkataDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function roleLabel(role: SpaceView['role'], kind: SpaceView['kind']) {
  if (kind === 'personal') return 'Owner only';
  switch (role) {
    case 'owner': return 'Owner';
    case 'admin': return 'Admin';
    case 'member': return 'Member';
    case 'viewer': return 'Viewer';
  }
}
