import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from '@/lib/data';
import { AppShell } from '@/components/AppShell';
import { ProblemView } from '@/components/EntryView';
import { SpaceForm } from '@/components/SpaceForm';

export const dynamic = 'force-dynamic';

export default async function NewSpacePage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <AppShell
      userName={session.user.name}
      spaces={session.spaces}
      activeRoute="new"
      personalSpaceId={session.personal.id}
      subtitle="Create a new room"
    >
      <SpaceForm />
    </AppShell>
  );
}
