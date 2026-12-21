import 'server-only';
import { createClient } from './supabase/server';
import { getConfig } from './supabase/config';
import type { Role, Space, SpaceView } from './spaces';

export type SessionLoadResult =
  | { status: 'unconfigured' }
  | { status: 'unauthenticated' }
  | { status: 'error'; message: string }
  | {
      status: 'authenticated';
      user: {
        id: string;
        name: string;
        email: string;
      };
      spaces: SpaceView[];
      personal: SpaceView;
    };

export async function loadSessionAndSpaces(): Promise<SessionLoadResult> {
  if (!getConfig()) return { status: 'unconfigured' };

  const client = await createClient();
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (!user || authError) return { status: 'unauthenticated' };

  const readSpaces = () =>
    client.from('spaces').select('*').order('created_at', { ascending: true });

  const [initial, memberResult] = await Promise.all([
    readSpaces(),
    client
      .from('space_members')
      .select('space_id,role')
      .eq('user_id', user.id)
      .eq('status', 'active'),
  ]);

  let spaceResult = initial;
  if (spaceResult.error || memberResult.error) {
    return {
      status: 'error',
      message: 'Check your internet connection and confirm the database migration was applied.',
    };
  }

  // Only bootstrap on first visit when the owner has no Personal Space.
  // The database unique index makes concurrent first-visit calls race-safe.
  if (!spaceResult.data?.some(s => s.kind === 'personal' && s.owner_id === user.id)) {
    const { error: initError } = await client.rpc('ensure_personal_space');
    if (initError) {
      return {
        status: 'error',
        message: "We couldn't prepare your Personal Space. Run the database migration in Supabase or try again.",
      };
    }
    spaceResult = await readSpaces();
    if (spaceResult.error) {
      return {
        status: 'error',
        message: "Couldn't reload your spaces. Try again.",
      };
    }
  }

  const roles = new Map((memberResult.data || []).map(m => [m.space_id, m.role as Role]));
  const spaces: SpaceView[] = ((spaceResult.data as Space[]) || []).flatMap(s => {
    const role = s.owner_id === user.id ? 'owner' : roles.get(s.id);
    return role ? [{ ...s, role }] : [];
  });

  const personal = spaces.find(s => s.kind === 'personal');
  if (!personal) {
    return {
      status: 'error',
      message: 'Personal Space was not returned. Please verify the database setup.',
    };
  }

  const name = String(
    user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split('@')[0] ||
      'there'
  );

  return {
    status: 'authenticated',
    user: {
      id: user.id,
      name,
      email: user.email || '',
    },
    spaces,
    personal,
  };
}
