import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { sanitizeFilename } from '@/lib/files';
import {
  decryptToken,
  downloadBytesFromDrive,
  getDriveConfig,
  refreshDriveAccessToken,
} from '@/lib/drive';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await params;
  const spaceId = request.nextUrl.searchParams.get('spaceId') || '';
  if (!isUUID(fileId) || !isUUID(spaceId)) {
    return new NextResponse('Invalid request.', { status: 400 });
  }

  const cfg = getDriveConfig();
  if (!cfg) return new NextResponse('Google Drive not configured.', { status: 503 });

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return new NextResponse('Unauthorized', { status: 401 });

  const { data: file } = await client
    .from('files')
    .select('*')
    .eq('id', fileId)
    .eq('space_id', spaceId)
    .maybeSingle();
  if (!file) return new NextResponse('File unavailable.', { status: 404 });

  if (file.drive_owner_id !== user.id) {
    return new NextResponse('Cross-member Drive download brokering is not enabled yet.', { status: 403 });
  }

  const { data: tokenRows } = await client.rpc('get_own_drive_token_enc');
  const tokenRow = (tokenRows as { refresh_token_enc: string }[])?.[0];
  if (!tokenRow?.refresh_token_enc) {
    return new NextResponse('Google Drive not connected.', { status: 400 });
  }

  try {
    const refreshToken = decryptToken(tokenRow.refresh_token_enc, cfg.key);
    const accessToken = await refreshDriveAccessToken(cfg, refreshToken);
    const bytes = await downloadBytesFromDrive(accessToken, file.drive_file_id);
    const safeName = sanitizeFilename(file.name);

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': file.mime_type,
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new NextResponse('Could not download file from Google Drive.', { status: 502 });
  }
}
