import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import { isUUID } from '@/lib/spaces';
import { deleteDriveFile } from '@/lib/drive';
import { brokerOwnerAccessToken } from '@/lib/drive-broker';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await params;
  const origin = getAppOrigin();
  const form = await request.formData();
  const spaceId = String(form.get('space_id') ?? '').trim();
  if (!isUUID(fileId) || !isUUID(spaceId)) return NextResponse.redirect(`${origin}/`, { status: 303 });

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

  if (!error && deletedDriveId) {
    try {
      const broker = await brokerOwnerAccessToken(file.drive_owner_id);
      if (broker) {
        await deleteDriveFile(broker.accessToken, String(deletedDriveId));
      }
    } catch {
      // Metadata already removed safely; ignore external Drive deletion error
    }
  }

  return NextResponse.redirect(`${origin}/spaces/${spaceId}/files`, {
    status: 303,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
