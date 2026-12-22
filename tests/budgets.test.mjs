import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 10: category budgets, overrides, copy month, alerts & RLS', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const viewer = '33333333-3333-4333-8333-333333333333';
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
    await db.query("insert into auth.users values ($1,'viewer@test.local','{\"full_name\":\"Viewer\"}')", [viewer]);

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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    await t.test('owner creates default and month override budgets; copies to next month', async () => {
      await login(alice);
      await db.query("select public.upsert_category_budget($1,'Groceries','default',500000)", [sharedHome]);
      await db.query("select public.upsert_category_budget($1,'Groceries','2026-11',600000)", [sharedHome]);
      const copied = (await db.query("select public.copy_budgets_from_month($1,'2026-11','2026-12') as c", [sharedHome])).rows[0].c;
      assert.equal(copied, 1);

      // Personal Space budget stays strictly private
      await db.query("select public.upsert_category_budget($1,'Shopping','default',200000)", [personalA]);
      await login(bob);
      const bobPersonal = (await db.query('select * from public.category_budgets where space_id=$1', [personalA])).rows;
      assert.equal(bobPersonal.length, 0);
    });

    await t.test('members and viewers cannot mutate budgets', async () => {
      await login(bob);
      await assert.rejects(
        db.query("select public.upsert_category_budget($1,'Groceries','2026-12',100)", [sharedHome]),
        /owner or an admin/i
      );
      await login(viewer);
      await assert.rejects(
        db.query("select public.upsert_category_budget($1,'Groceries','2026-12',100)", [sharedHome]),
        /owner or an admin/i
      );
    });

    await t.test('budget_alert_events prevents duplicate threshold alerts', async () => {
      await admin();
      await db.query(
        "insert into public.budget_alert_events(space_id,category,month_key,threshold_pct) values($1,'Groceries','2026-12',80)",
        [sharedHome]
      );
      await assert.rejects(
        db.query(
          "insert into public.budget_alert_events(space_id,category,month_key,threshold_pct) values($1,'Groceries','2026-12',80)",
          [sharedHome]
        ),
        /duplicate key/i
      );
    });
  } finally {
    await db.close();
  }
});
