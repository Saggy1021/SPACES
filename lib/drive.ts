import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getAppOrigin } from './supabase/config';

// Keep Drive access strictly limited to app-created files (drive.file).
// openid + email are required so Google reliably returns the verified account email
// for identity matching without requesting broader Drive access.
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export type DriveConfig = {
  clientId: string;
  clientSecret: string;
  key: Buffer;
};

export function getDriveConfig(): DriveConfig | null {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  const rawKey = process.env.DRIVE_TOKEN_ENCRYPTION_KEY;
  if (!clientId || !clientSecret || !rawKey) return null;
  let key: Buffer;
  if (/^[0-9a-f]{64}$/i.test(rawKey)) {
    key = Buffer.from(rawKey, 'hex');
  } else {
    key = Buffer.from(rawKey, 'base64');
  }
  if (key.length !== 32) return null;
  return { clientId, clientSecret, key };
}

export function encryptToken(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptToken(payload: string, key: Buffer): string {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Malformed encrypted token');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function signDriveState(userId: string, key: Buffer): string {
  const exp = Math.floor(Date.now() / 1000) + 600;
  const nonce = randomBytes(12).toString('base64url');
  const body = `${userId}.${exp}.${nonce}`;
  const sig = createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyDriveState(state: string, expectedUserId: string, key: Buffer): boolean {
  const parts = state.split('.');
  if (parts.length !== 4) return false;
  const [uid, expStr, nonce, sig] = parts;
  if (!uid || !expStr || !nonce || !sig || uid !== expectedUserId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const body = `${uid}.${expStr}.${nonce}`;
  const expectedSig = createHmac('sha256', key).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildDriveAuthUrl(cfg: DriveConfig, userId: string): string {
  const redirectUri = `${getAppOrigin()}/api/drive/callback`;
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    state: signDriveState(userId, cfg.key),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeDriveCode(cfg: DriveConfig, code: string) {
  const redirectUri = `${getAppOrigin()}/api/drive/callback`;
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) throw new Error('Drive token exchange failed');
  return res.json() as Promise<{ access_token: string; refresh_token?: string }>;
}

export async function refreshDriveAccessToken(cfg: DriveConfig, refreshToken: string): Promise<string> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error('Drive access token refresh failed');
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export async function ensureDriveFolder(accessToken: string, name: string, parentId?: string): Promise<string> {
  const safe = name.replace(/'/g, "\\'");
  const qParts = [
    `name = '${safe}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
  ];
  if (parentId) qParts.push(`'${parentId}' in parents`);
  const listRes = await fetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (listRes.ok) {
    const listed = (await listRes.json()) as { files?: { id: string }[] };
    if (listed.files?.[0]?.id) return listed.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_API}/files?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    console.error('[drive] createFolder failed', createRes.status, errText.slice(0, 300));
    throw new Error(`Could not create Drive folder (${createRes.status})`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadBytesToDrive(
  accessToken: string,
  name: string,
  mimeType: string,
  folderId: string,
  bytes: Buffer
): Promise<string> {
  const boundary = `spaces_${randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({ name, mimeType, parents: [folderId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);

  const res = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) throw new Error('Drive upload failed');
  const data = (await res.json()) as { id: string };
  return data.id;
}

export async function downloadBytesFromDrive(accessToken: string, driveFileId: string): Promise<ArrayBuffer> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Drive download failed');
  return res.arrayBuffer();
}

export async function deleteDriveFile(accessToken: string, driveFileId: string): Promise<void> {
  await fetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
