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
import { createClient } from '@/lib/supabase/server';
import { getDriveConfig } from '@/lib/drive';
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
  const driveMsg = typeof q.drive === 'string' ? q.drive : '';
  const initials = getInitials(session.user.name);
  const driveConfigured = Boolean(getDriveConfig());

  let driveConnected = false;
  let driveEmail = '';
  try {
    const client = await createClient();
    const { data } = await client.rpc('get_own_drive_status');
    const row = (data as { connected: boolean; account_email: string }[])?.[0];
    driveConnected = Boolean(row?.connected);
    driveEmail = row?.account_email || '';
  } catch {
    // Migration 003 not applied yet — stay gracefully disconnected
  }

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
        <section className="stitch-card liquid-glass profile-card" style={{ borderColor: 'var(--border-champagne)' }}>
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

        {/* Google Drive Locker Card (Slice 3) */}
        <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={18} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
              <h3 style={{ fontSize: 15 }}>Google Drive Locker</h3>
            </div>
            <span className={`badge ${driveConnected ? 'badge-platinum' : 'badge-muted'}`}>
              {driveConnected ? 'Connected' : 'Not connected'}
            </span>
          </div>

          <p className="muted small">
            {driveConnected
              ? `Files uploaded to your owned spaces are stored privately inside Spaces_Vault_Root (${driveEmail || session.user.email}).`
              : driveConfigured
                ? 'Connect Google Drive separately with limited drive.file permission. Existing Drive files outside Spaces are never touched.'
                : 'Add GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and DRIVE_TOKEN_ENCRYPTION_KEY in .env.local to enable Drive connection.'}
          </p>

          {driveMsg === 'connected' && <p className="notice" role="status"><strong>Google Drive connected</strong></p>}
          {driveMsg === 'disconnected' && <p className="notice" role="status"><strong>Google Drive disconnected</strong></p>}
          {driveMsg === 'error' && <p className="error-box" role="alert">Could not finish Google Drive connection. Check your OAuth redirect URI and try again.</p>}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {driveConnected ? (
              <form action="/api/drive/disconnect" method="post" style={{ display: 'contents' }}>
                <button type="submit" className="btn btn-danger" style={{ minHeight: 40, fontSize: 12.5 }}>
                  Disconnect Drive
                </button>
              </form>
            ) : driveConfigured ? (
              <a href="/api/drive/connect" className="btn btn-primary" style={{ minHeight: 40, fontSize: 12.5 }}>
                Connect Drive
              </a>
            ) : (
              <button type="button" className="btn btn-secondary" disabled style={{ minHeight: 40, fontSize: 12.5 }}>
                Setup Required
              </button>
            )}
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
