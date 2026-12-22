import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Migration 021: register_file revoked, Drive token RPC locked, auto reminder job trigger', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;

    await t.test('public.register_file and srv_get_drive_token_enc are revoked from authenticated clients', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.register_file($1,'evil_id','f1','evil.pdf','application/pdf',100,null,'Document',null,null)", [personalA]),
        /permission denied/i
      );
      await assert.rejects(
        db.query('select * from public.srv_get_drive_token_enc($1)', [alice]),
        /permission denied/i
      );
    });

    await t.test('creating a dated reminder automatically schedules a push job; completing cancels it', async () => {
      await admin();
      const noteId = (await db.query(
        "insert into public.notes(space_id, kind, title, body, due_date, reminder_offset, created_by) values($1,'reminder','Pay rent','','2027-01-05','1d_before',$2) returning id",
        [personalA, alice]
      )).rows[0].id;

      const jobs = (await db.query("select status, source_kind from public.notification_jobs where space_id=$1 and source_kind='reminder'", [personalA])).rows;
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].status, 'pending');

      await db.query('update public.notes set completed_at=now() where id=$1', [noteId]);
      const after = (await db.query("select status from public.notification_jobs where space_id=$1 and source_kind='reminder'", [personalA])).rows;
      assert.equal(after[0].status, 'cancelled');
    });
  } finally {
    await db.close();
  }
});
