import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { sanitizeFilename } from '@/lib/files';
import { downloadBytesFromDrive } from '@/lib/drive';
import { brokerOwnerAccessToken } from '@/lib/drive-broker';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await params;
  const spaceId = request.nextUrl.searchParams.get('spaceId') || '';
  if (!isUUID(fileId) || !isUUID(spaceId)) {
    return new NextResponse('Invalid request.', { status: 400 });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return new NextResponse('Unauthorized', { status: 401 });

  // RLS verifies caller is an active member/owner of this exact space
  const { data: file } = await client
    .from('files')
    .select('*')
    .eq('id', fileId)
    .eq('space_id', spaceId)
    .maybeSingle();
  if (!file) return new NextResponse('File unavailable.', { status: 404 });

  // Broker fetches space owner's token strictly server-side (never sent to client)
  const broker = await brokerOwnerAccessToken(file.drive_owner_id);
  if (!broker) {
    return new NextResponse('Space owner Drive connection or server broker is unavailable.', { status: 503 });
  }

  try {
    const bytes = await downloadBytesFromDrive(broker.accessToken, file.drive_file_id);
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
