'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';

export type PrefState = { error: string; ok?: boolean };
const bool = (form: FormData, key: string) => form.get(key) === 'on';
const str = (form: FormData, key: string, fallback = '') => String(form.get(key) ?? fallback).trim();

export async function saveNotificationPreferencesAction(
  _prev: PrefState,
  form: FormData
): Promise<PrefState> {
  try {
    const client = await createClient();
    const { error } = await client.rpc('save_notification_preferences', {
      p_push_enabled: bool(form, 'push_enabled'),
      p_email_enabled: bool(form, 'email_enabled'),
      p_in_app_enabled: bool(form, 'in_app_enabled'),
      p_document_expiry_alerts: bool(form, 'document_expiry_alerts'),
      p_upcoming_event_alerts: bool(form, 'upcoming_event_alerts'),
      p_summary_frequency: str(form, 'summary_frequency', 'none'),
      p_quiet_hours_start: str(form, 'quiet_hours_start', '22:00'),
      p_quiet_hours_end: str(form, 'quiet_hours_end', '07:00'),
      p_default_offset: str(form, 'default_offset', 'on_day'),
      p_hide_sensitive_content: bool(form, 'hide_sensitive_content'),
    });
    if (error) {
      return {
        error: error.code === '42883' ? 'Run supabase/migrations/006_notifications.sql in Supabase SQL Editor first.' : error.message,
      };
    }
    revalidatePath('/settings');
    return { error: '', ok: true };
  } catch {
    return { error: 'Could not save preferences.' };
  }
}

export async function markNotificationReadAction(form: FormData) {
  const id = str(form, 'id');
  if (!isUUID(id)) return;
  const client = await createClient();
  await client.rpc('mark_notification_read', { p_id: id });
  revalidatePath('/notifications');
}

export async function markAllNotificationsReadAction() {
  const client = await createClient();
  await client.rpc('mark_all_notifications_read');
  revalidatePath('/notifications');
}

export async function dismissNotificationAction(form: FormData) {
  const id = str(form, 'id');
  if (!isUUID(id)) return;
  const client = await createClient();
  await client.rpc('dismiss_notification', { p_id: id });
  revalidatePath('/notifications');
}
