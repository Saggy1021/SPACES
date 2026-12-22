import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 10C: automatic budget alert trigger + atomic create_recurring_expense_with_splits', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const outsider = '44444444-4444-4444-8444-444444444444';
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
    await db.query("insert into auth.users values ($1,'alice@test.local','{\"full_name\":\"Alice\"}')", [alice]);
    await db.query("insert into auth.users values ($1,'bob@test.local','{\"full_name\":\"Bob\"}')", [bob]);
    await db.query("insert into auth.users values ($1,'outsider@test.local','{\"full_name\":\"Outsider\"}')", [outsider]);

    for (const file of [
      '001_foundation.sql',
      '002_expenses.sql',
      '003_files.sql',
      '004_drive_sharing.sql',
      '005_notes_calendar.sql',
      '006_notifications.sql',
      '007_members_invitations.sql',
      '008_receipt_scanner.sql',
      '009_recurring_expenses.sql',
      '010_advanced_splits.sql',
      '011_atomic_splits.sql',
      '012_split_integrity.sql',
      '013_atomic_update_and_recurring.sql',
      '014_recurring_integrity.sql',
      '015_recurring_ui_and_skip_guard.sql',
      '016_category_budgets.sql',
      '017_push_recurring_budget_fixes.sql',
      '018_auto_budget_alerts_and_atomic_recurring.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);

    await t.test('creating an expense automatically triggers 80% budget alert + push job', async () => {
      await login(alice);
      await db.query("select public.upsert_category_budget($1,'Groceries','2026-12',10000)", [sharedHome]);
      await db.query(
        "select public.create_expense($1,'expense','Auto Trigger Test','','Groceries','',8500,'2026-12-15',$2,$3,'auto-bgt-1') as id",
        [sharedHome, alice, [alice]]
      );

      // No manual call to evaluate_budget_alerts — trigger already fired!
      await admin();
      const alerts = (await db.query("select threshold_pct from public.budget_alert_events where space_id=$1", [sharedHome])).rows;
      assert.deepEqual(alerts.map(a => a.threshold_pct), [80]);

      const pushJobs = (await db.query("select channel, status from public.notification_jobs where space_id=$1", [sharedHome])).rows;
      assert.equal(pushJobs.length, 1);
      assert.equal(pushJobs[0].channel, 'push');
      assert.equal(pushJobs[0].status, 'pending');
    });

    await t.test('create_recurring_expense_with_splits is atomic and rejects outsiders', async () => {
      await login(alice);
      const before = (await db.query('select count(*)::int as c from public.recurring_expenses where space_id=$1', [sharedHome])).rows[0].c;
      await assert.rejects(
        db.query(
          "select public.create_recurring_expense_with_splits($1,'Bad','','Rent','Bills','','',10000,$2,'percentage',$3::jsonb,'monthly',null,'2026-12-01',null,1,false,false,null)",
          [
            sharedHome, alice,
            JSON.stringify([{ user_id: alice, input_value: 50 }, { user_id: outsider, input_value: 50 }])
          ]
        ),
        /not active members/i
      );
      const after = (await db.query('select count(*)::int as c from public.recurring_expenses where space_id=$1', [sharedHome])).rows[0].c;
      assert.equal(after, before);
    });
  } finally {
    await db.close();
  }
});
