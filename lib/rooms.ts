import type { SpaceView } from './spaces';

export type RoomAsset = '/rooms/room-vault.jpg' | '/rooms/room-home.jpg' | '/rooms/room-office.jpg' | '/rooms/room-trip.jpg';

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
  { label: 'Family', name: 'Family', icon: '👨‍👩‍👧', color: '#4b7a2c' },
  { label: 'Office', name: 'Office', icon: '💼', color: '#2b6cb0' },
  { label: 'Trip', name: 'Trip', icon: '✈️', color: '#c08a1a' },
  { label: 'Business', name: 'Business', icon: '📁', color: '#5b4fb3' },
  { label: 'Custom', name: '', icon: '🏡', color: '#2f6f6a' },
] as const;

/**
 * Visual swatch styling mapped to the 8 database-permitted hex values.
 * Does NOT modify supabase/migrations/001_foundation.sql.
 */
export const COLOR_META: Record<string, { label: string; glow: string; swatch: string }> = {
  '#2f6f6a': { label: 'Luminous Teal', glow: '#57F1DB', swatch: 'linear-gradient(135deg, #57F1DB 0%, #2f6f6a 100%)' },
  '#b5532f': { label: 'Warm Terracotta', glow: '#FFAC5A', swatch: 'linear-gradient(135deg, #FFAC5A 0%, #b5532f 100%)' },
  '#5b4fb3': { label: 'Deep Indigo', glow: '#9F94FF', swatch: 'linear-gradient(135deg, #9F94FF 0%, #5b4fb3 100%)' },
  '#c08a1a': { label: 'Amber Gold', glow: '#FFD1AA', swatch: 'linear-gradient(135deg, #FFD1AA 0%, #c08a1a 100%)' },
  '#2b6cb0': { label: 'Cobalt Blue', glow: '#6FB8FF', swatch: 'linear-gradient(135deg, #6FB8FF 0%, #2b6cb0 100%)' },
  '#a63d6e': { label: 'Rose Quartz', glow: '#FF94C2', swatch: 'linear-gradient(135deg, #FF94C2 0%, #a63d6e 100%)' },
  '#4b7a2c': { label: 'Volt Moss', glow: '#9DDF2E', swatch: 'linear-gradient(135deg, #9DDF2E 0%, #4b7a2c 100%)' },
  '#5a6472': { label: 'Slate Mist', glow: '#BACAC5', swatch: 'linear-gradient(135deg, #BACAC5 0%, #5a6472 100%)' },
};

export function getAccentGlow(color: string) {
  return COLOR_META[color]?.glow || '#57F1DB';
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
