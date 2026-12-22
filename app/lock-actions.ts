'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getConfig } from '@/lib/supabase/config';
import { generateUnlockToken, hashLockSecret, verifyLockSecret } from '@/lib/lock';

const UNLOCK_COOKIE = 'spaces_personal_unlock';

function getAdminClient() {
  const cfg = getConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !serviceKey) return null;
  return createServiceClient(cfg.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function savePersonalLockAction(input: {
  enabled: boolean;
  lockMethod: 'pin6' | 'password';
  secret: string;
  currentSecret?: string;
  timeoutMinutes: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const admin = getAdminClient();
  if (!admin) return { ok: false, error: 'Server credentials not configured.' };

  // Require current credential verification before disabling or changing an existing lock
  const { data: existingRows } = await admin.rpc('srv_get_lock_secret', { p_user_id: user.id });
  const existing = existingRows?.[0];
  if (existing?.enabled && existing?.secret_hash) {
    if (!input.currentSecret || !verifyLockSecret(input.currentSecret, String(existing.secret_hash))) {
      return { ok: false, error: 'Enter your current PIN or password to change lock settings.' };
    }
  }

  if (input.enabled) {
    if (input.secret) {
      if (input.lockMethod === 'pin6' && !/^\d{6}$/.test(input.secret)) {
        return { ok: false, error: 'Enter exactly 6 digits for your PIN.' };
      }
      if (input.lockMethod === 'password' && input.secret.length < 8) {
        return { ok: false, error: 'Password must be at least 8 characters.' };
      }
    } else if (!existing?.secret_hash) {
      return { ok: false, error: 'Set a PIN or password to enable the lock.' };
    }
  }

  const secretHash = input.secret ? hashLockSecret(input.secret) : null;
  const { error } = await admin.rpc('srv_save_lock_settings', {
    p_user_id: user.id,
    p_enabled: input.enabled,
    p_lock_method: input.lockMethod,
    p_secret_hash: secretHash,
    p_timeout_minutes: [0, 1, 5, 15, 30].includes(input.timeoutMinutes) ? input.timeoutMinutes : 5,
  });

  if (error) return { ok: false, error: 'Could not save lock settings.' };
  // Revoke previously issued unlock sessions after credential or setting change
  await admin.rpc('srv_clear_unlock_sessions', { p_user_id: user.id });
  revalidatePath('/settings/security');
  revalidatePath('/personal/unlock');
  return { ok: true };
}

export async function unlockPersonalSpaceAction(secret: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const admin = getAdminClient();
  if (!admin) return { ok: false, error: 'Server credentials not configured.' };

  const { data, error } = await admin.rpc('srv_get_lock_secret', { p_user_id: user.id });
  if (error || !data || data.length === 0) return { ok: false, error: 'Personal Space lock is not configured.' };

  const row = data[0];
  if (!row.enabled) return { ok: true };
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    return { ok: false, error: 'Too many failed attempts. Please wait a few minutes and try again.' };
  }

  if (!row.secret_hash || !verifyLockSecret(secret, String(row.secret_hash))) {
    const { data: fail } = await admin.rpc('srv_record_lock_failure', { p_user_id: user.id });
    const attempts = fail?.[0]?.failed_attempts ?? 1;
    if (attempts >= 5) {
      return { ok: false, error: 'Locked for 5 minutes after 5 failed attempts.' };
    }
    return { ok: false, error: `Incorrect credential (${attempts}/5 attempts).` };
  }

  const timeoutMins = Number(row.timeout_minutes);
  const ttlSeconds = timeoutMins === 0 ? 60 : Math.max(60, (Number.isFinite(timeoutMins) ? timeoutMins : 5) * 60);
  const { raw, hash } = generateUnlockToken();
  const { error: sessErr } = await admin.rpc('srv_create_unlock_session', {
    p_user_id: user.id,
    p_token_hash: hash,
    p_ttl_seconds: ttlSeconds,
  });
  if (sessErr) return { ok: false, error: 'Could not create unlock session.' };

  const cookieStore = await cookies();
  cookieStore.set(UNLOCK_COOKIE, raw, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: ttlSeconds,
    path: '/',
  });

  return { ok: true };
}

export async function lockPersonalSpaceNowAction(): Promise<{ ok: true }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const admin = getAdminClient();
  if (user && admin) {
    await admin.rpc('srv_clear_unlock_sessions', { p_user_id: user.id });
  }
  const cookieStore = await cookies();
  cookieStore.delete(UNLOCK_COOKIE);
  return { ok: true };
}
