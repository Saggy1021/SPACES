import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Bell, BellOff, Check, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { loadSessionAndSpaces } from '@/lib/data';
import { loadAllVisibleReminders } from '@/lib/notes-data';
import { classifyReminderStatus, todayInTimezone } from '@/lib/notes';
import {
  dismissNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from '@/app/notification-actions';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

type StoredNotif = {
  id: string;
  space_id: string | null;
  kind: string;
  title: string;
  body: string;
  link_path: string;
  read_at: string | null;
  created_at: string;
};

export default async function NotificationsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const reminders = await loadAllVisibleReminders();
  const todayISO = todayInTimezone('Asia/Kolkata');
  const spaceMap = new Map(session.spaces.map(s => [s.id, s.name]));

  let stored: StoredNotif[] = [];
  let migrationMissing = false;
  try {
    const client = await createClient();
    const { data, error } = await client
      .from('notifications')
      .select('id, space_id, kind, title, body, link_path, read_at, created_at')
      .is('dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(40);
    if (error && (error.code === '42P01' || error.code === 'PGRST205')) migrationMissing = true;
    else stored = (data || []) as StoredNotif[];
  } catch {
    migrationMissing = true;
  }

  const unreadCount = stored.filter(n => !n.read_at).length;

  return (
    <StitchPage>
      <StitchHeader
        backHref="/"
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        right={
          unreadCount > 0 ? (
            <form action={markAllNotificationsReadAction}>
              <button type="submit" className="chip chip-default" style={{ minHeight: 32, padding: '2px 10px', fontSize: 11.5 }}>
                Mark Read
              </button>
            </form>
          ) : null
        }
      />
      <main className="stitch-main">
        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/006_notifications.sql for stored notification history. Live reminders appear below." />
        )}

        {stored.length > 0 && (
          <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
            <div className="stitch-row-list">
              {stored.map(n => (
                <div key={n.id} className="stitch-row" style={{ opacity: n.read_at ? 0.65 : 1 }}>
                  <Link href={n.link_path} className="stitch-row-left" style={{ flex: 1 }}>
                    <div className="stitch-row-icon"><Bell size={15} aria-hidden="true" /></div>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ fontWeight: n.read_at ? 500 : 700, fontSize: 13.5 }}>{n.title}</p>
                      <p className="muted small">{n.body}</p>
                    </div>
                  </Link>
                  <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                    {!n.read_at && (
                      <form action={markNotificationReadAction}>
                        <input type="hidden" name="id" value={n.id} />
                        <button type="submit" className="stitch-icon-btn sm" aria-label="Mark as read"><Check size={13} aria-hidden="true" /></button>
                      </form>
                    )}
                    <form action={dismissNotificationAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <button type="submit" className="stitch-icon-btn sm" aria-label="Dismiss"><Trash2 size={13} aria-hidden="true" /></button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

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
        ) : stored.length === 0 ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><BellOff size={22} aria-hidden="true" /></div>
            <h2>No notifications</h2>
            <p>Scheduled reminders and alerts from your authorised spaces will appear here.</p>
          </section>
        ) : null}
      </main>
    </StitchPage>
  );
}
