import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 12: document expiry tracking, renewal history, reminder jobs & RLS', async t => {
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
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    const fileA = (await db.query(
      "insert into public.files(space_id,drive_file_id,drive_owner_id,name,mime_type,size_bytes,category,uploaded_by) values($1,'drv_doc1',$2,'policy.pdf','application/pdf',2048,'Document',$2) returning id",
      [personalA, alice]
    )).rows[0].id;

    let docId;
    await t.test('creates document expiry and schedules idempotent push jobs', async () => {
      await login(alice);
      docId = (await db.query(
        "select public.create_document_expiry($1,'Car Insurance','Insurance','HDFC','2026-01-01','2027-01-15',1500000,'',$2,ARRAY[30,7,0]) as id",
        [personalA, fileA]
      )).rows[0].id;

      await admin();
      const jobs = (await db.query("select status from public.notification_jobs where space_id=$1 and source_kind='expiry'", [personalA])).rows;
      assert.equal(jobs.length, 3);
      assert.ok(jobs.every(j => j.status === 'pending'));

      // Bob cannot see Alice's Personal Space document
      await login(bob);
      assert.equal((await db.query('select * from public.document_expiries where space_id=$1', [personalA])).rows.length, 0);
    });

    await t.test('rejects cross-room file attachment and viewer mutations', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.create_document_expiry($1,'CrossRoom','Insurance','',null,'2027-06-01',null,'',$2,ARRAY[7])", [sharedHome, fileA]),
        /does not belong/i
      );

      await login(viewer);
      await assert.rejects(
        db.query("select public.create_document_expiry($1,'ViewerDoc','Custom','',null,'2027-06-01',null,'',null,ARRAY[7])", [sharedHome]),
        /permission/i
      );
    });

    await t.test('renewal preserves history, cancels old jobs, and schedules new jobs', async () => {
      await login(alice);
      await db.query("select public.renew_document_expiry($1,$2,'2028-01-15',1600000,null)", [personalA, docId]);

      await admin();
      const hist = (await db.query('select previous_expiry_date::text as prev, new_expiry_date::text as next from public.document_renewal_history where document_id=$1', [docId])).rows;
      assert.equal(hist.length, 1);
      assert.equal(hist[0].prev, '2027-01-15');
      assert.equal(hist[0].next, '2028-01-15');

      const cancelled = (await db.query("select count(*)::int as c from public.notification_jobs where space_id=$1 and source_kind='expiry' and status='cancelled'", [personalA])).rows[0].c;
      const pending = (await db.query("select count(*)::int as c from public.notification_jobs where space_id=$1 and source_kind='expiry' and status='pending'", [personalA])).rows[0].c;
      assert.equal(cancelled, 3);
      assert.equal(pending, 3);
    });
  } finally {
    await db.close();
  }
});
