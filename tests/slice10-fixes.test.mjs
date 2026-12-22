import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 10B: push RPCs, recurring outsider rejection & budget threshold alerts', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);

    await t.test('srv_get_push_subscriptions returns auth_secret for server and is revoked from clients', async () => {
      await admin();
      await db.query(
        "insert into spaces_private.push_subscriptions(user_id, endpoint, p256dh, auth_secret) values($1,'https://fcm.googleapis.com/fcm/send/test','p256dh_val','auth_val')",
        [alice]
      );
      const rows = (await db.query('select * from public.srv_get_push_subscriptions($1)', [alice])).rows;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].auth_secret, 'auth_val');

      await login(alice);
      await assert.rejects(db.query('select * from public.srv_get_push_subscriptions($1)', [alice]), /permission denied/i);

      await admin();
      await db.query('select public.srv_delete_push_subscription($1)', [rows[0].id]);
      const after = (await db.query('select * from public.srv_get_push_subscriptions($1)', [alice])).rows;
      assert.equal(after.length, 0);
    });

    await t.test('update_recurring_expense_with_splits rejects outsider participant', async () => {
      await login(alice);
      const recId = (await db.query(
        "select public.create_recurring_expense($1,'Rent','','Rent','Bills','','',10000,$2,$3,'monthly',null,'2026-12-01',null,1,false,false,null) as id",
        [sharedHome, alice, [alice, bob]]
      )).rows[0].id;

      await assert.rejects(
        db.query(
          "select public.update_recurring_expense_with_splits($1,$2,'Rent','','Rent',10000,$3,$4,'percentage',$5::jsonb,'monthly',1,false)",
          [
            sharedHome, recId, alice, [alice, outsider],
            JSON.stringify([{ user_id: alice, input_value: 50 }, { user_id: outsider, input_value: 50 }])
          ]
        ),
        /not active members/i
      );
    });

    await t.test('evaluate_budget_alerts triggers 80% and 100% alerts idempotently', async () => {
      await login(alice);
      await db.query("select public.upsert_category_budget($1,'Groceries','2026-12',10000)", [sharedHome]);
      await db.query(
        "select public.create_expense($1,'expense','Big Mart','','Groceries','',8500,'2026-12-10',$2,$3,'bgt-key-1') as id",
        [sharedHome, alice, [alice]]
      );

      const first = (await db.query("select public.evaluate_budget_alerts($1,'2026-12') as c", [sharedHome])).rows[0].c;
      assert.equal(first, 1); // 80% crossed

      const second = (await db.query("select public.evaluate_budget_alerts($1,'2026-12') as c", [sharedHome])).rows[0].c;
      assert.equal(second, 0); // idempotent — no duplicate alert

      // Cross 100%
      await db.query(
        "select public.create_expense($1,'expense','More Mart','','Groceries','',2000,'2026-12-12',$2,$3,'bgt-key-2') as id",
        [sharedHome, alice, [alice]]
      );
      const third = (await db.query("select public.evaluate_budget_alerts($1,'2026-12') as c", [sharedHome])).rows[0].c;
      assert.equal(third, 1); // 100% crossed

      const alerts = (await db.query("select threshold_pct from public.budget_alert_events where space_id=$1 order by threshold_pct", [sharedHome])).rows;
      assert.deepEqual(alerts.map(a => a.threshold_pct), [80, 100]);
    });
  } finally {
    await db.close();
  }
});
