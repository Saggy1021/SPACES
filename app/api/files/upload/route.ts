import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { canAccessSpace, getBrokerUnlockProof } from '@/lib/personal-access';
import {
  FILE_CATEGORIES,
  VERCEL_SAFE_PROXY_BYTES,
  isAllowedMime,
  sanitizeFilename,
  subfolderKeyForCategory,
} from '@/lib/files';
import { getDriveConfig, uploadBytesToDrive, deleteDriveFile } from '@/lib/drive';
import {
  brokerOwnerAccessToken,
  getBrokerAdminClient,
  ensureSpacesRootFolder,
  provisionSpaceFolderBundle,
} from '@/lib/drive-broker';

export async function POST(request: NextRequest) {
  if (!getDriveConfig()) {
    return NextResponse.json({ error: 'Google Drive is not configured on this server yet.' }, { status: 503 });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const form = await request.formData();
  const spaceId = String(form.get('space_id') ?? '').trim();
  const categoryRaw = String(form.get('category') ?? 'Document').trim();
  const expiryRaw = String(form.get('expiry_date') ?? '').trim();
  const idempotencyKey = String(form.get('idempotency_key') ?? '').trim() || null;
  const file = form.get('file');

  if (!isUUID(spaceId)) return NextResponse.json({ error: 'Invalid space.' }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file to upload.' }, { status: 400 });
  if (file.size <= 0 || file.size > VERCEL_SAFE_PROXY_BYTES) {
    return NextResponse.json(
      { error: 'File must be between 1 byte and 4 MB for direct upload (larger files require resumable upload).' },
      { status: 400 }
    );
  }
  if (!isAllowedMime(file.type)) {
    return NextResponse.json(
      { error: 'Unsupported file type. Allowed: PDF, JPG, PNG, WebP, MP4, WebM, MOV, TXT, CSV, DOCX, XLSX.' },
      { status: 400 }
    );
  }

  // Verify caller can read the space and has write role (owner/admin/member)
  const { data: space } = await client.from('spaces').select('id, owner_id, name, kind').eq('id', spaceId).maybeSingle();
  if (!space) return NextResponse.json({ error: 'Space unavailable.' }, { status: 404 });

  if (space.owner_id !== user.id) {
    const { data: mem } = await client
      .from('space_members')
      .select('role, status')
      .eq('space_id', space.id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mem || mem.status !== 'active' || (mem.role !== 'admin' && mem.role !== 'member')) {
      return NextResponse.json({ error: 'You do not have permission to upload files here.' }, { status: 403 });
    }
  }

  const proof = await getBrokerUnlockProof(client, user.id);
  if (!proof || !await canAccessSpace(client, spaceId, true)) {
    return NextResponse.json({ error: 'Space locked or upload not permitted.' }, { status: 403 });
  }
  const admin = getBrokerAdminClient();
  if (!admin) return NextResponse.json({ error: 'Server broker unavailable.' }, { status: 503 });

  // Narrow server-only owner-token broker (never exposes owner token to caller!)
  const broker = await brokerOwnerAccessToken(space.owner_id);
  if (!broker) {
    return NextResponse.json(
      { error: 'Owner Google Drive connection or server broker key (SUPABASE_SERVICE_ROLE_KEY) is not available.' },
      { status: 503 }
    );
  }

  try {
    // Resolve registered folder bundle (or provision once safely)
    let { data: folderRow } = await client
      .from('space_drive_folders')
      .select('*')
      .eq('space_id', space.id)
      .maybeSingle();

    if (!folderRow) {
      const rootFolderId = await ensureSpacesRootFolder(broker.accessToken, broker.rootFolderId);
      const bundle = await provisionSpaceFolderBundle(
        broker.accessToken,
        rootFolderId,
        space.name,
        space.kind as 'personal' | 'shared',
        space.id
      );
      folderRow = { ...bundle, space_id: space.id, owner_id: space.owner_id };
    }

    const subKey = subfolderKeyForCategory(categoryRaw);
    const targetFolderId =
      (subKey === 'receipts' ? folderRow.receipts_folder_id :
       subKey === 'documents' ? folderRow.documents_folder_id :
       subKey === 'photos' ? folderRow.photos_folder_id :
       subKey === 'videos' ? folderRow.videos_folder_id :
       folderRow.other_folder_id) || folderRow.space_folder_id;

    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const safeName = sanitizeFilename(file.name);
    const driveFileId = await uploadBytesToDrive(broker.accessToken, safeName, file.type, targetFolderId, bytes);

    const category = (FILE_CATEGORIES as readonly string[]).includes(categoryRaw) ? categoryRaw : 'Document';
    const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(expiryRaw) ? expiryRaw : null;

    const { data: registeredId, error: regErr } = await admin.rpc('srv_register_verified_file', {
      ...proof,
      p_actor_id: user.id,
      p_space_id: space.id,
      p_drive_file_id: driveFileId,
      p_folder_id: targetFolderId,
      p_name: safeName,
      p_mime_type: file.type,
      p_size_bytes: bytes.length,
      p_sha256: sha256,
      p_category: category,
      p_expiry_date: expiryDate,
      p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
    });
    if (regErr) {
      // Definite database rejection: compensate for the external upload.
      // On an ambiguous network failure retain the file rather than risk
      // deleting a file for which the database commit actually succeeded.
      if (/^[0-9A-Z]{5}$/.test(regErr.code || '')) await deleteDriveFile(broker.accessToken, driveFileId).catch(() => {});
      throw regErr;
    }
    if (registeredId !== driveFileId) await deleteDriveFile(broker.accessToken, driveFileId).catch(() => {});

    return NextResponse.json(
      { ok: true, redirect: `/spaces/${space.id}/files` },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Upload failed. Please check Drive connection and try again.' }, { status: 500 });
  }
}
