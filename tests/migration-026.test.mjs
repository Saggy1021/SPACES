import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateUnlockToken, hashLockSecret } from '../lib/lock.ts';

test('Migration 026: find_duplicate_expenses lock guard, srv_register_file Personal Space & reminder rebuild', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const admin = async () => { await db.exec('reset role'); };
  const login = async (id, unlockHeader = null) => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.query(
      "select set_config('request.headers',$1,false)",
      [unlockHeader ? JSON.stringify({ 'x-spaces-unlock': unlockHeader }) : '']
    );
    await db.exec('set role authenticated');
  };

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      $$;
      grant usage on schema auth to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;
    `);
    await db.query("insert into auth.users values ($1,'alice@test.local','{\"full_name\":\"Alice\"}')", [alice]);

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
      '020_personal_space_lock.sql',
      '021_predeployment_security_fixes.sql',
      '022_migration_022_corrections.sql',
      '023_drive_perm_persistence_and_db_lock.sql',
      '024_lock_perm_legacy_reconcile.sql',
      '025_secure_request_bound_personal_lock.sql',
      '026_lock_session_binding_and_invite_rpc.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    await db.query(
      "select public.create_expense($1,'expense','Coffee','Cafe','Food & Dining','',4500,'2026-12-22',$2,$3,'m26-dup-1')",
      [personalA, alice, [alice]]
    );

    await t.test('find_duplicate_expenses respects Personal Space lock', async () => {
      await admin();
      await db.query("select public.srv_save_lock_settings($1, true, 'pin6', $2, 5)", [alice, hashLockSecret('123456')]);
      const tok = generateUnlockToken();
      await db.query('select public.srv_create_unlock_session($1, $2, 300)', [alice, tok.hash]);

      // Locked -> 0 duplicate matches leaked
      await login(alice, null);
      const locked = (await db.query("select * from public.find_duplicate_expenses($1,4500,'2026-12-22','Cafe',null,null)", [personalA])).rows;
      assert.equal(locked.length, 0);

      // Unlocked -> finds the matching expense
      await login(alice, tok.raw);
      const unlocked = (await db.query("select * from public.find_duplicate_expenses($1,4500,'2026-12-22','Cafe',null,null)", [personalA])).rows;
      assert.equal(unlocked.length, 1);
    });

    await t.test('srv_register_file works for Personal Space owner under service_role (auth.uid() null)', async () => {
      await admin();
      await db.query("select set_config('request.jwt.claim.sub','',false)");
      const fileId = (await db.query(
        "select public.srv_register_file($1,$2,'drv_p1','f_p1','receipt.jpg','image/jpeg',1234,null,'Receipt',null,'m26-file-1') as id",
        [alice, personalA]
      )).rows[0].id;
      assert.ok(fileId);
    });
  } finally {
    await db.close();
  }
});
