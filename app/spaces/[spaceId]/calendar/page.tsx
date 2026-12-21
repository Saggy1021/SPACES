import Link from 'next/link';
import { CalendarDays, Download, Plus } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { loadSpaceNotes } from '@/lib/notes-data';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { loadSpaceFilesData } from '@/lib/files-data';
import { money } from '@/lib/spaces';
import { todayInTimezone } from '@/lib/notes';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function CalendarPage({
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

  const todayISO = todayInTimezone(space.timezone || 'Asia/Kolkata');
  const selectedMonth = typeof q.month === 'string' && /^\d{4}-\d{2}$/.test(q.month) ? q.month : todayISO.slice(0, 7);
  const [y, m] = selectedMonth.split('-').map(Number);
  const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  const [{ notes, migrationMissing }, { expenses }, { files }] = await Promise.all([
    loadSpaceNotes(space.id),
    loadSpaceExpensesData(space.id),
    loadSpaceFilesData(space.id),
  ]);

  const monthNotes = notes.filter(n => n.due_date && n.due_date.startsWith(selectedMonth));
  const monthExpenses = expenses.filter(e => e.kind === 'expense' && e.spent_on.startsWith(selectedMonth));
  const monthExpiries = files.filter(f => f.expiry_date && f.expiry_date.startsWith(selectedMonth));

  const dailySpend = new Map<string, number>();
  for (const e of monthExpenses) {
    dailySpend.set(e.spent_on, (dailySpend.get(e.spent_on) || 0) + e.amount_minor);
  }

  const cells = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const prevDate = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const nextDate = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Calendar"
          subtitle={space.name}
          right={
            <div style={{ display: 'flex', gap: 6 }}>
              <a href={`/spaces/${space.id}/calendar/export`} className="stitch-icon-btn" aria-label="Export .ics">
                <Download size={15} aria-hidden="true" />
              </a>
              <Link href={`/spaces/${space.id}/notes/new`} className="stitch-icon-btn" aria-label="Add Event">
                <Plus size={16} aria-hidden="true" />
              </Link>
            </div>
          }
        />
        <SpaceTabs spaceId={space.id} active="calendar" />
      </header>

      <main className="stitch-main">
        <section className="stitch-card liquid-glass">
          <div className="section-head" style={{ marginBottom: 12 }}>
            <Link href={`/spaces/${space.id}/calendar?month=${prevDate}`} className="chip chip-default" style={{ minHeight: 30, padding: '2px 10px' }}>Prev</Link>
            <h2 style={{ fontSize: 15.5 }}>{monthName}</h2>
            <Link href={`/spaces/${space.id}/calendar?month=${nextDate}`} className="chip chip-default" style={{ minHeight: 30, padding: '2px 10px' }}>Next</Link>
          </div>
          <div className="cal-grid">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
              <span key={i} className="cal-dow">{d}</span>
            ))}
            {cells.map((day, i) => {
              if (day === null) return <span key={i} className="cal-day empty" />;
              const iso = `${selectedMonth}-${String(day).padStart(2, '0')}`;
              const hasEvent = monthNotes.some(n => n.due_date === iso) || monthExpiries.some(f => f.expiry_date === iso) || dailySpend.has(iso);
              return (
                <span
                  key={i}
                  className={`cal-day${iso === todayISO ? ' today' : ''}`}
                  style={hasEvent && iso !== todayISO ? { borderColor: 'var(--border-chrome-strong)' } : undefined}
                >
                  {day}
                </span>
              );
            })}
          </div>
        </section>

        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/005_notes_calendar.sql to see notes, reminders, and events on this calendar." />
        )}

        <section className="stitch-card liquid-glass">
          <h3 style={{ fontSize: 15.5, marginBottom: 8 }}>Month Agenda</h3>
          {monthNotes.length === 0 && dailySpend.size === 0 && monthExpiries.length === 0 ? (
            <div className="empty-state" style={{ padding: '16px 0' }}>
              <div className="empty-icon"><CalendarDays size={20} aria-hidden="true" /></div>
              <p>No scheduled items, expenses, or expiries in {monthName}.</p>
            </div>
          ) : (
            <div className="stitch-row-list">
              {monthNotes.map(n => (
                <div key={n.id} className="stitch-row">
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{n.title}</p>
                    <p className="muted small">{n.due_date} · {n.kind}</p>
                  </div>
                  <span className="badge badge-muted">{n.completed_at ? 'Done' : n.repeat_rule !== 'none' ? n.repeat_rule : 'Open'}</span>
                </div>
              ))}
              {monthExpiries.map(f => (
                <div key={f.id} className="stitch-row">
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{f.name} expires</p>
                    <p className="muted small">{f.expiry_date} · Document expiry</p>
                  </div>
                  <span className="badge badge-champagne">Expiry</span>
                </div>
              ))}
              {[...dailySpend.entries()].sort().map(([day, amt]) => (
                <div key={day} className="stitch-row">
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>Daily spending</p>
                    <p className="muted small">{day} · Excl. settlements</p>
                  </div>
                  <span className="mono" style={{ fontSize: 13.5 }}>{money(amt, space.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="muted small" style={{ textAlign: 'center' }}>
          Exporting an <code>.ics</code> file adds a snapshot to Google or Apple Calendar — it does not create live sync.
        </p>
      </main>
    </StitchPage>
  );
}
