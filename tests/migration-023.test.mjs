import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateUnlockToken, hashLockSecret } from '../lib/lock.ts';

test('Migration 023: Drive permission persistence & DB-level Personal Space lock RLS', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    // Seed private records in Personal Space while unlocked
    await db.query(
      "select public.create_expense($1,'expense','Secret Expense','','General','',5000,'2026-12-22',$2,$3,'lock-exp-1')",
      [personalA, alice, [alice]]
    );
    await admin();
    await db.query("insert into public.notes(space_id,kind,title,body,created_by) values($1,'note','Secret Note','',$2)", [personalA, alice]);

    await t.test('Task 1: srv_record_drive_permission persists permission ID and is revoked from clients', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.srv_record_drive_permission($1,$2,'fake','active','')", [sharedHome, bob]),
        /permission denied/i
      );

      await admin();
      await db.query("select public.srv_record_drive_permission($1,$2,'perm_real_123','active','')", [sharedHome, bob]);
      const row = (await db.query('select drive_permission_id, status from public.drive_folder_permissions where space_id=$1 and user_id=$2', [sharedHome, bob])).rows[0];
      assert.equal(row.drive_permission_id, 'perm_real_123');
      assert.equal(row.status, 'active');
    });

    await t.test('Task 2: enabled Personal Space lock denies direct DB reads until unlocked', async () => {
      await admin();
      await db.query("select public.srv_save_lock_settings($1, true, 'pin6', $2, 5)", [alice, hashLockSecret('123456')]);

      // Locked owner CANNOT read private expenses or notes directly
      await login(alice);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
      assert.equal((await db.query('select * from public.notes where space_id=$1', [personalA])).rows.length, 0);

      // Unlock session restores owner access
      const tok = generateUnlockToken();
      await admin();
      await db.query('select public.srv_create_unlock_session($1, $2, 300)', [alice, tok.hash]);

      await login(alice);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 1);
      assert.equal((await db.query('select * from public.notes where space_id=$1', [personalA])).rows.length, 1);

      // Clearing unlock session immediately revokes access again
      await admin();
      await db.query('select public.srv_clear_unlock_sessions($1)', [alice]);
      await login(alice);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
    });
  } finally {
    await db.close();
  }
});
