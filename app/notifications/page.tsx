import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Bell, BellOff } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { loadAllVisibleReminders } from '@/lib/notes-data';
import { classifyReminderStatus, todayInTimezone } from '@/lib/notes';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const reminders = await loadAllVisibleReminders();
  const todayISO = todayInTimezone('Asia/Kolkata');
  const spaceMap = new Map(session.spaces.map(s => [s.id, s.name]));

  return (
    <StitchPage>
      <StitchHeader backHref="/" title="Notifications" />
      <main className="stitch-main">
        <PreviewBanner text="In-app reminder statuses are live below. Background push and email delivery arrive in Slice 5." />
        {reminders.length > 0 ? (
          <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
            <div className="stitch-row-list">
              {reminders.map(r => {
                const status = classifyReminderStatus(r, todayISO);
                return (
                  <Link key={r.id} href={`/spaces/${r.space_id}/notes`} className="stitch-row">
                    <div className="stitch-row-left">
                      <div className="stitch-row-icon"><Bell size={15} aria-hidden="true" /></div>
                      <div>
                        <p style={{ fontWeight: 600, fontSize: 13.5 }}>{r.title}</p>
                        <p className="muted small">{spaceMap.get(r.space_id) || 'Space'} · {r.due_date}</p>
                      </div>
                    </div>
                    <span className={`badge ${status === 'overdue' ? 'badge-champagne' : 'badge-muted'}`}>
                      {status === 'overdue' ? 'Overdue' : status === 'today' ? 'Today' : 'Upcoming'}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><BellOff size={22} aria-hidden="true" /></div>
            <h2>No due reminders</h2>
            <p>Scheduled reminders from your authorised spaces will appear here.</p>
          </section>
        )}
      </main>
    </StitchPage>
  );
}
