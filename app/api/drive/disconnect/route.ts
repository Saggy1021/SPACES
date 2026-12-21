import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';

export async function POST() {
  const origin = getAppOrigin();
  const client = await createClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) {
    return NextResponse.redirect(`${origin}/`, { status: 303 });
  }
  await client.rpc('disconnect_own_drive');
  return NextResponse.redirect(`${origin}/account?drive=disconnected`, {
    status: 303,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
