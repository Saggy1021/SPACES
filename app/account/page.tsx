import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowLeft,
  Bell,
  Cloud,
  LogOut,
  ShieldCheck,
  ShieldEllipsis,
  Smartphone,
} from 'lucide-react';
import { signOut } from '@/app/actions';
import { loadSessionAndSpaces } from '@/lib/data';
import { getInitials } from '@/lib/rooms';
import { AppShell } from '@/components/AppShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const signOutError = q.error === 'sign-out';
  const initials = getInitials(session.user.name);

  return (
    <AppShell
      userName={session.user.name}
      spaces={session.spaces}
      activeRoute="account"
      personalSpaceId={session.personal.id}
      subtitle="Account"
    >
      <div className="back-row">
        <Link href="/" className="icon-btn" aria-label="Back to spaces">
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div>
          <h1>Account</h1>
          <p className="muted small">Signed-in Google identity and session controls</p>
        </div>
      </div>

      {/* Real Profile Card */}
      <section className="liquid-glass glass-card profile-card" aria-label="Signed-in profile">
        <div className="avatar-circle lg" aria-hidden="true">
          {initials}
        </div>
        <div className="profile-info">
          <h2>{session.user.name}</h2>
          <p className="muted small">{session.user.email}</p>
          <div style={{ marginTop: 4 }}>
            <span className="badge badge-secondary">
              <ShieldCheck size={12} aria-hidden="true" />
              <span>Google Account Signed In</span>
            </span>
          </div>
        </div>
      </section>

      {/* Upcoming Integrations (truthfully marked unavailable) */}
      <section className="liquid-glass glass-card" aria-label="Planned account features">
        <div className="section-head" style={{ marginBottom: 14 }}>
          <h2>Planned integrations</h2>
          <span className="badge badge-muted">Not active yet</span>
        </div>

        <div className="feature-list">
          <div className="feature-row">
            <div className="feature-row-left">
              <Cloud size={20} style={{ color: 'var(--primary)' }} aria-hidden="true" />
              <div>
                <strong style={{ fontSize: 14, display: 'block' }}>Google Drive Locker</strong>
                <span className="muted small">
                  Separate owner-only Drive consent (<code>drive.file</code>) arrives in Slice 3. No Drive access is requested during sign-in.
                </span>
              </div>
            </div>
            <span className="badge badge-muted mono">Slice 3</span>
          </div>

          <div className="feature-row">
            <div className="feature-row-left">
              <ShieldEllipsis size={20} style={{ color: 'var(--tertiary)' }} aria-hidden="true" />
              <div>
                <strong style={{ fontSize: 14, display: 'block' }}>Optional Extra Lock</strong>
                <span className="muted small">
                  Server-verified reauthentication for Personal Space will be proposed in a dedicated security checkpoint.
                </span>
              </div>
            </div>
            <span className="badge badge-muted mono">Planned</span>
          </div>

          <div className="feature-row">
            <div className="feature-row-left">
              <Bell size={20} style={{ color: 'var(--secondary)' }} aria-hidden="true" />
              <div>
                <strong style={{ fontSize: 14, display: 'block' }}>Notifications &amp; Preferences</strong>
                <span className="muted small">
                  Reminders and alert delivery settings arrive in Slices 4 and 5.
                </span>
              </div>
            </div>
            <span className="badge badge-muted mono">Slice 5</span>
          </div>
        </div>
      </section>

      {/* Home-screen install guide */}
      <section className="liquid-glass glass-card compact" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Smartphone size={20} style={{ color: 'var(--primary)', flex: 'none', marginTop: 2 }} aria-hidden="true" />
        <div>
          <strong style={{ fontSize: 14, display: 'block', marginBottom: 3 }}>Add to your home screen</strong>
          <p className="muted small">
            On iPhone, open in Safari and choose Share → Add to Home Screen. On Android, use Chrome&apos;s menu → Install app or Add to Home screen. Availability depends on the browser. Private data is not cached offline.
          </p>
        </div>
      </section>

      {signOutError && (
        <p className="error-box" role="alert">
          Could not sign out. Check your connection and try again.
        </p>
      )}

      <form action={signOut}>
        <button type="submit" className="btn btn-danger btn-full" style={{ minHeight: 48 }}>
          <LogOut size={18} aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </form>
    </AppShell>
  );
}
