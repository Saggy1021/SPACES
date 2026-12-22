import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { canAccessSpace, getBrokerUnlockProof } from '@/lib/personal-access';
import { subfolderKeyForCategory } from '@/lib/files';
import { deleteDriveFile, downloadBytesFromDrive, uploadBytesToDrive } from '@/lib/drive';
import {
  brokerOwnerAccessToken,
  getBrokerAdminClient,
  ensureSpacesRootFolder,
  provisionSpaceFolderBundle,
} from '@/lib/drive-broker';

/**
 * Cross-owner safe file Copy / Move endpoint.
 * Copy creates an independent file in the destination OWNER's Google Drive.
 * Move deletes source ONLY after destination upload + SHA-256 verification succeed.
 */
export async function POST(request: NextRequest) {
  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    fileId?: string;
    sourceSpaceId?: string;
    destSpaceId?: string;
    mode?: string;
    confirmPrivacy?: boolean;
    idempotencyKey?: string;
  } | null;

  const fileId = String(body?.fileId || '');
  const sourceSpaceId = String(body?.sourceSpaceId || '');
  const destSpaceId = String(body?.destSpaceId || '');
  const mode = body?.mode === 'move' ? 'move' : 'copy';
  const idempotencyKey = String(body?.idempotencyKey || '');

  if (!isUUID(fileId) || !isUUID(sourceSpaceId) || !isUUID(destSpaceId) || sourceSpaceId === destSpaceId) {
    return NextResponse.json({ error: 'Invalid transfer request.' }, { status: 400 });
  }
  if (!body?.confirmPrivacy) {
    return NextResponse.json({ error: 'Privacy confirmation is required.' }, { status: 400 });
  }
  if (idempotencyKey.length < 8) {
    return NextResponse.json({ error: 'Missing idempotency token.' }, { status: 400 });
  }

  // Verify source read permission via RLS
  const { data: srcFile } = await client
    .from('files')
    .select('*')
    .eq('id', fileId)
    .eq('space_id', sourceSpaceId)
    .maybeSingle();
  if (!srcFile) return NextResponse.json({ error: 'Source file unavailable.' }, { status: 404 });

  // Verify destination write permission
  const { data: destSpace } = await client
    .from('spaces')
    .select('id, owner_id, name, kind')
    .eq('id', destSpaceId)
    .maybeSingle();
  if (!destSpace) return NextResponse.json({ error: 'Destination space unavailable.' }, { status: 404 });

  if (destSpace.owner_id !== user.id) {
    const { data: mem } = await client
      .from('space_members')
      .select('role, status')
      .eq('space_id', destSpace.id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!mem || mem.status !== 'active' || (mem.role !== 'admin' && mem.role !== 'member')) {
      return NextResponse.json({ error: 'No write permission in destination space.' }, { status: 403 });
    }
  }

  if (mode === 'move' && srcFile.uploaded_by !== user.id && srcFile.drive_owner_id !== user.id) {
    const { data: manager } = await client.from('space_members').select('role,status')
      .eq('space_id', sourceSpaceId).eq('user_id', user.id).maybeSingle();
    if (manager?.role !== 'admin' || manager.status !== 'active')
      return NextResponse.json({ error: 'Only the uploader or room manager can move this file.' }, { status: 403 });
  }
  const proof = await getBrokerUnlockProof(client, user.id);
  if (!proof || !await canAccessSpace(client, sourceSpaceId, mode === 'move')
      || !await canAccessSpace(client, destSpaceId, true)) {
    return NextResponse.json({ error: 'Source or destination locked, or transfer not permitted.' }, { status: 403 });
  }
  const admin = getBrokerAdminClient();
  if (!admin) return NextResponse.json({ error: 'Server broker unavailable.' }, { status: 503 });
  const srcBroker = await brokerOwnerAccessToken(srcFile.drive_owner_id);
  const destBroker = await brokerOwnerAccessToken(destSpace.owner_id);
  if (!srcBroker || !destBroker) {
    return NextResponse.json({ error: 'Source or destination owner Google Drive broker unavailable.' }, { status: 503 });
  }

  try {
    const raw = await downloadBytesFromDrive(srcBroker.accessToken, srcFile.drive_file_id);
    const bytes = Buffer.from(raw);
    const sha256 = createHash('sha256').update(bytes).digest('hex');

    if (srcFile.sha256 && sha256 !== srcFile.sha256) {
      return NextResponse.json({ error: 'Source file integrity check failed (SHA-256 mismatch).' }, { status: 502 });
    }

    let { data: folderRow } = await client
      .from('space_drive_folders')
      .select('*')
      .eq('space_id', destSpace.id)
      .maybeSingle();
    if (!folderRow) {
      const rootFolderId = await ensureSpacesRootFolder(destBroker.accessToken, destBroker.rootFolderId);
      const bundle = await provisionSpaceFolderBundle(
        destBroker.accessToken,
        rootFolderId,
        destSpace.name,
        destSpace.kind as 'personal' | 'shared',
        destSpace.id
      );
      folderRow = { ...bundle };
    }

    const subKey = subfolderKeyForCategory(srcFile.category);
    const targetFolderId =
      (subKey === 'receipts' ? folderRow.receipts_folder_id :
       subKey === 'documents' ? folderRow.documents_folder_id :
       subKey === 'photos' ? folderRow.photos_folder_id :
       subKey === 'videos' ? folderRow.videos_folder_id :
       folderRow.other_folder_id) || folderRow.space_folder_id;

    // Independent copy in destination owner's Drive
    const newDriveId = await uploadBytesToDrive(
      destBroker.accessToken,
      srcFile.name,
      srcFile.mime_type,
      targetFolderId,
      bytes
    );

    // Verify the actual destination bytes, not only the original.
    try {
      const copied = await downloadBytesFromDrive(destBroker.accessToken, newDriveId);
      if (createHash('sha256').update(Buffer.from(copied)).digest('hex') !== sha256) throw new Error('Copy integrity mismatch');
      if (!await canAccessSpace(client, sourceSpaceId, mode === 'move') || !await canAccessSpace(client, destSpaceId, true))
        throw new Error('Space access changed');
    } catch (error) {
      await deleteDriveFile(destBroker.accessToken, newDriveId).catch(() => {});
      throw error;
    }
    const { data: registeredId, error: regErr } = await admin.rpc('srv_register_verified_file', {
      ...proof,
      p_actor_id: user.id,
      p_space_id: destSpace.id,
      p_drive_file_id: newDriveId,
      p_folder_id: targetFolderId,
      p_name: srcFile.name,
      p_mime_type: srcFile.mime_type,
      p_size_bytes: bytes.length,
      p_sha256: sha256,
      p_category: srcFile.category,
      p_expiry_date: srcFile.expiry_date,
      p_idempotency_key: idempotencyKey,
      p_source_file_id: srcFile.id,
      p_move: mode === 'move',
    });
    if (regErr) {
      if (/^[0-9A-Z]{5}$/.test(regErr.code || '')) await deleteDriveFile(destBroker.accessToken, newDriveId).catch(() => {});
      throw regErr;
    }

    if (registeredId !== newDriveId) {
      await deleteDriveFile(destBroker.accessToken, newDriveId).catch(() => {});
      // A retry may reference an already registered file. Verify that exact
      // file too before a Move removes the original.
      try {
        if (typeof registeredId !== 'string' || !registeredId) throw new Error('Missing registered file');
        const existing = await downloadBytesFromDrive(destBroker.accessToken, registeredId);
        if (createHash('sha256').update(Buffer.from(existing)).digest('hex') !== sha256)
          throw new Error('Registered copy integrity mismatch');
      } catch {
        return NextResponse.json({ error: 'Previously registered copy could not be verified. The original was preserved.' }, { status: 409 });
      }
    }

    // Delete original ONLY after verified destination creation & registration
    if (mode === 'move') {
      const { data: deletedId, error: delErr } = await client.rpc('delete_file_record', {
        p_id: srcFile.id,
        p_space_id: sourceSpaceId,
      });
      if (delErr || !deletedId) return NextResponse.json({ error: 'Copy saved, but the original could not be removed. Check both rooms.' }, { status: 409 });
      try { await deleteDriveFile(srcBroker.accessToken, String(deletedId)); }
      catch { return NextResponse.json({ error: 'Copy saved and original removed from Spaces; Drive deletion failed. Check the original Drive folder.' }, { status: 502 }); }
    }

    return NextResponse.json(
      { ok: true, redirect: `/spaces/${destSpace.id}/files` },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'File transfer failed safely; source file was preserved.' }, { status: 500 });
  }
}
