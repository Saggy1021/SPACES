import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getConfig } from '@/lib/supabase/config';
import { formatNotificationPreview } from '@/lib/notifications';

/**
 * Background scheduler endpoint (call from Supabase Cron or Vercel Cron).
 * Requires Authorization: Bearer <CRON_SECRET>.
 * Re-checks active space membership before delivering any notification.
 */
export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization') || '';
  if (!cronSecret || auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const cfg = getConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !serviceKey) {
    return NextResponse.json({ error: 'Server broker credentials not configured.' }, { status: 503 });
  }

  const resendKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM_EMAIL;
  const admin = createClient(cfg.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nowIso = new Date().toISOString();
  const { data: dueJobs, error } = await admin
    .from('notification_jobs')
    .select('*')
    .eq('status', 'pending')
    .lte('scheduled_for', nowIso)
    .order('scheduled_for', { ascending: true })
    .limit(50);

  if (error) return NextResponse.json({ error: 'Could not query jobs.' }, { status: 500 });

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const job of dueJobs || []) {
    // Atomic claim check
    const { data: claimed } = await admin
      .from('notification_jobs')
      .update({ status: 'claimed', claimed_at: nowIso, attempts: (job.attempts || 0) + 1 })
      .eq('id', job.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (!claimed) continue;

    // Re-check active membership before sending any space notification
    let spaceKind: 'personal' | 'shared' = 'personal';
    if (job.space_id) {
      const { data: space } = await admin
        .from('spaces')
        .select('owner_id, kind')
        .eq('id', job.space_id)
        .maybeSingle();
      if (!space) {
        await admin.from('notification_jobs').update({ status: 'cancelled' }).eq('id', job.id);
        skipped++;
        continue;
      }
      spaceKind = space.kind as 'personal' | 'shared';
      if (space.owner_id !== job.user_id) {
        const { data: mem } = await admin
          .from('space_members')
          .select('status')
          .eq('space_id', job.space_id)
          .eq('user_id', job.user_id)
          .maybeSingle();
        if (!mem || mem.status !== 'active') {
          await admin.from('notification_jobs').update({ status: 'cancelled', last_error: 'Membership revoked' }).eq('id', job.id);
          skipped++;
          continue;
        }
      }
    }

    const preview = formatNotificationPreview('Reminder due', spaceKind, true);

    if (job.channel === 'email') {
      if (!resendKey || !resendFrom) {
        await admin.from('notification_jobs').update({ status: 'skipped', last_error: 'Resend not configured' }).eq('id', job.id);
        skipped++;
        continue;
      }
      const { data: userRes } = await admin.auth.admin.getUserById(job.user_id);
      const email = userRes?.user?.email;
      if (!email) {
        await admin.from('notification_jobs').update({ status: 'failed', last_error: 'No recipient email' }).eq('id', job.id);
        failed++;
        continue;
      }
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [email],
            subject: preview.title,
            text: preview.body,
          }),
        });
        if (!res.ok) throw new Error('Email provider rejected request');
        await admin.from('notification_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', job.id);
        sent++;
      } catch {
        await admin.from('notification_jobs').update({ status: 'failed', last_error: 'Email delivery failed' }).eq('id', job.id);
        failed++;
      }
    } else if (job.channel === 'in_app') {
      await admin.from('notifications').insert({
        user_id: job.user_id,
        space_id: job.space_id,
        kind: job.source_kind === 'test' ? 'system' : job.source_kind,
        title: preview.title,
        body: preview.body,
        link_path: job.space_id ? `/spaces/${job.space_id}/notes` : '/notifications',
      });
      await admin.from('notification_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', job.id);
      sent++;
    } else {
      // Push delivery requires VAPID web-push library setup (honestly skipped if absent)
      await admin.from('notification_jobs').update({ status: 'skipped', last_error: 'VAPID push sender not configured yet' }).eq('id', job.id);
      skipped++;
    }
  }

  return NextResponse.json({ processed: sent + skipped + failed, sent, skipped, failed });
}
