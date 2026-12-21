import { redirect } from 'next/navigation';
import { Cloud, FolderTree, LogOut, ShieldCheck } from 'lucide-react';
import { signOut } from '@/app/actions';
import { createClient } from '@/lib/supabase/server';
import { getDriveConfig } from '@/lib/drive';
import { loadSessionAndSpaces } from '@/lib/data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;

export default async function DriveOnboardingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const driveConfigured = Boolean(getDriveConfig());
  const statusMsg = typeof q.drive === 'string' ? q.drive : '';

  let connected = false;
  try {
    const client = await createClient();
    const { data } = await client.rpc('get_own_drive_status');
    connected = Boolean((data as { connected: boolean }[])?.[0]?.connected);
  } catch {
    // Migration 003/004 not run yet
  }
  if (connected) redirect('/');

  return (
    <StitchPage>
      <StitchHeader title="Connect Google Drive" subtitle="Required storage setup" />
      <main className="stitch-main">
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><Cloud size={26} aria-hidden="true" /></div>
          <h1 style={{ fontSize: 22 }}>Authorise your storage</h1>
          <p>
            Spaces stores files privately inside your own Google Drive (<strong>{session.user.email}</strong>). You must connect the exact same Google account used to sign in.
          </p>
        </section>

        <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderTree size={17} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
            <strong style={{ fontSize: 14 }}>Automatic folder structure</strong>
          </div>
          <p className="muted small" style={{ lineHeight: 1.55 }}>
            Spaces creates a single <code>Spaces</code> folder in your Drive containing <code>Personal Space</code> (always private) and one folder per room you own — each organised into <strong>Receipts</strong>, <strong>Documents</strong>, <strong>Photos</strong>, <strong>Videos</strong>, and <strong>Other Files</strong>.
          </p>
          <p className="muted small">
            <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: 5, color: 'var(--champagne)' }} aria-hidden="true" />
            Requests limited <code>drive.file</code> scope only. Existing Drive files are never accessed.
          </p>
        </section>

        {statusMsg === 'identity-mismatch' && (
          <p className="error-box" role="alert">
            You authorised a different Google account for Drive. Please choose <strong>{session.user.email}</strong> and retry.
          </p>
        )}
        {statusMsg === 'no-refresh' && (
          <p className="error-box" role="alert">
            Google did not return offline access. Remove Spaces from your Google Account permissions or retry consent.
          </p>
        )}
        {statusMsg === 'error' && (
          <p className="error-box" role="alert">
            Google Drive authorisation did not finish. Please check your connection and try again.
          </p>
        )}

        {!driveConfigured ? (
          <PreviewBanner text="Add GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and DRIVE_TOKEN_ENCRYPTION_KEY in .env.local to activate mandatory Drive onboarding." />
        ) : (
          <a href="/api/drive/connect" className="btn btn-primary btn-full" style={{ minHeight: 50 }}>
            Connect Google Drive
          </a>
        )}

        <form action={signOut}>
          <button type="submit" className="btn btn-secondary btn-full">
            <LogOut size={16} aria-hidden="true" /> Sign Out
          </button>
        </form>
      </main>
    </StitchPage>
  );
}
