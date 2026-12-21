import Link from 'next/link';
import { CalendarDays, Plus } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function CalendarPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(now);
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title="Calendar"
          subtitle={space.name}
          right={
            <Link href={`/spaces/${space.id}/notes/new`} className="stitch-icon-btn" aria-label="Add Event">
              <Plus size={17} aria-hidden="true" />
            </Link>
          }
        />
        <SpaceTabs spaceId={space.id} active="calendar" />
      </header>

      <main className="stitch-main">
        <section className="stitch-card liquid-glass">
          <div className="section-head" style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: 16 }}>{monthName}</h2>
            <span className="badge badge-champagne mono">Today · {today}</span>
          </div>
          <div className="cal-grid">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
              <span key={i} className="cal-dow">{d}</span>
            ))}
            {cells.map((day, i) => (
              <span
                key={i}
                className={`cal-day${day === null ? ' empty' : day === today ? ' today' : ''}`}
              >
                {day ?? ''}
              </span>
            ))}
          </div>
        </section>

        <PreviewBanner text="Events, repeating reminders, and .ics export arrive in Slice 4." />

        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><CalendarDays size={22} aria-hidden="true" /></div>
          <h2>No events scheduled</h2>
          <p>Events, due bills, and expiry dates for {space.name} will appear on this calendar.</p>
        </section>
      </main>
    </StitchPage>
  );
}
