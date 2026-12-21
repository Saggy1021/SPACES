import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getDriveConfig } from '@/lib/drive';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID } from '@/lib/spaces';
import { StitchPage } from '@/components/StitchShell';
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

  // Mandatory Google Drive onboarding when Drive OAuth is configured
  if (getDriveConfig()) {
    try {
      const client = await createClient();
      const { data } = await client.rpc('get_own_drive_status');
      const connected = Boolean((data as { connected: boolean }[])?.[0]?.connected);
      if (!connected) redirect('/onboarding/drive');
    } catch {
      // Migration 003/004 not applied yet
    }
  }

  return (
    <StitchPage
      withDock
      dockActive="spaces"
      roomHref={`/spaces/${session.personal.id}`}
      quickSpaceId={session.personal.id}
    >
      <SpacesDashboard spaces={session.spaces} userName={session.user.name} />
    </StitchPage>
  );
}
