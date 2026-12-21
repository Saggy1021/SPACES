import { createHash } from 'node:crypto';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MailCheck, ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { loadSessionAndSpaces } from '@/lib/data';
import { acceptInvitationAction, declineInvitationAction } from '@/app/invite-actions';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function AcceptInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  if (token === 'join') {
    return (
      <StitchPage>
        <StitchHeader backHref="/" title="Join Space" />
        <main className="stitch-main">
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><MailCheck size={22} aria-hidden="true" /></div>
            <h2>Open your invitation link</h2>
            <p>Ask the space owner or admin to generate a single-use invite link from <strong>Members &amp; Invite</strong> and open it while signed in as the invited Google account.</p>
            <Link href="/" className="btn btn-primary">Return to All Spaces</Link>
          </section>
        </main>
      </StitchPage>
    );
  }

  const hash = createHash('sha256').update(token).digest('hex');
  const client = await createClient();
  const { data, error } = await client.rpc('inspect_space_invitation', { p_token_hash: hash });
  const inv = (data as {
    invite_id: string;
    space_id: string;
    space_name: string;
    role: string;
    status: string;
    expires_at: string;
    recipient_matches: boolean;
  }[])?.[0];

  const errMsg = typeof q.error === 'string' ? q.error : '';

  return (
    <StitchPage>
      <StitchHeader backHref="/" title="Space Invitation" />
      <main className="stitch-main">
        {error?.code === '42883' ? (
          <PreviewBanner text="Run supabase/migrations/004_drive_sharing.sql in Supabase SQL Editor first." />
        ) : !inv ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><ShieldAlert size={22} aria-hidden="true" /></div>
            <h2>Invitation unavailable</h2>
            <p>This invitation link is invalid, revoked, or no longer exists.</p>
            <Link href="/" className="btn btn-primary">Return to All Spaces</Link>
          </section>
        ) : (
          <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <span className="badge badge-platinum">{inv.role}</span>
              <h2 style={{ fontSize: 22, marginTop: 8 }}>{inv.space_name}</h2>
              <p className="muted small">
                Status: {inv.status} · Expires {inv.expires_at.slice(0, 10)}
              </p>
            </div>
            <p className="muted small">
              Accepting grants you access to this shared room only — never the owner&apos;s Personal Space or other rooms. Direct Google Drive folder access is granted as Viewer.
            </p>
            {!inv.recipient_matches && (
              <p className="error-box" role="alert">
                This invitation is bound to a different Google account than <strong>{session.user.email}</strong>.
              </p>
            )}
            {errMsg && <p className="error-box" role="alert">{errMsg}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <form action={declineInvitationAction} style={{ display: 'contents' }}>
                <input type="hidden" name="token" value={token} />
                <button type="submit" className="btn btn-secondary">Decline</button>
              </form>
              <form action={acceptInvitationAction} style={{ display: 'contents' }}>
                <input type="hidden" name="token" value={token} />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!inv.recipient_matches || inv.status !== 'pending'}
                >
                  Accept &amp; Join
                </button>
              </form>
            </div>
          </section>
        )}
      </main>
    </StitchPage>
  );
}
