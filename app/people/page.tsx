import Link from 'next/link';
import { redirect } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { loadSessionAndSpaces } from '@/lib/data';
import { getInitials } from '@/lib/rooms';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { PeopleGraph } from '@/components/PeopleGraph';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

type ConnectedRow = {
  user_id: string;
  display_name: string;
  space_id: string;
  space_name: string;
  member_role: string;
};

export default async function PeoplePage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const shared = session.spaces.filter(s => s.kind === 'shared');
  const inviteHref = shared[0] ? `/spaces/${shared[0].id}/members` : '/spaces/new';

  let rows: ConnectedRow[] = [];
  try {
    const client = await createClient();
    const { data } = await client.rpc('list_connected_people');
    rows = (data || []) as ConnectedRow[];
  } catch {
    rows = [];
  }

  // Group unique people and their mutually shared rooms
  const peopleMap = new Map<string, { name: string; spaces: { id: string; name: string; role: string }[] }>();
  for (const r of rows) {
    const entry = peopleMap.get(r.user_id) || { name: r.display_name, spaces: [] };
    if (!entry.spaces.some(s => s.id === r.space_id)) {
      entry.spaces.push({ id: r.space_id, name: r.space_name, role: r.member_role });
    }
    peopleMap.set(r.user_id, entry);
  }
  const connectedPeople = [...peopleMap.entries()];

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
        subtitle={`${connectedPeople.length} ${connectedPeople.length === 1 ? 'person' : 'people'} across ${shared.length} shared ${shared.length === 1 ? 'room' : 'rooms'}`}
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
          <h3 style={{ fontSize: 16, marginBottom: 10 }}>Interconnected Members</h3>
          {connectedPeople.length > 0 ? (
            <div className="stitch-row-list">
              {connectedPeople.map(([uid, info]) => (
                <Link
                  key={uid}
                  href={`/spaces/${info.spaces[0].id}/members`}
                  className="stitch-row"
                >
                  <div className="stitch-row-left">
                    <div className="avatar-circle" style={{ width: 38, height: 38, fontSize: 12 }}>
                      {getInitials(info.name)}
                    </div>
                    <div>
                      <p style={{ fontWeight: 600, fontSize: 13.5 }}>{info.name}</p>
                      <p className="muted small">
                        {info.spaces.map(s => s.name).join(', ')} · {info.spaces.length} shared {info.spaces.length === 1 ? 'room' : 'rooms'}
                      </p>
                    </div>
                  </div>
                  <span className="badge badge-muted">View</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="muted small">
              No external members connected yet. Your Personal Space is never shared or shown here.
            </p>
          )}
        </section>
      </main>
    </StitchPage>
  );
}
