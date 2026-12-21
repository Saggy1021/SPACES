import Link from 'next/link';
import { redirect } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { PeopleGraph } from '@/components/PeopleGraph';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function PeoplePage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const shared = session.spaces.filter(s => s.kind === 'shared');
  const inviteHref = shared[0] ? `/spaces/${shared[0].id}/members` : '/spaces/new';

  return (
    <StitchPage
      withDock
      dockActive="people"
      roomHref={`/spaces/${session.personal.id}`}
      quickSpaceId={session.personal.id}
    >
      <StitchHeader
        align="left"
        title="People & Connections"
        subtitle={`${shared.length} shared ${shared.length === 1 ? 'room' : 'rooms'} · Authorised only`}
        right={
          <Link href={inviteHref} className="btn btn-primary" style={{ minHeight: 36, padding: '6px 14px', fontSize: 12.5 }}>
            <UserPlus size={14} aria-hidden="true" />
            <span>Invite</span>
          </Link>
        }
      />

      <main className="stitch-main">
        <PeopleGraph userName={session.user.name} spaces={session.spaces} />

        <section className="stitch-card liquid-glass">
          <h3 style={{ fontSize: 16, marginBottom: 8 }}>Interconnected Members</h3>
          <p className="muted small">
            No external members connected yet. Your Personal Space is never shared or shown here. Once invitations are enabled in Slice 6, authorised members across shared rooms will appear.
          </p>
        </section>
      </main>
    </StitchPage>
  );
}
