import { ShieldAlert } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { NoteForm } from '@/components/NoteForm';

export const dynamic = 'force-dynamic';

export default async function NewNoteOrEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { spaceId } = await params;
  const q = await searchParams;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';
  const defaultDate = typeof q.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : undefined;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/notes`} title="Add Note or Event" subtitle={space.name} />
      <main className="stitch-main">
        {!canWrite ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><ShieldAlert size={22} aria-hidden="true" /></div>
            <h2>Read-only access</h2>
            <p>Viewers cannot create notes, reminders, or events in {space.name}.</p>
          </section>
        ) : (
          <NoteForm spaceId={space.id} defaultDate={defaultDate} />
        )}
      </main>
    </StitchPage>
  );
}
