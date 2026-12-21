import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    deviceLabel?: string;
  } | null;

  const endpoint = String(body?.endpoint || '').trim();
  const p256dh = String(body?.keys?.p256dh || '').trim();
  const auth = String(body?.keys?.auth || '').trim();
  const deviceLabel = String(body?.deviceLabel || 'Phone / Browser').slice(0, 80);

  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    return NextResponse.json({ error: 'Invalid push subscription.' }, { status: 400 });
  }

  const { error } = await client.rpc('save_push_subscription', {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth_secret: auth,
    p_device_label: deviceLabel,
  });
  if (error) {
    return NextResponse.json({ error: 'Could not save subscription. Run migration 006_notifications.sql first.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
