import 'server-only';
import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from './data';
import { isUUID, type SpaceView } from './spaces';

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
