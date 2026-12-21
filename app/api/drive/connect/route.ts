import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { buildDriveAuthUrl, getDriveConfig } from '@/lib/drive';

export async function GET() {
  const cfg = getDriveConfig();
  if (!cfg) {
    return NextResponse.json(
      { error: 'Google Drive OAuth is not configured on this server yet.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const client = await createClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.redirect(buildDriveAuthUrl(cfg, user.id), {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
