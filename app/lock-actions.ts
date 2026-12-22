'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getConfig } from '@/lib/supabase/config';
import { generateUnlockToken, hashLockSecret, verifyLockSecret } from '@/lib/lock';
import { getVerifiedSessionId, UNLOCK_COOKIE } from '@/lib/personal-access';

type LockResult = { ok: true } | { ok: false; error: string };
const wrongCredential = { ok: false, error: 'Incorrect PIN or password. Five attempts trigger a five-minute cooldown.' } as const;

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
}): Promise<LockResult> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user || !await getVerifiedSessionId(supabase, user.id)) return { ok: false, error: 'Sign in required' };
  const admin = getAdminClient();
  if (!admin) return { ok: false, error: 'Server credentials not configured.' };

  if (typeof input.enabled !== 'boolean' || !['pin6', 'password'].includes(input.lockMethod)
      || typeof input.secret !== 'string' || input.secret.length > 128
      || (input.currentSecret !== undefined && (typeof input.currentSecret !== 'string' || input.currentSecret.length > 128))) {
    return { ok: false, error: 'Invalid lock settings.' };
  }
  if (input.enabled && input.secret) {
    if (input.lockMethod === 'pin6' && !/^\d{6}$/.test(input.secret)) return { ok: false, error: 'Enter exactly 6 digits for your PIN.' };
    if (input.lockMethod === 'password' && input.secret.length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
  }

  const { data, error } = await admin.rpc('srv_reserve_lock_attempt', { p_user_id: user.id });
  const existing = data?.[0];
  if (error || !existing) return { ok: false, error: 'Could not verify lock settings.' };
  if (!existing.allowed) return { ok: false, error: 'Too many attempts. Wait five minutes.' };
  if (existing.enabled && (!input.currentSecret || !existing.secret_hash
      || !verifyLockSecret(input.currentSecret, String(existing.secret_hash)))) return wrongCredential;

  if (input.enabled && !input.secret && (!existing.enabled || input.lockMethod !== existing.lock_method)) {
    return { ok: false, error: 'Set a new PIN or password for this unlock method.' };
  }

  const { error: saveError } = await admin.rpc('srv_save_bound_lock_settings', {
    p_user_id: user.id,
    p_expected_version: existing.lock_version,
    p_enabled: input.enabled,
    p_lock_method: input.lockMethod,
    p_secret_hash: input.enabled && input.secret ? hashLockSecret(input.secret) : null,
    p_timeout_minutes: [0, 1, 5, 15, 30].includes(input.timeoutMinutes) ? input.timeoutMinutes : 5,
  });
  if (saveError) return { ok: false, error: 'Could not save lock settings. Please retry.' };
  (await cookies()).delete(UNLOCK_COOKIE);
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function unlockPersonalSpaceAction(secret: string): Promise<LockResult> {
  if (typeof secret !== 'string' || secret.length > 128 || !secret) return wrongCredential;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false, error: 'Sign in required' };
  const sessionId = await getVerifiedSessionId(supabase, user.id);
  if (!sessionId) return { ok: false, error: 'Sign in again to unlock Personal Space.' };
  const admin = getAdminClient();
  if (!admin) return { ok: false, error: 'Server credentials not configured.' };
  const { data, error } = await admin.rpc('srv_reserve_lock_attempt', { p_user_id: user.id });
  const row = data?.[0];
  if (error || !row) return { ok: false, error: 'Could not verify lock settings.' };
  if (!row.enabled) return { ok: true };
  if (!row.allowed) return { ok: false, error: 'Too many attempts. Wait five minutes.' };
  if (!row.secret_hash || !verifyLockSecret(secret, String(row.secret_hash))) return wrongCredential;

  const { raw, hash } = generateUnlockToken();
  const { data: ttl, error: sessErr } = await admin.rpc('srv_create_bound_unlock_session', {
    p_user_id: user.id,
    p_auth_session_id: sessionId,
    p_token_hash: hash,
    p_expected_version: row.lock_version,
  });
  if (sessErr || typeof ttl !== 'number' || ttl < 60 || ttl > 1800) {
    return { ok: false, error: 'Could not create unlock session. Please retry.' };
  }
  (await cookies()).set(UNLOCK_COOKIE, raw, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: ttl, path: '/',
  });
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function lockPersonalSpaceNowAction(): Promise<LockResult> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  const admin = getAdminClient();
  if (authError || !user || !admin) return { ok: false, error: 'Could not verify your session.' };
  const { error } = await admin.rpc('srv_clear_unlock_sessions', { p_user_id: user.id });
  (await cookies()).delete(UNLOCK_COOKIE);
  revalidatePath('/', 'layout');
  return error ? { ok: false, error: 'Local unlock cleared; server revocation failed. Try again.' } : { ok: true };
}

// Used by the open vault to notice revocation or expiry even without navigation.
export async function checkPersonalDeadlineAction(spaceId: string): Promise<{ ok: boolean; deadline: string | null }> {
  const client = await createClient();
  const { data, error } = await client.rpc('get_personal_unlock_deadline', { p_space_id: spaceId });
  return error ? { ok: false, deadline: null } : { ok: true, deadline: typeof data === 'string' ? data : null };
}
