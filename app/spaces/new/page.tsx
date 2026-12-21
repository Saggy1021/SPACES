import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from '@/lib/data';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';
import { SpaceForm } from '@/components/SpaceForm';

export const dynamic = 'force-dynamic';

export default async function NewSpacePage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <StitchPage>
      <StitchHeader backHref="/" backLabel="Back to All Spaces" title="Create Space" />
      <main className="stitch-main">
        <SpaceForm />
      </main>
    </StitchPage>
  );
}
