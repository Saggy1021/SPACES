import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import { isUUID } from '@/lib/spaces';
import { decryptToken, deleteDriveFile, getDriveConfig, refreshDriveAccessToken } from '@/lib/drive';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await params;
  const origin = getAppOrigin();
  const form = await request.formData();
  const spaceId = String(form.get('space_id') ?? '').trim();
  if (!isUUID(fileId) || !isUUID(spaceId)) {
    return NextResponse.redirect(`${origin}/`, { status: 303 });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return NextResponse.redirect(`${origin}/`, { status: 303 });

  const { data: file } = await client
    .from('files')
    .select('id, drive_file_id, drive_owner_id')
    .eq('id', fileId)
    .eq('space_id', spaceId)
    .maybeSingle();

  if (!file) return NextResponse.redirect(`${origin}/spaces/${spaceId}/files`, { status: 303 });

  const { data: deletedDriveId, error } = await client.rpc('delete_file_record', {
    p_id: fileId,
    p_space_id: spaceId,
  });

  if (!error && deletedDriveId && file.drive_owner_id === user.id) {
    const cfg = getDriveConfig();
    if (cfg) {
      try {
        const { data: tokenRows } = await client.rpc('get_own_drive_token_enc');
        const tokenRow = (tokenRows as { refresh_token_enc: string }[])?.[0];
        if (tokenRow?.refresh_token_enc) {
          const accessToken = await refreshDriveAccessToken(cfg, decryptToken(tokenRow.refresh_token_enc, cfg.key));
          await deleteDriveFile(accessToken, String(deletedDriveId));
        }
      } catch {
        // Metadata already removed safely; ignore external Drive deletion error
      }
    }
  }

  return NextResponse.redirect(`${origin}/spaces/${spaceId}/files`, {
    status: 303,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
