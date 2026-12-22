'use server';

import { createHash, randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import { isUUID } from '@/lib/spaces';
import {
  brokerOwnerAccessToken,
  getBrokerAdminClient,
  grantFolderViewerPermission,
  revokeFolderPermission,
} from '@/lib/drive-broker';

export type InviteActionState = { error: string; inviteLink?: string; warning?: string };
const f = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createInvitationAction(
  _prev: InviteActionState,
  form: FormData
): Promise<InviteActionState> {
  const spaceId = f(form, 'space_id');
  const email = f(form, 'email').toLowerCase();
  const role = f(form, 'role');
  if (!isUUID(spaceId)) return { error: 'Invalid space.' };
  if (!email || !email.includes('@')) return { error: 'Enter a valid Gmail/email address.' };
  if (!['viewer', 'member', 'admin'].includes(role)) return { error: 'Invalid role.' };

  const rawToken = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const client = await createClient();
    const { error } = await client.rpc('create_space_invitation', {
      p_space_id: spaceId,
      p_email: email,
      p_role: role,
      p_token_hash: hashToken(rawToken),
      p_expires_at: expiresAt,
    });
    if (error) return { error: error.message || 'Could not create invitation.' };
  } catch {
    return { error: 'Connection failed. Run migration 004_drive_sharing.sql first.' };
  }

  revalidatePath(`/spaces/${spaceId}/members`);
  const origin = getAppOrigin();
  return { error: '', inviteLink: `${origin}/invite/${rawToken}` };
}

export async function revokeInvitationAction(form: FormData) {
  const spaceId = f(form, 'space_id');
  const inviteId = f(form, 'invite_id');
  if (!isUUID(spaceId) || !isUUID(inviteId)) return;
  const client = await createClient();
  await client.rpc('revoke_space_invitation', { p_invite_id: inviteId, p_space_id: spaceId });
  revalidatePath(`/spaces/${spaceId}/members`);
}

export async function acceptInvitationAction(form: FormData) {
  const rawToken = f(form, 'token');
  if (!rawToken || rawToken.length < 16) redirect('/?error=invalid-invite');

  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/');

  const { data, error } = await client.rpc('accept_space_invitation', {
    p_token_hash: hashToken(rawToken),
  });
  if (error || !data?.[0]) {
    redirect(`/invite/${encodeURIComponent(rawToken)}?error=${encodeURIComponent(error?.message || 'Could not accept invitation.')}`);
  }

  const { space_id: spaceId, recipient_email: recipientEmail } = data[0] as {
    space_id: string;
    role: string;
    recipient_email: string;
  };

  try {
    const [{ data: space }, { data: folder }, { data: { user: acceptedUser } }] = await Promise.all([
      client.from('spaces').select('owner_id').eq('id', spaceId).maybeSingle(),
      client.from('space_drive_folders').select('space_folder_id').eq('space_id', spaceId).maybeSingle(),
      client.auth.getUser(),
    ]);
    if (space?.owner_id && folder?.space_folder_id && acceptedUser?.id) {
      const broker = await brokerOwnerAccessToken(space.owner_id);
      const admin = getBrokerAdminClient();
      if (broker && admin) {
        const permId = await grantFolderViewerPermission(broker.accessToken, folder.space_folder_id, recipientEmail);
        await admin.rpc('srv_record_drive_permission', {
          p_space_id: spaceId,
          p_user_id: acceptedUser.id,
          p_drive_permission_id: permId,
          p_status: 'active',
          p_last_error: '',
        });
      }
    }
  } catch {
    // Membership succeeded; Drive permission stays pending for owner retry
  }

  revalidatePath('/');
  revalidatePath(`/spaces/${spaceId}`);
  redirect(`/spaces/${spaceId}`);
}

export async function declineInvitationAction(form: FormData) {
  const rawToken = f(form, 'token');
  if (!rawToken) redirect('/');
  const client = await createClient();
  await client.rpc('decline_space_invitation', { p_token_hash: hashToken(rawToken) });
  redirect('/');
}

