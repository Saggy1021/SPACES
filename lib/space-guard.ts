import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { loadSessionAndSpaces } from './data';
import { createClient } from './supabase/server';
import { getConfig } from './supabase/config';
import { hashUnlockToken } from './lock';
import { isUUID, type SpaceView } from './spaces';

const UNLOCK_COOKIE = 'spaces_personal_unlock';

export type GuardResult =
  | { ok: false; kind: 'error'; message: string }
  | { ok: false; kind: 'missing'; userName: string; personalId: string }
  | { ok: true; userId: string; userName: string; userEmail: string; personalId: string; space: SpaceView; spaces: SpaceView[] };

export async function requireSpace(spaceId: string): Promise<GuardResult> {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return { ok: false, kind: 'error', message: session.message };

  const space = isUUID(spaceId) ? session.spaces.find(s => s.id === spaceId) : undefined;
  if (!space) {
    return {
      ok: false,
      kind: 'missing',
      userName: session.user.name,
      personalId: session.personal.id,
    };
  }

  // Enforce server-verified Personal Space lock on all direct Personal Space routes
  if (space.kind === 'personal') {
    const supabase = await createClient();
    const { data: lockRows } = await supabase.rpc('get_own_lock_status');
    const lockEnabled = Boolean(lockRows?.[0]?.enabled);
    if (lockEnabled) {
      const cookieStore = await cookies();
      const rawToken = cookieStore.get(UNLOCK_COOKIE)?.value;
      if (!rawToken) redirect('/personal/unlock');
      const cfg = getConfig();
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!cfg || !serviceKey) redirect('/personal/unlock'); // fail closed
      const admin = createServiceClient(cfg.url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: valid, error: verifyErr } = await admin.rpc('srv_verify_unlock_session', {
        p_user_id: session.user.id,
        p_token_hash: hashUnlockToken(rawToken),
      });
      if (verifyErr || !valid) redirect('/personal/unlock'); // fail closed
    }
  }

  return {
    ok: true,
    userId: session.user.id,
    userName: session.user.name,
    userEmail: session.user.email,
    personalId: session.personal.id,
    space,
    spaces: session.spaces,
  };
}
