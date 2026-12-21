import { redirect } from 'next/navigation';
import { BellOff } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <StitchPage>
      <StitchHeader backHref="/" title="Notifications" />
      <main className="stitch-main">
        <div className="filter-row">
          {['All', 'Expenses', 'Reminders', 'Invites', 'Files'].map((t, i) => (
            <span key={t} className={`chip ${i === 0 ? 'chip-active' : 'chip-default'}`}>{t}</span>
          ))}
        </div>
        <PreviewBanner text="Live in-app and background notifications arrive in Slices 4 and 5." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><BellOff size={22} aria-hidden="true" /></div>
          <h2>No notifications</h2>
          <p>Alerts from your authorised spaces will appear here once notifications are enabled.</p>
        </section>
      </main>
    </StitchPage>
  );
}
