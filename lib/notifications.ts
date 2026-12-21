export type NotificationPreferences = {
  push_enabled: boolean;
  email_enabled: boolean;
  in_app_enabled: boolean;
  document_expiry_alerts: boolean;
  upcoming_event_alerts: boolean;
  summary_frequency: 'none' | 'daily' | 'weekly';
  quiet_hours_start: string;
  quiet_hours_end: string;
  default_offset: 'on_day' | '1d_before' | '3d_before' | '1w_before';
  hide_sensitive_content: boolean;
  timezone: string;
};

export const DEFAULT_PREFS: NotificationPreferences = {
  push_enabled: false,
  email_enabled: false,
  in_app_enabled: true,
  document_expiry_alerts: true,
  upcoming_event_alerts: true,
  summary_frequency: 'none',
  quiet_hours_start: '22:00',
  quiet_hours_end: '07:00',
  default_offset: 'on_day',
  hide_sensitive_content: true,
  timezone: 'Asia/Kolkata',
};

/**
 * Returns true if the local HH:MM falls inside the user's quiet hours window
 * (handles overnight windows like 22:00 -> 07:00 cleanly).
 */
export function isInQuietHours(hhmm: string, start: string, end: string): boolean {
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const cur = toMin(hhmm);
  const s = toMin(start);
  const e = toMin(end);
  if (s === e) return false;
  if (s < e) return cur >= s && cur < e;
  return cur >= s || cur < e;
}

/**
 * Privacy-preserving preview text (especially for Personal Space).
 */
export function formatNotificationPreview(
  title: string,
  spaceKind: 'personal' | 'shared',
  hideSensitive: boolean
): { title: string; body: string } {
  if (hideSensitive || spaceKind === 'personal') {
    return {
      title: 'Spaces',
      body: spaceKind === 'personal' ? 'You have a private reminder due.' : 'You have a reminder due in a shared space.',
    };
  }
  return { title: 'Spaces Reminder', body: title.slice(0, 140) };
}
