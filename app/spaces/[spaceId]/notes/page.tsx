import Link from 'next/link';
import { CheckCircle2, Plus, RotateCcw, StickyNote, Trash2 } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceNotes } from '@/lib/notes-data';
import { classifyReminderStatus, todayInTimezone } from '@/lib/notes';
import { completeNoteAction, deleteNoteAction, reopenNoteAction } from '@/app/note-actions';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NotesPage({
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
  const { space, userId } = g;
  const { notes, migrationMissing } = await loadSpaceNotes(space.id);
  const todayISO = todayInTimezone(space.timezone || 'Asia/Kolkata');
  const filter = typeof q.filter === 'string' ? q.filter : 'all';

  const isManager = space.role === 'owner' || space.role === 'admin';
  const canWrite = isManager || space.role === 'member';

  const filtered = notes.filter(n => {
    const st = classifyReminderStatus(n, todayISO);
    if (filter === 'all') return true;
    if (filter === 'note' || filter === 'reminder' || filter === 'event') return n.kind === filter;
    return st === filter;
  });

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Notes & Reminders"
          subtitle={space.name}
          right={
            canWrite ? (
              <Link href={`/spaces/${space.id}/notes/new`} className="stitch-icon-btn" aria-label="New Item">
                <Plus size={17} aria-hidden="true" />
              </Link>
            ) : null
          }
        />
        <SpaceTabs spaceId={space.id} active="notes" />
      </header>

      <main className="stitch-main">
        <div className="filter-row">
          {[
            { key: 'all', label: 'All' },
            { key: 'note', label: 'Notes' },
            { key: 'reminder', label: 'Reminders' },
            { key: 'event', label: 'Events' },
            { key: 'overdue', label: 'Overdue' },
            { key: 'today', label: 'Today' },
            { key: 'upcoming', label: 'Upcoming' },
            { key: 'completed', label: 'Completed' },
          ].map(f => (
            <Link
              key={f.key}
              href={`/spaces/${space.id}/notes${f.key === 'all' ? '' : `?filter=${f.key}`}`}
              className={`chip ${filter === f.key ? 'chip-active' : 'chip-default'}`}
            >
              {f.label}
            </Link>
          ))}
        </div>

        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/005_notes_calendar.sql in Supabase SQL Editor to enable Notes & Reminders." />
        )}

        {filtered.length > 0 ? (
          <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
            <div className="stitch-row-list">
              {filtered.map(n => {
                const status = classifyReminderStatus(n, todayISO);
                const canEdit = canWrite && (isManager || n.created_by === userId);
                return (
                  <div key={n.id} className="stitch-row">
                    <div className="stitch-row-left">
                      <div className="stitch-row-icon" aria-hidden="true"><StickyNote size={15} /></div>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontWeight: 600, fontSize: 13.5, textDecoration: status === 'completed' ? 'line-through' : 'none', opacity: status === 'completed' ? 0.65 : 1 }}>
                          {n.title}
                        </p>
                        <p className="muted small">
                          {n.kind}
                          {n.due_date ? ` · ${n.due_date}` : ''}
                          {n.repeat_rule !== 'none' ? ` · ${n.repeat_rule}` : ''}
                          {status === 'overdue' ? ' · Overdue' : status === 'today' ? ' · Due today' : ''}
                        </p>
                      </div>
                    </div>
                    {canEdit && (
                      <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                        {status === 'completed' ? (
                          <form action={reopenNoteAction}>
                            <input type="hidden" name="id" value={n.id} />
                            <input type="hidden" name="space_id" value={space.id} />
                            <button type="submit" className="stitch-icon-btn sm" aria-label="Reopen">
                              <RotateCcw size={13} aria-hidden="true" />
                            </button>
                          </form>
                        ) : (
                          <form action={completeNoteAction}>
                            <input type="hidden" name="id" value={n.id} />
                            <input type="hidden" name="space_id" value={space.id} />
                            <input type="hidden" name="due_date" value={n.due_date || ''} />
                            <input type="hidden" name="repeat_rule" value={n.repeat_rule} />
                            <button type="submit" className="stitch-icon-btn sm" aria-label={n.repeat_rule !== 'none' ? 'Complete and advance' : 'Mark complete'}>
                              <CheckCircle2 size={14} aria-hidden="true" />
                            </button>
                          </form>
                        )}
                        <form action={deleteNoteAction}>
                          <input type="hidden" name="id" value={n.id} />
                          <input type="hidden" name="space_id" value={space.id} />
                          <button type="submit" className="stitch-icon-btn sm" aria-label="Delete">
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><StickyNote size={22} aria-hidden="true" /></div>
            <h2>No items in this view</h2>
            <p>Checklists, reminders, and events for {space.name} appear here.</p>
            {canWrite && (
              <Link href={`/spaces/${space.id}/notes/new`} className="btn btn-primary">New Note / Event</Link>
            )}
          </section>
        )}
      </main>
    </StitchPage>
  );
}
