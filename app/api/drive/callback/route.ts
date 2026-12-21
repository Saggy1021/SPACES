import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import {
  encryptToken,
  ensureDriveFolder,
  exchangeDriveCode,
  getDriveConfig,
  verifyDriveState,
} from '@/lib/drive';

export async function GET(request: NextRequest) {
  let origin: string;
  try { origin = getAppOrigin(); }
  catch { return new NextResponse('APP_URL not configured', { status: 500 }); }

  const cfg = getDriveConfig();
  if (!cfg) {
    return NextResponse.redirect(`${origin}/account?drive=unconfigured`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state') || '';
  if (!code || !state) {
    return NextResponse.redirect(`${origin}/account?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user || !verifyDriveState(state, user.id, cfg.key)) {
    return NextResponse.redirect(`${origin}/account?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  try {
    const tokens = await exchangeDriveCode(cfg, code);
    if (!tokens.refresh_token) {
      return NextResponse.redirect(`${origin}/account?drive=no-refresh`, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }
    const rootFolderId = await ensureDriveFolder(tokens.access_token, 'Spaces_Vault_Root');
    const enc = encryptToken(tokens.refresh_token, cfg.key);
    const { error } = await client.rpc('save_own_drive_connection', {
      p_account_email: user.email || '',
      p_root_folder_id: rootFolderId,
      p_refresh_token_enc: enc,
    });
    if (error) throw error;
    return NextResponse.redirect(`${origin}/account?drive=connected`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return NextResponse.redirect(`${origin}/account?drive=error`, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}
