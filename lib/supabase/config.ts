export function getConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || url.includes('YOUR_PROJECT') || key.includes('YOUR_PUBLISHABLE')) return null;
  try {
    if (new URL(url).protocol !== 'https:') return null;
  } catch { return null; }
  // Reject common secret key formats. The server does not need a service key.
  if (key.startsWith('sb_secret_')) return null;
  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
      if (payload.role !== 'anon') return null;
    } catch { return null; }
  }
  return { url, key };
}
export function getAppOrigin() {
  const configured = process.env.APP_URL;
  if (!configured) throw new Error('APP_URL not configured');
  const url = new URL(configured);
  if (url.origin !== configured || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) {
    throw new Error('APP_URL must be an exact HTTPS origin or local localhost URL');
  }
  return url.origin;
}
