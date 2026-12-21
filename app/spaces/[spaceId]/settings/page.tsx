import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LockKeyhole, ShieldAlert } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID } from '@/lib/spaces';
import { AppShell } from '@/components/AppShell';
import { ProblemView } from '@/components/EntryView';
import { SpaceForm } from '@/components/SpaceForm';

export const dynamic = 'force-dynamic';

export default async function SpaceSettingsPage({
  params,
}: {
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const space = isUUID(spaceId) ? session.spaces.find(s => s.id === spaceId) : undefined;

  if (!space) {
    return (
      <AppShell
        userName={session.user.name}
        spaces={session.spaces}
        activeRoute="room"
        personalSpaceId={session.personal.id}
        subtitle="Unavailable"
      >
        <div className="liquid-glass glass-card empty-state">
          <div className="empty-icon">
            <LockKeyhole size={24} aria-hidden="true" />
          </div>
          <h1>Space unavailable</h1>
          <p>This space does not exist or you no longer have access.</p>
          <Link href="/" className="btn btn-primary" style={{ marginTop: 6 }}>
            Return to your spaces
          </Link>
        </div>
      </AppShell>
    );
  }

  const canEdit = space.role === 'owner' || space.role === 'admin';

  if (!canEdit) {
    return (
      <AppShell
        userName={session.user.name}
        spaces={session.spaces}
        activeRoute="room"
        activeSpaceId={space.id}
        personalSpaceId={session.personal.id}
        subtitle="Settings"
      >
        <div className="liquid-glass glass-card empty-state">
          <div className="empty-icon">
            <ShieldAlert size={24} aria-hidden="true" />
          </div>
          <h1>Read-only access</h1>
          <p>
            Only the space owner or an admin can edit settings for <strong>{space.name}</strong>.
          </p>
          <Link href={`/spaces/${space.id}`} className="btn btn-primary" style={{ marginTop: 6 }}>
            Back to {space.name}
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      userName={session.user.name}
      spaces={session.spaces}
      activeRoute="room"
      activeSpaceId={space.id}
      personalSpaceId={session.personal.id}
      subtitle="Space settings"
    >
      <SpaceForm space={space} />
    </AppShell>
  );
}
