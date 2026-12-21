import Link from 'next/link';
import { LockKeyhole, RefreshCw, Trash2, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { requireSpace } from '@/lib/space-guard';
import { getInitials, roleLabel } from '@/lib/rooms';
import {
  changeMemberRoleAction,
  leaveSpaceAction,
  removeMemberAction,
  retryDrivePermissionSyncAction,
  revokeInvitationAction,
} from '@/app/invite-actions';
import { InviteFormClient } from '@/components/InviteFormClient';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function MembersInvitePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const isPersonal = space.kind === 'personal';
  const isOwner = space.role === 'owner';
  const isManager = isOwner || space.role === 'admin';

  let migrationMissing = false;
  let members: { user_id: string; role: string; status: string; label: string }[] = [];
  let invites: { id: string; email: string; role: string; status: string; expires_at: string }[] = [];
  let drivePerms: { user_id: string; email: string; status: string; last_error: string }[] = [];

  try {
    const client = await createClient();
    const [mRes, iRes, pRes] = await Promise.all([
      client.rpc('list_space_members', { p_space_id: space.id }),
      isManager && !isPersonal
        ? client.from('space_invitations').select('id, email, role, status, expires_at').eq('space_id', space.id).order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      !isPersonal
        ? client.from('drive_folder_permissions').select('user_id, email, status, last_error').eq('space_id', space.id)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (iRes.error?.code === '42P01' || pRes.error?.code === '42P01') migrationMissing = true;
    members = (mRes.data || []) as typeof members;
    invites = (iRes.data || []) as typeof invites;
    drivePerms = (pRes.data || []) as typeof drivePerms;
  } catch {
    migrationMissing = true;
  }

  const permMap = new Map(drivePerms.map(p => [p.user_id, p]));
  const activeMembers = members.filter(m => m.status === 'active');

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
            <p>Invitations, join links, and extra Drive permissions are permanently blocked on Personal Space by database constraints.</p>
          </section>
        ) : migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/004_drive_sharing.sql in Supabase SQL Editor to enable invitations and Drive folder sharing." />
        ) : isManager ? (
          <InviteFormClient spaceId={space.id} spaceName={space.name} isOwner={isOwner} />
        ) : null}

        {/* Active Members */}
        <section className="stitch-card liquid-glass">
          <h3 style={{ fontSize: 15.5, marginBottom: 10 }}>Current Members ({activeMembers.length})</h3>
          <div className="stitch-row-list">
            {activeMembers.map(m => {
              const perm = permMap.get(m.user_id);
              const canRemove = isManager && m.role !== 'owner' && m.user_id !== userId && (isOwner || m.role !== 'admin');
              return (
                <div key={m.user_id} className="stitch-row">
                  <div className="stitch-row-left">
                    <div className="avatar-circle" style={{ width: 38, height: 38, fontSize: 12 }}>{getInitials(m.label)}</div>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ fontWeight: 600, fontSize: 13.5 }}>{m.label}{m.user_id === userId ? ' (You)' : ''}</p>
                      <p className="muted small">
                        {roleLabel(m.role as 'owner' | 'admin' | 'member' | 'viewer', space.kind)}
                        {perm ? ` · Drive: ${perm.status}` : ''}
                      </p>
                      {perm?.last_error && <p className="small" style={{ color: 'var(--error)' }}>{perm.last_error}</p>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                    {isManager && perm && (perm.status === 'pending' || perm.status === 'failed' || perm.status === 'revoke_pending') && (
                      <form action={retryDrivePermissionSyncAction}>
                        <input type="hidden" name="space_id" value={space.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <button type="submit" className="stitch-icon-btn sm" aria-label="Retry Drive sync" title="Retry Drive sync">
                          <RefreshCw size={13} aria-hidden="true" />
                        </button>
                      </form>
                    )}
                    {canRemove && (
                      <form action={changeMemberRoleAction} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <input type="hidden" name="space_id" value={space.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <select
                          name="role"
                          aria-label={`Change role for ${m.label}`}
                          defaultValue={m.role}
                          className="chip chip-default"
                          style={{ minHeight: 30, padding: '2px 8px', fontSize: 11.5 }}
                        >
                          <option value="viewer">Viewer</option>
                          <option value="member">Member</option>
                          {isOwner && <option value="admin">Admin</option>}
                        </select>
                        <button type="submit" className="chip chip-default" style={{ minHeight: 30, padding: '2px 8px', fontSize: 11.5 }}>
                          Set
                        </button>
                      </form>
                    )}
                    {canRemove && (
                      <form action={removeMemberAction}>
                        <input type="hidden" name="space_id" value={space.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <button type="submit" className="stitch-icon-btn sm" aria-label={`Remove ${m.label}`} title="Remove member">
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Revoke-pending Drive warnings */}
        {isManager && drivePerms.some(p => p.status === 'revoke_pending') && (
          <section className="error-box" role="alert">
            <strong>Action required: Drive revocation pending</strong>
            <p className="small" style={{ marginTop: 4 }}>
              One or more removed members still have an app-managed Google Drive folder permission pending revocation. Previously downloaded copies cannot be remotely erased.
            </p>
            {drivePerms.filter(p => p.status === 'revoke_pending').map(p => (
              <form key={p.user_id} action={retryDrivePermissionSyncAction} style={{ marginTop: 8 }}>
                <input type="hidden" name="space_id" value={space.id} />
                <input type="hidden" name="user_id" value={p.user_id} />
                <button type="submit" className="chip chip-default">Retry revoke for {p.email}</button>
              </form>
            ))}
          </section>
        )}

        {/* Pending Invitations */}
        {isManager && invites.filter(i => i.status === 'pending').length > 0 && (
          <section className="stitch-card liquid-glass">
            <h3 style={{ fontSize: 15.5, marginBottom: 10 }}>Pending Invitations</h3>
            <div className="stitch-row-list">
              {invites.filter(i => i.status === 'pending').map(inv => (
                <div key={inv.id} className="stitch-row">
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{inv.email}</p>
                    <p className="muted small">{inv.role} · expires {inv.expires_at.slice(0, 10)}</p>
                  </div>
                  <form action={revokeInvitationAction}>
                    <input type="hidden" name="space_id" value={space.id} />
                    <input type="hidden" name="invite_id" value={inv.id} />
                    <button type="submit" className="chip chip-default" style={{ minHeight: 32 }}>Revoke</button>
                  </form>
                </div>
              ))}
            </div>
          </section>
        )}
        {/* Leave Room (non-owner active members only) */}
        {!isPersonal && !isOwner && (
          <form action={leaveSpaceAction}>
            <input type="hidden" name="space_id" value={space.id} />
            <button type="submit" className="btn btn-danger btn-full">
              Leave {space.name}
            </button>
          </form>
        )}
      </main>
    </StitchPage>
  );
}
