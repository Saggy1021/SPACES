import 'server-only';
import { cookies } from 'next/headers';
import { createClient } from './supabase/server';
import { isUUID } from './spaces';
import { hashUnlockToken } from './lock';

export const UNLOCK_COOKIE = 'spaces_personal_unlock';
type Client = Awaited<ReturnType<typeof createClient>>;

// getClaims validates the JWT signature and expiration; never trust a decoded
// cookie, request body or client-supplied user/session identifier.
export async function getVerifiedSessionId(client: Client, userId: string): Promise<string | null> {
  const { data, error } = await client.auth.getClaims();
  const claims = data?.claims;
  const id = claims?.session_id;
  return !error && claims?.sub === userId && typeof id === 'string' && isUUID(id) ? id : null;
}

export async function canAccessSpace(client: Client, spaceId: string, write = false): Promise<boolean> {
  const { data, error } = await client.rpc('check_space_access', { p_space_id: spaceId, p_write: write });
  return !error && data === true;
}

export async function getBrokerUnlockProof(client: Client, userId: string) {
  const sessionId = await getVerifiedSessionId(client, userId);
  if (!sessionId) return null;
  const token = (await cookies()).get(UNLOCK_COOKIE)?.value;
  return {
    p_auth_session_id: sessionId,
    p_unlock_hash: token && /^[a-f0-9]{64}$/.test(token) ? hashUnlockToken(token) : null,
  };
}
