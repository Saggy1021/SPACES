import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { FILE_CATEGORIES, MAX_FILE_BYTES, isAllowedMime, sanitizeFilename } from '@/lib/files';
import {
  decryptToken,
  ensureDriveFolder,
  getDriveConfig,
  refreshDriveAccessToken,
  uploadBytesToDrive,
} from '@/lib/drive';

export async function POST(request: NextRequest) {
  const cfg = getDriveConfig();
  if (!cfg) {
    return NextResponse.json({ error: 'Google Drive is not configured on this server yet.' }, { status: 503 });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const form = await request.formData();
  const spaceId = String(form.get('space_id') ?? '').trim();
  const categoryRaw = String(form.get('category') ?? 'Document').trim();
  const expiryRaw = String(form.get('expiry_date') ?? '').trim();
  const idempotencyKey = String(form.get('idempotency_key') ?? '').trim() || null;
  const file = form.get('file');

  if (!isUUID(spaceId)) return NextResponse.json({ error: 'Invalid space.' }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file to upload.' }, { status: 400 });
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: 'File must be between 1 byte and 10 MB.' }, { status: 400 });
  }
  if (!isAllowedMime(file.type)) {
    return NextResponse.json({ error: 'Unsupported file type. Allowed: PDF, JPG, PNG, WebP, TXT, CSV, DOCX, XLSX.' }, { status: 400 });
  }

  const { data: space } = await client.from('spaces').select('id, owner_id, name').eq('id', spaceId).maybeSingle();
  if (!space) return NextResponse.json({ error: 'Space unavailable.' }, { status: 404 });
  if (space.owner_id !== user.id) {
    return NextResponse.json(
      { error: 'Only the space owner can upload directly to their Google Drive until cross-member Drive brokering is enabled.' },
      { status: 403 }
    );
  }

  const { data: tokenRows } = await client.rpc('get_own_drive_token_enc');
  const tokenRow = (tokenRows as { refresh_token_enc: string; root_folder_id: string | null }[])?.[0];
  if (!tokenRow?.refresh_token_enc) {
    return NextResponse.json({ error: 'Connect your Google Drive from Account first.' }, { status: 400 });
  }

  try {
    const refreshToken = decryptToken(tokenRow.refresh_token_enc, cfg.key);
    const accessToken = await refreshDriveAccessToken(cfg, refreshToken);
    const rootFolder = tokenRow.root_folder_id || (await ensureDriveFolder(accessToken, 'Spaces_Vault_Root'));
    const spaceFolder = await ensureDriveFolder(accessToken, `${space.name} (${space.id.slice(0, 8)})`, rootFolder);

    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const safeName = sanitizeFilename(file.name);
    const driveFileId = await uploadBytesToDrive(accessToken, safeName, file.type, spaceFolder, bytes);

    const category = (FILE_CATEGORIES as readonly string[]).includes(categoryRaw) ? categoryRaw : 'Document';
    const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(expiryRaw) ? expiryRaw : null;

    const { error: regErr } = await client.rpc('register_file', {
      p_space_id: space.id,
      p_drive_file_id: driveFileId,
      p_folder_id: spaceFolder,
      p_name: safeName,
      p_mime_type: file.type,
      p_size_bytes: bytes.length,
      p_sha256: sha256,
      p_category: category,
      p_expiry_date: expiryDate,
      p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
    });
    if (regErr) throw regErr;

    return NextResponse.json(
      { ok: true, redirect: `/spaces/${space.id}/files` },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Upload failed. Check your Google Drive connection and try again.' }, { status: 500 });
  }
}
