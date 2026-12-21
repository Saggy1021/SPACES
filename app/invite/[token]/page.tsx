import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const isJoinPrompt = token === 'join';

  return (
    <StitchPage>
      <StitchHeader backHref="/" title={isJoinPrompt ? 'Join Space' : 'Space Invitation'} />
      <main className="stitch-main">
        <PreviewBanner text="One-time expiring invitations and join codes are implemented in Slice 6. No invite is redeemed or created here." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><MailCheck size={22} aria-hidden="true" /></div>
          <h2>{isJoinPrompt ? 'Join by invitation' : 'Invitation preview'}</h2>
          <p>
            {isJoinPrompt
              ? 'Once Slice 6 is enabled, you will enter an invite code or open an invitation link bound to your verified Google account.'
              : 'Token validation and safe acceptance rules are not active yet. Your Personal Space can never receive invitations.'}
          </p>
          <div style={{ display: 'flex', gap: 10, width: '100%', marginTop: 8 }}>
            <Link href="/" className="btn btn-secondary" style={{ flex: 1 }}>Back to Spaces</Link>
            <button type="button" className="btn btn-primary" disabled style={{ flex: 1 }}>
              Accept (Slice 6)
            </button>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
