import 'server-only';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { getConfig } from './supabase/config';
import {
  decryptToken,
  ensureDriveFolder,
  getDriveConfig,
  refreshDriveAccessToken,
} from './drive';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';

export type SpaceFolderBundle = {
  space_folder_id: string;
  receipts_folder_id: string;
  documents_folder_id: string;
  photos_folder_id: string;
  videos_folder_id: string;
  other_folder_id: string;
};

/**
 * Isolated server-only broker client.
 * Returns null unless SUPABASE_SERVICE_ROLE_KEY is explicitly configured.
 * NEVER imported by client components or exposed to the browser.
 */
export function getBrokerAdminClient() {
  const cfg = getConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !serviceKey || serviceKey.startsWith('sb_publishable_')) return null;
  return createServiceClient(cfg.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isBrokerConfigured(): boolean {
  return Boolean(getDriveConfig() && getBrokerAdminClient());
}

/**
 * Fetch and decrypt a space OWNER's Drive access token strictly on the server.
 * Callers MUST independently verify authenticated user, active space membership,
 * role permission, and space/file association BEFORE invoking this helper.
 */
export async function brokerOwnerAccessToken(ownerId: string): Promise<{
  accessToken: string;
  rootFolderId: string | null;
  accountEmail: string;
} | null> {
  const driveCfg = getDriveConfig();
  const admin = getBrokerAdminClient();
  if (!driveCfg || !admin) return null;

  const { data, error } = await admin.rpc('srv_get_drive_token_enc', { p_user_id: ownerId });
  const row = Array.isArray(data) ? data[0] : data;

  if (error || !row?.refresh_token_enc) return null;
  const refreshToken = decryptToken(row.refresh_token_enc, driveCfg.key);
  const accessToken = await refreshDriveAccessToken(driveCfg, refreshToken);
  return {
    accessToken,
    rootFolderId: row.root_folder_id || null,
    accountEmail: row.account_email || '',
  };
}

/**
 * Verify the connected Google Drive account email matches the Spaces user's email.
 */
export async function fetchDriveAccountEmail(accessToken: string): Promise<string | null> {
  // Prefer Google OpenID Connect userinfo (works reliably with drive.file + openid email)
  try {
    const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (uiRes.ok) {
      const ui = (await uiRes.json()) as { email?: string; email_verified?: boolean };
      if (ui.email && ui.email_verified !== false) {
        return ui.email.trim().toLowerCase();
      }
    }
  } catch {
    // Fall back to Drive /about below
  }

  const res = await fetch(`${DRIVE_API}/about?fields=user(emailAddress)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { user?: { emailAddress?: string } };
  return data.user?.emailAddress?.trim().toLowerCase() || null;
}

/**
 * Safely find or rename existing Spaces_Vault_Root -> Spaces (never deletes or duplicates).
 */
export async function ensureSpacesRootFolder(accessToken: string, existingRootId?: string | null): Promise<string> {
  if (existingRootId) {
    const check = await fetch(`${DRIVE_API}/files/${encodeURIComponent(existingRootId)}?fields=id,name,trashed`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (check.ok) {
      const meta = (await check.json()) as { id: string; name: string; trashed?: boolean };
      if (!meta.trashed) {
        if (meta.name === 'Spaces_Vault_Root') {
          await fetch(`${DRIVE_API}/files/${encodeURIComponent(meta.id)}?fields=id`, {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ name: 'Spaces' }),
          });
        }
        return meta.id;
      }
    }
  }

  // Check if an app-owned Spaces_Vault_Root exists by name and rename it cleanly
  const legacyRes = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent("name = 'Spaces_Vault_Root' and mimeType = 'application/vnd.google-apps.folder' and trashed = false")}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (legacyRes.ok) {
    const listed = (await legacyRes.json()) as { files?: { id: string }[] };
    if (listed.files?.[0]?.id) {
      const id = listed.files[0].id;
      await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Spaces' }),
      });
      return id;
    }
  }

  return ensureDriveFolder(accessToken, 'Spaces');
}

/**
 * Provision one space folder inside Spaces + the 5 exact category subfolders:
 * Receipts, Documents, Photos, Videos, Other Files.
 */
export async function provisionSpaceFolderBundle(
  accessToken: string,
  rootFolderId: string,
  spaceName: string,
  spaceKind: 'personal' | 'shared',
  spaceId: string
): Promise<SpaceFolderBundle> {
  const folderName = spaceKind === 'personal' ? 'Personal Space' : `${spaceName} (${spaceId.slice(0, 6)})`;
  const spaceFolderId = await ensureDriveFolder(accessToken, folderName, rootFolderId);

  const [receipts, documents, photos, videos, other] = await Promise.all([
    ensureDriveFolder(accessToken, 'Receipts', spaceFolderId),
    ensureDriveFolder(accessToken, 'Documents', spaceFolderId),
    ensureDriveFolder(accessToken, 'Photos', spaceFolderId),
    ensureDriveFolder(accessToken, 'Videos', spaceFolderId),
    ensureDriveFolder(accessToken, 'Other Files', spaceFolderId),
  ]);

  return {
    space_folder_id: spaceFolderId,
    receipts_folder_id: receipts,
    documents_folder_id: documents,
    photos_folder_id: photos,
    videos_folder_id: videos,
    other_folder_id: other,
  };
}

/**
 * Do not grant Drive permissions merely because a database row contains an id.
 * Check the registered room is an owned direct child of the private Spaces
 * root and carries this room's existing provisioning suffix.
 */
export async function assertSharedRoomFolder(
  accessToken: string, rootId: string | null, roomFolderId: string, spaceId: string
): Promise<void> {
  if (!rootId || rootId === roomFolderId) throw new Error('Invalid shared room folder');
  const read = async (id: string) => {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,parents,ownedByMe,trashed,shared`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('Could not verify Drive folder');
    return await res.json() as { id: string; name: string; mimeType: string; parents?: string[]; ownedByMe?: boolean; trashed?: boolean; shared?: boolean };
  };
  const [root, room] = await Promise.all([read(rootId), read(roomFolderId)]);
  const valid = (f: typeof root) => f.ownedByMe === true && f.trashed === false && f.mimeType === 'application/vnd.google-apps.folder';
  if (!valid(root) || root.name !== 'Spaces' || root.shared !== false ||
      !valid(room) || !room.parents?.includes(rootId) || !room.name.endsWith(` (${spaceId.slice(0, 6)})`)) {
    throw new Error('Drive room folder does not belong to the private Spaces root');
  }
}

/**
 * Grant named Google-account Viewer permission to ONE specific shared space folder.
 * NEVER sets anyone-with-link or shares root/Personal Space folders.
 */
export async function grantFolderViewerPermission(
  ownerAccessToken: string,
  spaceFolderId: string,
  recipientEmail: string
): Promise<string> {
  const res = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(spaceFolderId)}/permissions?sendNotificationEmail=false&fields=id`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        role: 'reader',
        emailAddress: recipientEmail.trim().toLowerCase(),
      }),
    }
  );
  if (!res.ok) {
    throw new Error('Could not grant Google Drive folder permission');
  }
  const data = (await res.json()) as { id: string };
  return data.id;
}

/**
 * Revoke a previously app-managed Google Drive folder permission.
 */
export async function revokeFolderPermission(
  ownerAccessToken: string,
  spaceFolderId: string,
  permissionId: string
): Promise<void> {
  const res = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(spaceFolderId)}/permissions/${encodeURIComponent(permissionId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerAccessToken}` },
    }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error('Could not revoke Google Drive folder permission');
  }
}
