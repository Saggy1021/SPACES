import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID } from '@/lib/spaces';
import { formatKolkataDate } from '@/lib/rooms';
import { AppShell } from '@/components/AppShell';
import { EntryView, ProblemView } from '@/components/EntryView';
import { SpacesDashboard } from '@/components/SpacesDashboard';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;
function qVal(q: Query, key: string) {
  return typeof q[key] === 'string' ? q[key] : '';
}

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();

  if (session.status === 'unconfigured') return <EntryView setup />;
  if (session.status === 'unauthenticated') return <EntryView error={qVal(q, 'error') === 'sign-in'} />;
  if (session.status === 'error') return <ProblemView message={session.message} />;

  // Backwards-compatible redirects for Slice 1 query-param URLs
  if (qVal(q, 'account') === '1') {
    const err = qVal(q, 'error');
    redirect(err ? `/account?error=${encodeURIComponent(err)}` : '/account');
  }
  if (qVal(q, 'new') === '1') redirect('/spaces/new');
  const legacySpace = qVal(q, 'space');
  if (legacySpace && isUUID(legacySpace)) {
    redirect(qVal(q, 'edit') === '1' ? `/spaces/${legacySpace}/settings` : `/spaces/${legacySpace}`);
  }

  return (
    <AppShell
      userName={session.user.name}
      spaces={session.spaces}
      activeRoute="spaces"
      personalSpaceId={session.personal.id}
      subtitle={`${session.spaces.length} ${session.spaces.length === 1 ? 'room' : 'rooms'}`}
    >
      <SpacesDashboard
        spaces={session.spaces}
        userName={session.user.name}
        todayLabel={formatKolkataDate()}
      />
    </AppShell>
  );
}
