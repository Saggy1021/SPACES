import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  BellRing,
  ChevronRight,
  Cloud,
  LogOut,
  ShieldCheck,
  ShieldEllipsis,
  SlidersHorizontal,
} from 'lucide-react';
import { signOut } from '@/app/actions';
import { loadSessionAndSpaces } from '@/lib/data';
import { getInitials } from '@/lib/rooms';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;

export default async function AccountPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const signOutError = q.error === 'sign-out';
  const initials = getInitials(session.user.name);

  return (
    <StitchPage>
      <StitchHeader
        backHref="/"
        title="Account & Drive"
        right={
          <Link href="/settings" className="stitch-icon-btn" aria-label="App Settings">
            <SlidersHorizontal size={17} aria-hidden="true" />
          </Link>
        }
      />

      <main className="stitch-main">
        {/* Profile Card */}
        <section className="stitch-card liquid-glass profile-card" style={{ borderColor: 'var(--border-gold)' }}>
          <div className="avatar-circle lg" aria-hidden="true">{initials}</div>
          <div className="profile-info">
            <h2>{session.user.name}</h2>
            <p className="muted small">{session.user.email}</p>
            <div style={{ marginTop: 4 }}>
              <span className="badge badge-platinum">
                <ShieldCheck size={12} aria-hidden="true" />
                <span>Google Account Verified</span>
              </span>
            </div>
          </div>
        </section>

        {/* Google Drive Locker Card (Slice 3 — truthful disconnected state) */}
        <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={18} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
              <h3 style={{ fontSize: 15 }}>Google Drive Locker</h3>
            </div>
            <span className="badge badge-muted">Not connected</span>
          </div>
          <p className="muted small">
            Each space owner connects Google Drive separately using limited <code>drive.file</code> access starting in Slice 3. No Drive files are accessed during Google sign-in.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button type="button" className="btn btn-secondary" disabled style={{ minHeight: 40, fontSize: 12.5 }}>
              Connect Drive (Slice 3)
            </button>
            <Link href={`/spaces/${session.personal.id}/files`} className="btn btn-secondary" style={{ minHeight: 40, fontSize: 12.5 }}>
              Open Locker
            </Link>
          </div>
        </section>

        {/* Quick Links (Security & App Settings) */}
        <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
          <Link href="/settings/security" className="stitch-row">
            <div className="stitch-row-left">
              <div className="stitch-row-icon" aria-hidden="true">
                <ShieldEllipsis size={17} />
              </div>
              <div>
                <p style={{ fontWeight: 600, fontSize: 14 }}>Security &amp; Personal Lock</p>
                <p className="muted small">Vault lock preview &amp; session info</p>
              </div>
            </div>
            <ChevronRight size={17} className="muted" aria-hidden="true" />
          </Link>
          <Link href="/settings" className="stitch-row">
            <div className="stitch-row-left">
              <div className="stitch-row-icon" aria-hidden="true">
                <BellRing size={17} />
              </div>
              <div>
                <p style={{ fontWeight: 600, fontSize: 14 }}>Notifications &amp; App Preferences</p>
                <p className="muted small">3D motion, alerts &amp; display settings</p>
              </div>
            </div>
            <ChevronRight size={17} className="muted" aria-hidden="true" />
          </Link>
        </section>

        {signOutError && (
          <p className="error-box" role="alert">Could not sign out. Try again.</p>
        )}

        <form action={signOut}>
          <button type="submit" className="btn btn-danger btn-full" style={{ minHeight: 48 }}>
            <LogOut size={17} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </form>
      </main>
    </StitchPage>
  );
}
