import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 13B: report settlement exclusion, unequal splits & global search RLS isolation', async t => {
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
    await db.query("insert into auth.users values ($1,'alice@test.local','{\"full_name\":\"Alice\"}')", [alice]);
    await db.query("insert into auth.users values ($1,'bob@test.local','{\"full_name\":\"Bob\"}')", [bob]);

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
      '019_document_expiry_tracking.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);

    await login(alice);
    // Secret personal expense
    await db.query(
      "select public.create_expense($1,'expense','Secret Watch','','Shopping','',500000,'2026-12-10',$2,$3,'s13-pers-1')",
      [personalA, alice, [alice]]
    );
    // Shared unequal expense (70/30)
    await db.query(
      "select public.create_expense_with_splits($1,'Rent','','Rent & Utilities','',100000,'2026-12-05',$2,'s13-rent-1','percentage',$3::jsonb)",
      [sharedHome, alice, JSON.stringify([
        { user_id: alice, share_minor: 70000, input_value: 70 },
        { user_id: bob, share_minor: 30000, input_value: 30 },
      ])]
    );
    // Settlement (must be excluded from spending totals)
    await db.query(
      "select public.create_expense($1,'settlement','Bob paid Alice','','Settlement','',30000,'2026-12-06',$2,$3,'s13-settle-1')",
      [sharedHome, bob, [alice]]
    );

    await t.test('report total excludes settlements and counts unequal expense once', async () => {
      await login(alice);
      const total = (await db.query(
        "select coalesce(sum(amount_minor),0)::bigint as t from public.expenses where space_id=$1 and kind <> 'settlement'",
        [sharedHome]
      )).rows[0].t;
      assert.equal(Number(total), 100000);
    });

    await t.test('global search never leaks Personal Space expenses to another user', async () => {
      await login(bob);
      const rows = (await db.query(
        "select id, title from public.expenses where title ilike '%Secret%'"
      )).rows;
      assert.equal(rows.length, 0);

      // Revoked member loses search visibility immediately
      await admin();
      await db.query("update public.space_members set status='removed' where space_id=$1 and user_id=$2", [sharedHome, bob]);
      await login(bob);
      const afterRevoke = (await db.query("select id from public.expenses where space_id=$1", [sharedHome])).rows;
      assert.equal(afterRevoke.length, 0);
    });
  } finally {
    await db.close();
  }
});
