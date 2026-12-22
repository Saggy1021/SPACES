import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { canAccessSpace } from '@/lib/personal-access';
import { LockKeyhole, ShieldAlert } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID } from '@/lib/spaces';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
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
      <StitchPage>
        <StitchHeader backHref="/" title="Space Settings" />
        <main className="stitch-main">
          <div className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><LockKeyhole size={22} aria-hidden="true" /></div>
            <h1>Space unavailable</h1>
            <p>This space does not exist or you no longer have access.</p>
            <Link href="/" className="btn btn-primary">Return to All Spaces</Link>
          </div>
        </main>
      </StitchPage>
    );
  }

  if (space.kind === 'personal' && !await canAccessSpace(await createClient(), space.id)) redirect('/personal/unlock');
  const canEdit = space.role === 'owner' || space.role === 'admin';
  if (!canEdit) {
    return (
      <StitchPage>
        <StitchHeader backHref={`/spaces/${space.id}`} title="Space Settings" subtitle={space.name} />
        <main className="stitch-main">
          <div className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><ShieldAlert size={22} aria-hidden="true" /></div>
            <h1>Read-only access</h1>
            <p>Only the owner or an admin can change settings for {space.name}.</p>
            <Link href={`/spaces/${space.id}`} className="btn btn-primary">Back to {space.name}</Link>
          </div>
        </main>
      </StitchPage>
    );
  }

  return (
    <StitchPage>
      <StitchHeader
        backHref={`/spaces/${space.id}`}
        title="Space Settings"
        subtitle={`${space.name} · ${space.kind === 'personal' ? 'Private Vault' : 'Shared'}`}
      />
      <main className="stitch-main">
        <SpaceForm space={space} />
      </main>
    </StitchPage>
  );
}
