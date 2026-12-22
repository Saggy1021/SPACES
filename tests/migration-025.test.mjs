import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateUnlockToken, hashLockSecret } from '../lib/lock.ts';

test('Migration 025: request-bound Personal Space unlock proof (reads + writes)', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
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
      '020_personal_space_lock.sql',
      '021_predeployment_security_fixes.sql',
      '022_migration_022_corrections.sql',
      '023_drive_perm_persistence_and_db_lock.sql',
      '024_lock_perm_legacy_reconcile.sql',
      '025_secure_request_bound_personal_lock.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await db.query(
      "select public.create_expense($1,'expense','Vault Secret','','General','',5000,'2026-12-22',$2,$3,'m25-exp-1')",
      [personalA, alice, [alice]]
    );

    // Enable Personal Space lock for Alice
    await admin();
    await db.query("select public.srv_save_lock_settings($1, true, 'pin6', $2, 5)", [alice, hashLockSecret('123456')]);
    const validTok = generateUnlockToken();
    await db.query('select public.srv_create_unlock_session($1, $2, 300)', [alice, validTok.hash]);

    await t.test('Locked state: missing proof denies reads AND writes', async () => {
      await login(alice, null);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
      assert.equal((await db.query('select * from public.expense_splits where space_id=$1', [personalA])).rows.length, 0);
      await assert.rejects(
        db.query("select public.create_expense($1,'expense','Blocked','','General','',100,'2026-12-22',$2,$3,'m25-blk-1')", [personalA, alice, [alice]]),
        /permission/i
      );
    });

    await t.test('Invalid/wrong/other-account proof stays locked', async () => {
      await login(alice, 'f'.repeat(64));
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);

      // Bob using Alice's valid token still gets zero rows
      await login(bob, validTok.raw);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
    });

    await t.test('Valid request-bound proof restores reads AND writes; shared room unaffected', async () => {
      await login(alice, validTok.raw);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 1);
      const created = (await db.query("select public.create_expense($1,'expense','Allowed','','General','',200,'2026-12-22',$2,$3,'m25-ok-1') as id", [personalA, alice, [alice]])).rows[0].id;
      assert.ok(created);

      // Shared room works even WITHOUT unlock header
      await login(alice, null);
      const sharedId = (await db.query("select public.create_expense($1,'expense','Shared OK','','General','',300,'2026-12-22',$2,$3,'m25-sh-1') as id", [sharedHome, alice, [alice]])).rows[0].id;
      assert.ok(sharedId);
    });

    await t.test('Revoked proof immediately locks owner out again', async () => {
      await admin();
      await db.query('select public.srv_clear_unlock_sessions($1)', [alice]);
      await login(alice, validTok.raw);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
    });
  } finally {
    await db.close();
  }
});
