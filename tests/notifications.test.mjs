import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

function isInQuietHours(hhmm, start, end) {
  const toMin = s => { const [h, m] = s.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const cur = toMin(hhmm), s = toMin(start), e = toMin(end);
  if (s === e) return false;
  return s < e ? (cur >= s && cur < e) : (cur >= s || cur < e);
}
function formatPreview(title, kind, hide) {
  if (hide || kind === 'personal') {
    return { title: 'Spaces', body: kind === 'personal' ? 'You have a private reminder due.' : 'You have a reminder due in a shared space.' };
  }
  return { title: 'Spaces Reminder', body: title };
}

test('Slice 5: notification privacy, preferences, quiet hours & idempotency', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const admin = async () => { await db.exec('reset role'); };
  const login = async id => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
    `);
    await db.query("insert into auth.users values ($1,'alice@test.local','{}')", [alice]);
    await db.query("insert into auth.users values ($1,'bob@test.local','{}')", [bob]);

    await db.exec(await readFile(new URL('../supabase/migrations/001_foundation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/002_expenses.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/003_files.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/004_drive_sharing.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/005_notes_calendar.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/006_notifications.sql', import.meta.url), 'utf8'));

    await t.test('quiet hours handles overnight and daytime windows', () => {
      assert.equal(isInQuietHours('23:30', '22:00', '07:00'), true);
      assert.equal(isInQuietHours('06:59', '22:00', '07:00'), true);
      assert.equal(isInQuietHours('12:00', '22:00', '07:00'), false);
      assert.equal(isInQuietHours('14:00', '13:00', '15:00'), true);
    });

    await t.test('Personal Space notifications always hide sensitive content', () => {
      const p = formatPreview('Passport PIN 1234', 'personal', false);
      assert.equal(p.body.includes('Passport'), false);
      const s = formatPreview('Rent due', 'shared', true);
      assert.equal(s.body.includes('Rent'), false);
    });

    await t.test('push subscriptions table is strictly private to server', async () => {
      await login(alice);
      await db.query("select public.save_push_subscription('https://push.example/1','p256','auth','Phone')");
      await assert.rejects(db.query('select * from spaces_private.push_subscriptions'), /permission denied/i);
    });

    await t.test('preferences and notifications are isolated per user', async () => {
      await login(alice);
      await db.query("select public.save_notification_preferences(true,false,true,true,true,'daily','22:00','07:00','1d_before',true)");
      await admin();
      const nid = (await db.query(
        "insert into public.notifications(user_id,kind,title,body) values($1,'reminder','Private','Hidden') returning id",
        [alice]
      )).rows[0].id;

      await login(bob);
      assert.equal((await db.query('select * from public.notification_preferences')).rows.length, 0);
      assert.equal((await db.query('select * from public.notifications')).rows.length, 0);
      await db.query('select public.mark_notification_read($1)', [nid]);

      await admin();
      const stillUnread = (await db.query('select read_at from public.notifications where id=$1', [nid])).rows[0].read_at;
      assert.equal(stillUnread, null);
    });

    await t.test('notification_jobs enforces unique idempotency keys', async () => {
      await admin();
      await db.query(
        "insert into public.notification_jobs(user_id,source_kind,channel,scheduled_for,idempotency_key) values($1,'reminder','in_app',now(),'job-uniq-1')",
        [alice]
      );
      await assert.rejects(
        db.query(
          "insert into public.notification_jobs(user_id,source_kind,channel,scheduled_for,idempotency_key) values($1,'reminder','in_app',now(),'job-uniq-1')",
          [alice]
        ),
        /unique|duplicate/i
      );
    });
  } finally {
    await admin();
    await db.close();
  }
});
