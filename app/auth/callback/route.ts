import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';

export async function GET(request: NextRequest) {
  let origin: string;
  try { origin = getAppOrigin(); }
  catch { return new Response('APP_URL is not configured correctly.', { status: 500 }); }
  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(origin + '/', { headers: { 'Cache-Control': 'private, no-store' } });
    } catch { /* safe error only */ }
  }
  return NextResponse.redirect(origin + '/?error=sign-in', { headers: { 'Cache-Control': 'private, no-store' } });
}
