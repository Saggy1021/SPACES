import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getConfig } from '@/lib/supabase/config';
import { formatNotificationPreview } from '@/lib/notifications';
import { advanceRecurringDate, type RecurrenceFrequency } from '@/lib/recurring';
import { isWebPushConfigured, sendWebPush } from '@/lib/web-push';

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
      if (!isWebPushConfigured()) {
        await admin.from('notification_jobs').update({ status: 'skipped', last_error: 'VAPID keys not set in server env' }).eq('id', job.id);
        skipped++;
        continue;
      }
      const { data: subs, error: subErr } = await admin.rpc('srv_get_push_subscriptions', {
        p_user_id: job.user_id,
      });

      if (subErr) {
        await admin.from('notification_jobs').update({ status: 'failed', last_error: 'Subscription lookup failed' }).eq('id', job.id);
        failed++;
        continue;
      }

      if (!subs || subs.length === 0) {
        await admin.from('notification_jobs').update({ status: 'skipped', last_error: 'No active push subscriptions' }).eq('id', job.id);
        skipped++;
        continue;
      }

      const linkPath = !job.space_id
        ? '/notifications'
        : job.source_kind === 'expiry'
          ? `/spaces/${job.space_id}/files/expiries`
          : typeof job.idempotency_key === 'string' && job.idempotency_key.startsWith('budget-')
            ? `/spaces/${job.space_id}/budgets`
            : `/spaces/${job.space_id}/notes`;

      let deliveredAny = false;
      for (const sub of subs) {
        const res = await sendWebPush(
          {
            id: String(sub.id),
            endpoint: String(sub.endpoint),
            p256dh: String(sub.p256dh),
            auth: String(sub.auth_secret),
          },
          {
            title: preview.title,
            body: preview.body,
            url: linkPath,
            tag: `spaces-job-${job.id}`,
          }
        );
        if (res.ok) {
          deliveredAny = true;
        } else if (res.expired) {
          await admin.rpc('srv_delete_push_subscription', { p_subscription_id: sub.id });
        }
      }

      if (deliveredAny) {
        await admin.from('notification_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', job.id);
        sent++;
      } else {
        await admin.from('notification_jobs').update({ status: 'failed', last_error: 'Push delivery failed for all devices' }).eq('id', job.id);
        failed++;
      }
    }
  }

  // Process due recurring schedules where auto_record = true
  const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const { data: dueRecurring } = await admin
    .from('recurring_expenses')
    .select('*')
    .eq('status', 'active')
    .eq('auto_record', true)
    .lte('next_due_date', todayIst)
    .order('next_due_date', { ascending: true })
    .limit(50);

  let recRecorded = 0;
  let recFlagged = 0;
  let recSkipped = 0;

  for (const rec of dueRecurring || []) {
    // Load space owner & active members once per schedule
    const { data: space } = await admin
      .from('spaces')
      .select('id, owner_id, kind, currency')
      .eq('id', rec.space_id)
      .maybeSingle();
    if (!space) {
      recSkipped++;
      continue;
    }

    const activeIds = new Set<string>([space.owner_id]);
    if (space.kind === 'shared') {
      const { data: mems } = await admin
        .from('space_members')
        .select('user_id')
        .eq('space_id', rec.space_id)
        .eq('status', 'active');
      for (const m of mems || []) activeIds.add(String(m.user_id));
    }

    const participants: string[] = Array.isArray(rec.participant_ids) ? rec.participant_ids.map(String) : [];
    const required = [String(rec.paid_by), ...participants];
    const invalidParticipant = required.some(uid => !activeIds.has(uid));

    if (invalidParticipant || participants.length === 0) {
      await admin
        .from('recurring_expenses')
        .update({ status: 'needs_review', updated_at: new Date().toISOString() })
        .eq('id', rec.id);
      recFlagged++;
      continue;
    }

    let dueDate = String(rec.next_due_date);
    let emiCount = Number(rec.emi_recorded_installments ?? 0);
    let status = String(rec.status);
    let catchup = 0;

    while (status === 'active' && dueDate <= todayIst && catchup < 12) {
      catchup++;
      const { data: expId, error: rpcErr } = await admin.rpc('cron_record_recurring_occurrence', {
        p_recurring_id: rec.id,
        p_due_date: dueDate,
      });

      if (rpcErr || !expId) {
        if (!expId && !rpcErr) {
          recFlagged++;
        } else {
          recSkipped++;
        }
        break;
      }

      const recPreview = formatNotificationPreview('Recurring expense recorded', space.kind as 'personal' | 'shared', true);
      await admin.from('notifications').insert({
        user_id: rec.created_by,
        space_id: rec.space_id,
        kind: 'system',
        title: recPreview.title,
        body: recPreview.body,
        link_path: `/spaces/${rec.space_id}/expenses/recurring`,
      });

      recRecorded++;
      if (rec.is_emi) emiCount += 1;
      dueDate = advanceRecurringDate(dueDate, rec.frequency as RecurrenceFrequency, {
        anchorDay: rec.anchor_day,
        intervalDays: rec.interval_days,
      });
      if (rec.is_emi && rec.emi_total_installments && emiCount >= Number(rec.emi_total_installments)) {
        status = 'completed';
      } else if (rec.end_date && dueDate > String(rec.end_date)) {
        status = 'completed';
      }
    }
  }

  return NextResponse.json({
    processed: sent + skipped + failed,
    sent,
    skipped,
    failed,
    recurring: { recorded: recRecorded, flagged: recFlagged, skipped: recSkipped },
  });
}
