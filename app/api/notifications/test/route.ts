import { NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getConfig } from '@/lib/supabase/config';
import { isWebPushConfigured, sendWebPush } from '@/lib/web-push';

/**
 * Sends a real server-to-device Web Push test notification to the signed-in user's
 * registered push subscriptions. Never returns private keys or credentials.
 */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'VAPID keys are not configured on the server yet.' },
      { status: 503 }
    );
  }

  const cfg = getConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !serviceKey) {
    return NextResponse.json({ ok: false, error: 'Server credentials not configured.' }, { status: 503 });
  }

  const admin = createServiceClient(cfg.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: subs, error: subErr } = await admin.rpc('srv_get_push_subscriptions', {
    p_user_id: user.id,
  });

  if (subErr) {
    return NextResponse.json(
      { ok: false, error: 'Could not query push subscriptions.' },
      { status: 500 }
    );
  }

  if (!subs || subs.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'No registered phone/browser push subscription found for this account.' },
      { status: 404 }
    );
  }

  let sent = 0;
  let removed = 0;
  let failed = 0;

  for (const sub of subs) {
    const res = await sendWebPush(
      {
        id: String(sub.id),
        endpoint: String(sub.endpoint),
        p256dh: String(sub.p256dh),
        auth: String(sub.auth_secret),
      },
      {
        title: 'Spaces — Test Notification',
        body: 'Server-to-device Web Push delivery is working.',
        url: '/notifications',
        tag: `spaces-test-${Date.now()}`,
      }
    );
    if (res.ok) {
      sent++;
    } else if (res.expired) {
      await admin.rpc('srv_delete_push_subscription', { p_subscription_id: sub.id });
      removed++;
    } else {
      failed++;
    }
  }

  return NextResponse.json({ ok: sent > 0, sent, removed, failed });
}
