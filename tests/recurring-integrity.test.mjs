import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 9G: transactional recurring generation (manual + cron shared core)', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);

    await login(alice);
    const recId = (await db.query(
      "select public.create_recurring_expense($1,'Rent','','Rent','Bills','','',10000,$2,$3,'monthly',null,'2026-01-31',null,1,true,false,null) as id",
      [sharedHome, alice, [alice, bob]]
    )).rows[0].id;

    // Attach 70/30 percentage split inputs to recurring schedule
    await admin();
    await db.query(
      "update public.recurring_expenses set split_mode='percentage', split_inputs=$2::jsonb where id=$1",
      [recId, JSON.stringify([
        { user_id: alice, input_value: 70 },
        { user_id: bob, input_value: 30 },
      ])]
    );

    await t.test('cron_record_recurring_occurrence is revoked from authenticated clients', async () => {
      await login(alice);
      await assert.rejects(
        db.query('select public.cron_record_recurring_occurrence($1)', [recId]),
        /permission denied/i
      );
    });

    await t.test('cron & manual calls use identical transactional core and are idempotent', async () => {
      await admin();
      const expCron = (await db.query("select public.cron_record_recurring_occurrence($1,'2026-01-31') as id", [recId])).rows[0].id;
      assert.ok(expCron);

      await login(alice);
      const expManual = (await db.query("select public.record_recurring_occurrence($1,$2,'2026-01-31') as id", [sharedHome, recId])).rows[0].id;
      assert.equal(expManual, expCron);

      // Verify authoritative 7000/3000 splits were created
      const splits = (await db.query('select share_minor from public.expense_splits where expense_id=$1 order by user_id', [expCron])).rows;
      assert.deepEqual(splits.map(s => Number(s.share_minor)), [7000, 3000]);

      // Verify month-end anchor preserved
      const nextDue = (await db.query('select next_due_date::text as d from public.recurring_expenses where id=$1', [recId])).rows[0].d;
      assert.equal(nextDue, '2026-02-28');
    });

    await t.test('skipped occurrence is NEVER replayed into a recorded expense', async () => {
      await login(alice);
      await db.query('select public.skip_recurring_occurrence($1,$2)', [sharedHome, recId]);
      const beforeCount = (await db.query('select count(*)::int as c from public.expenses where space_id=$1', [sharedHome])).rows[0].c;

      // Attempting to record the skipped date (2026-02-28) via cron or manual returns null and creates zero expenses
      await admin();
      const cronRes = (await db.query("select public.cron_record_recurring_occurrence($1,'2026-02-28') as id", [recId])).rows[0].id;
      assert.equal(cronRes, null);

      await login(alice);
      const manRes = (await db.query("select public.record_recurring_occurrence($1,$2,'2026-02-28') as id", [sharedHome, recId])).rows[0].id;
      assert.equal(manRes, null);

      const afterCount = (await db.query('select count(*)::int as c from public.expenses where space_id=$1', [sharedHome])).rows[0].c;
      assert.equal(afterCount, beforeCount);
    });
  } finally {
    await db.close();
  }
});
