import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getConfig } from './lib/supabase/config';

export async function proxy(request: NextRequest) {
  const config = getConfig();
  let response = NextResponse.next({ request });
  if (config) {
    const supabase = createServerClient(config.url, config.key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values) {
          values.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          values.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, { ...options, httpOnly: true, sameSite: 'lax' })
          );
        },
      },
    });
    // Refresh and validate the session; pages/actions independently authorise.
    try { await supabase.auth.getClaims(); } catch { /* fail closed in page/action */ }
  }
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return response;
}
export const config = {
  matcher: ['/((?!_next/static|_next/image|rooms/|favicon.ico|icon-192.png|icon-512.png|manifest.webmanifest|sw.js).*)'],
};
