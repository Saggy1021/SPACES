import Link from 'next/link';
import { Plus, StickyNote } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NotesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Notes & Reminders"
          subtitle={space.name}
          right={
            <Link href={`/spaces/${space.id}/notes/new`} className="stitch-icon-btn" aria-label="New Item">
              <Plus size={17} aria-hidden="true" />
            </Link>
          }
        />
        <SpaceTabs spaceId={space.id} active="notes" />
      </header>

      <main className="stitch-main">
        <div className="filter-row">
          {['All', 'Notes', 'Reminders', 'Upcoming', 'Overdue'].map((f, i) => (
            <span key={f} className={`chip ${i === 0 ? 'chip-active' : 'chip-default'}`}>{f}</span>
          ))}
        </div>

        <PreviewBanner text="Notes, repeating reminders, and safe Copy/Move arrive in Slice 4." />

        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><StickyNote size={22} aria-hidden="true" /></div>
          <h2>No notes or reminders yet</h2>
          <p>Checklists, reminders, and events inside {space.name} will be stored here.</p>
          <Link href={`/spaces/${space.id}/notes/new`} className="btn btn-primary">New Note / Event</Link>
        </section>
      </main>
    </StitchPage>
  );
}
