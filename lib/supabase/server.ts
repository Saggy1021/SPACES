import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getConfig } from './config';

export async function createClient() {
  const config = getConfig();
  if (!config) throw new Error('Supabase is not configured');
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        // Server Components cannot set cookies. Proxy refreshes them.
        try {
          values.forEach(({ name, value, options }) =>
            jar.set(name, value, { ...options, httpOnly: true, sameSite: 'lax' })
          );
        } catch {
          // Refresh handled in proxy. Actions and route handlers can write.
        }
      },
    },
  });
}
