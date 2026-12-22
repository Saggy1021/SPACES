import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { hashLockSecret } from '../lib/lock.ts';

test('Migration 024: child-table lock RLS, revoke legacy perm RPC & reconcile legacy jobs', async t => {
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

    // Seed expense + legacy truncated-UUID pending job before applying 024
    await db.query(
      "select public.create_expense($1,'expense','Private','','General','',1000,'2026-12-22',$2,$3,'m24-exp-1')",
      [personalA, alice, [alice]]
    );
    await admin();
    await db.query(
      "insert into public.notification_jobs(user_id,space_id,source_kind,channel,scheduled_for,status,idempotency_key) values($1,$2,'reminder','push',now(),'pending','note-12345678-20270105-d1')",
      [alice, personalA]
    );
    await db.query(
      "insert into public.notification_jobs(user_id,space_id,source_kind,channel,scheduled_for,status,idempotency_key) values($1,$2,'reminder','push',now(),'sent','note-87654321-20270101-d0')",
      [alice, personalA]
    );

    // Now apply Migration 024
    await db.exec(await readFile(new URL('../supabase/migrations/024_lock_perm_legacy_reconcile.sql', import.meta.url), 'utf8'));

    await t.test('legacy truncated-UUID pending job is cancelled while sent history is preserved', async () => {
      await admin();
      const pending = (await db.query("select status from public.notification_jobs where idempotency_key='note-12345678-20270105-d1'")).rows[0].status;
      const sent = (await db.query("select status from public.notification_jobs where idempotency_key='note-87654321-20270101-d0'")).rows[0].status;
      assert.equal(pending, 'cancelled');
      assert.equal(sent, 'sent');
    });

    await t.test('legacy record_drive_permission_state is revoked from authenticated clients', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.record_drive_permission_state($1,$2,'fake','revoked','')", [sharedHome, bob]),
        /permission denied/i
      );
    });

    await t.test('locked owner cannot read expense_splits directly', async () => {
      await admin();
      await db.query("select public.srv_save_lock_settings($1, true, 'pin6', $2, 5)", [alice, hashLockSecret('123456')]);
      await login(alice);
      assert.equal((await db.query('select * from public.expense_splits where space_id=$1', [personalA])).rows.length, 0);
    });
  } finally {
    await db.close();
  }
});
