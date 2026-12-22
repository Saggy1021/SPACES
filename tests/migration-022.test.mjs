import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Migration 022: reminder trigger (none/edit/delete) & srv_register_file', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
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
      '017_push_recurring_budget_fixes.sql',
      '018_auto_budget_alerts_and_atomic_recurring.sql',
      '019_document_expiry_tracking.sql',
      '020_personal_space_lock.sql',
      '021_predeployment_security_fixes.sql',
      '022_migration_022_corrections.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    await t.test('reminder_offset = none creates ZERO push jobs', async () => {
      await admin();
      await db.query(
        "insert into public.notes(space_id, kind, title, body, due_date, reminder_offset, created_by) values($1,'reminder','No Alert','','2027-02-01','none',$2)",
        [personalA, alice]
      );
      const jobs = (await db.query("select * from public.notification_jobs where space_id=$1", [personalA])).rows;
      assert.equal(jobs.length, 0);
    });

    await t.test('editing title or due_time keeps pending job; deleting cancels it', async () => {
      await admin();
      const noteId = (await db.query(
        "insert into public.notes(space_id, kind, title, body, due_date, due_time, reminder_offset, created_by) values($1,'reminder','Pay bill','','2027-02-10','09:00','1d_before',$2) returning id",
        [personalA, alice]
      )).rows[0].id;

      // Edit title -> pending job MUST still exist
      await db.query("update public.notes set title='Pay electricity bill' where id=$1", [noteId]);
      let pending = (await db.query("select status from public.notification_jobs where idempotency_key like $1 and status='pending'", [`note-${noteId}-%`])).rows;
      assert.equal(pending.length, 1);

      // Delete reminder -> job MUST be cancelled
      await db.query('delete from public.notes where id=$1', [noteId]);
      pending = (await db.query("select status from public.notification_jobs where idempotency_key like $1 and status='pending'", [`note-${noteId}-%`])).rows;
      assert.equal(pending.length, 0);
    });

    await t.test('srv_register_file revoked from authenticated, works for service_role with actor validation', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.srv_register_file($1,$2,'drv1','f1','a.pdf','application/pdf',100,null,'Document',null,'imp-022-1')", [alice, sharedHome]),
        /permission denied/i
      );

      // Trusted server succeeds for authorised actor (idempotent)
      await admin();
      const id1 = (await db.query("select public.srv_register_file($1,$2,'drv1','f1','a.pdf','application/pdf',100,null,'Document',null,'imp-022-1') as id", [alice, sharedHome])).rows[0].id;
      const id2 = (await db.query("select public.srv_register_file($1,$2,'drv1','f1','a.pdf','application/pdf',100,null,'Document',null,'imp-022-1') as id", [alice, sharedHome])).rows[0].id;
      assert.equal(id1, id2);

      // Trusted server rejects viewer actor
      await assert.rejects(
        db.query("select public.srv_register_file($1,$2,'drv2','f1','b.pdf','application/pdf',100,null,'Document',null,'imp-022-2')", [viewer, sharedHome]),
        /write permission/i
      );
    });
  } finally {
    await db.close();
  }
});
