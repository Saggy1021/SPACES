import Link from 'next/link';
import { LockKeyhole, MailPlus, Users } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { getInitials, roleLabel } from '@/lib/rooms';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function MembersInvitePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userName, userEmail } = g;
  const isPersonal = space.kind === 'personal';

  return (
    <StitchPage>
      <StitchHeader
        backHref={`/spaces/${space.id}`}
        title="Members & Invite"
        subtitle={space.name}
        right={
          <Link href="/people" className="stitch-icon-btn" aria-label="People Graph">
            <Users size={16} aria-hidden="true" />
          </Link>
        }
      />
      <main className="stitch-main">
        {isPersonal ? (
          <section className="stitch-card liquid-glass empty-state">
            <div className="empty-icon"><LockKeyhole size={22} aria-hidden="true" /></div>
            <h2>Personal Space cannot be shared</h2>
            <p>Invitations, join links, and extra members are permanently blocked on your Personal Space by database constraints.</p>
          </section>
        ) : (
          <>
            <PreviewBanner text="Email invitations, one-time links, and role management arrive in Slice 6." />
            <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ fontSize: 15.5 }}>Invite to {space.name}</h2>
              <label className="field">
                <span>Recipient email</span>
                <input type="email" placeholder="name@example.com" disabled />
              </label>
              <button type="button" className="btn btn-primary" disabled>
                <MailPlus size={16} aria-hidden="true" /> Send Invite (Slice 6)
              </button>
            </section>
          </>
        )}

        <section className="stitch-card liquid-glass">
          <h3 style={{ fontSize: 15.5, marginBottom: 10 }}>Current Members</h3>
          <div className="stitch-row">
            <div className="stitch-row-left">
              <div className="avatar-circle" style={{ width: 38, height: 38, fontSize: 12 }}>{getInitials(userName)}</div>
              <div>
                <p style={{ fontWeight: 600, fontSize: 13.5 }}>{userName}</p>
                <p className="muted small">{userEmail}</p>
              </div>
            </div>
            <span className="badge badge-champagne">{roleLabel(space.role, space.kind)}</span>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
