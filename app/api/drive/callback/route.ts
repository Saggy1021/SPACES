import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import {
  encryptToken,
  exchangeDriveCode,
  getDriveConfig,
  verifyDriveState,
} from '@/lib/drive';
import {
  ensureSpacesRootFolder,
  fetchDriveAccountEmail,
  provisionSpaceFolderBundle,
} from '@/lib/drive-broker';

export async function GET(request: NextRequest) {
  let origin: string;
  try { origin = getAppOrigin(); }
  catch { return new NextResponse('APP_URL not configured', { status: 500 }); }

  const cfg = getDriveConfig();
  if (!cfg) {
    return NextResponse.redirect(`${origin}/onboarding/drive?drive=unconfigured`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state') || '';
  if (!code || !state) {
    return NextResponse.redirect(`${origin}/onboarding/drive?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user || !verifyDriveState(state, user.id, cfg.key)) {
    console.error('[drive-callback] state_or_auth_invalid', { hasUser: Boolean(user), hasAuthErr: Boolean(authErr) });
    return NextResponse.redirect(`${origin}/onboarding/drive?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  try {
    const tokens = await exchangeDriveCode(cfg, code);
    if (!tokens.refresh_token) {
      return NextResponse.redirect(`${origin}/onboarding/drive?drive=no-refresh`, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }

    // Verify connected Drive belongs to the EXACT SAME Google identity
    const driveEmail = await fetchDriveAccountEmail(tokens.access_token);
    const spacesEmail = (user.email || '').trim().toLowerCase();
    if (!driveEmail || !spacesEmail || driveEmail !== spacesEmail) {
      return NextResponse.redirect(`${origin}/onboarding/drive?drive=identity-mismatch`, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }

    // Reuse/rename existing Spaces_Vault_Root -> Spaces (never deletes or duplicates)
    const { data: ownStatus } = await client.rpc('get_own_drive_status');
    const existingRootId = (ownStatus as { root_folder_id: string | null }[])?.[0]?.root_folder_id || null;
    const rootFolderId = await ensureSpacesRootFolder(tokens.access_token, existingRootId);

    const enc = encryptToken(tokens.refresh_token, cfg.key);
    const { error: saveErr } = await client.rpc('save_own_drive_connection', {
      p_account_email: driveEmail,
      p_root_folder_id: rootFolderId,
      p_refresh_token_enc: enc,
    });
    if (saveErr) throw saveErr;

    // Provision Personal Space + every owned space folder with all 5 subfolders
    const { data: ownedSpaces } = await client
      .from('spaces')
      .select('id, name, kind')
      .eq('owner_id', user.id);

    for (const s of ownedSpaces || []) {
      const bundle = await provisionSpaceFolderBundle(
        tokens.access_token,
        rootFolderId,
        s.name,
        s.kind as 'personal' | 'shared',
        s.id
      );
      await client.rpc('save_space_drive_folders', {
        p_space_id: s.id,
        p_space_folder_id: bundle.space_folder_id,
        p_receipts_folder_id: bundle.receipts_folder_id,
        p_documents_folder_id: bundle.documents_folder_id,
        p_photos_folder_id: bundle.photos_folder_id,
        p_videos_folder_id: bundle.videos_folder_id,
        p_other_folder_id: bundle.other_folder_id,
      });
    }

    return NextResponse.redirect(`${origin}/?drive=connected`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    console.error('[drive-callback] failed', err instanceof Error ? err.message : String(err));
    return NextResponse.redirect(`${origin}/onboarding/drive?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}