export async function removeMemberAction(form: FormData) {
  const spaceId = f(form, 'space_id');
  const userId = f(form, 'user_id');
  if (!isUUID(spaceId) || !isUUID(userId)) return;

  const client = await createClient();
  const { data: permId } = await client.rpc('remove_space_member', {
    p_space_id: spaceId,
    p_user_id: userId,
  });

  if (permId) {
    const admin = getBrokerAdminClient();
    if (!admin) return;
    try {
      const [{ data: space }, { data: folder }] = await Promise.all([
        client.from('spaces').select('owner_id').eq('id', spaceId).maybeSingle(),
        client.from('space_drive_folders').select('space_folder_id').eq('space_id', spaceId).maybeSingle(),
      ]);
      if (space?.owner_id && folder?.space_folder_id) {
        const broker = await brokerOwnerAccessToken(space.owner_id);
        if (broker) {
          await revokeFolderPermission(broker.accessToken, folder.space_folder_id, String(permId));
          await admin.rpc('srv_record_drive_permission', {
            p_space_id: spaceId,
            p_user_id: userId,
            p_drive_permission_id: String(permId),
            p_status: 'revoked',
            p_last_error: '',
          });
        }
      }
    } catch {
      await admin.rpc('srv_record_drive_permission', {
        p_space_id: spaceId,
        p_user_id: userId,
        p_drive_permission_id: String(permId),
        p_status: 'revoke_pending',
        p_last_error: 'Drive revocation failed — retry required.',
      });
    }
  }

  revalidatePath(`/spaces/${spaceId}/members`);
}

export async function retryDrivePermissionSyncAction(form: FormData) {
  const spaceId = f(form, 'space_id');
  const userId = f(form, 'user_id');
  if (!isUUID(spaceId) || !isUUID(userId)) return;

  const client = await createClient();
  const [{ data: space }, { data: folder }, { data: perm }] = await Promise.all([
    client.from('spaces').select('owner_id').eq('id', spaceId).maybeSingle(),
    client.from('space_drive_folders').select('space_folder_id').eq('space_id', spaceId).maybeSingle(),
    client.from('drive_folder_permissions').select('*').eq('space_id', spaceId).eq('user_id', userId).maybeSingle(),
  ]);

  if (!space?.owner_id || !folder?.space_folder_id || !perm) return;
  const broker = await brokerOwnerAccessToken(space.owner_id);
  if (!broker) return;

  const admin = getBrokerAdminClient();
  if (!admin) return;

  try {
    if (perm.status === 'revoke_pending' && perm.drive_permission_id) {
      await revokeFolderPermission(broker.accessToken, folder.space_folder_id, perm.drive_permission_id);
      await admin.rpc('srv_record_drive_permission', {
        p_space_id: spaceId,
        p_user_id: userId,
        p_drive_permission_id: perm.drive_permission_id,
        p_status: 'revoked',
        p_last_error: '',
      });
    } else if (perm.status === 'pending' || perm.status === 'failed') {
      const pid = await grantFolderViewerPermission(broker.accessToken, folder.space_folder_id, perm.email);
      await admin.rpc('srv_record_drive_permission', {
        p_space_id: spaceId,
        p_user_id: userId,
        p_drive_permission_id: pid,
        p_status: 'active',
        p_last_error: '',
      });
    }
  } catch {
    await admin.rpc('srv_record_drive_permission', {
      p_space_id: spaceId,
      p_user_id: userId,
      p_drive_permission_id: perm.drive_permission_id,
      p_status: perm.status === 'revoke_pending' ? 'revoke_pending' : 'failed',
      p_last_error: 'Could not sync permission with Google Drive. Check connection and retry.',
    });
  }

  revalidatePath(`/spaces/${spaceId}/members`);
}

export async function changeMemberRoleAction(form: FormData) {
  const spaceId = f(form, 'space_id');
  const userId = f(form, 'user_id');
  const newRole = f(form, 'role');
  if (!isUUID(spaceId) || !isUUID(userId) || !['admin', 'member', 'viewer'].includes(newRole)) return;

  const client = await createClient();
  await client.rpc('change_member_role', {
    p_space_id: spaceId,
    p_user_id: userId,
    p_new_role: newRole,
  });
  revalidatePath(`/spaces/${spaceId}/members`);
}

export async function leaveSpaceAction(form: FormData) {
  const spaceId = f(form, 'space_id');
  if (!isUUID(spaceId)) return;

  const client = await createClient();
  const { data: permId, error } = await client.rpc('leave_space', { p_space_id: spaceId });
  if (error) redirect(`/spaces/${spaceId}/members`);

  if (permId) {
    try {
      const [{ data: space }, { data: folder }] = await Promise.all([
        client.from('spaces').select('owner_id').eq('id', spaceId).maybeSingle(),
        client.from('space_drive_folders').select('space_folder_id').eq('space_id', spaceId).maybeSingle(),
      ]);
      if (space?.owner_id && folder?.space_folder_id) {
        const broker = await brokerOwnerAccessToken(space.owner_id);
        if (broker) {
          await revokeFolderPermission(broker.accessToken, folder.space_folder_id, String(permId));
        }
      }
    } catch {
      // Remains revoke_pending for owner retry
    }
  }

  revalidatePath('/');
  redirect('/');
}
