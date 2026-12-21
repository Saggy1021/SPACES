import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { advanceRecurringDate, projectedMonthlyMinor } from '../lib/recurring.ts';

test('Slice 8: recurrence math, month-end anchoring, leap years & projections', () => {
  // Non-leap year: Jan 31 -> Feb 28 -> Mar 31
  assert.equal(advanceRecurringDate('2026-01-31', 'monthly', { anchorDay: 31 }), '2026-02-28');
  assert.equal(advanceRecurringDate('2026-02-28', 'monthly', { anchorDay: 31 }), '2026-03-31');

  // Leap year: Jan 31 -> Feb 29 -> Mar 31
  assert.equal(advanceRecurringDate('2024-01-31', 'monthly', { anchorDay: 31 }), '2024-02-29');
  assert.equal(advanceRecurringDate('2024-02-29', 'monthly', { anchorDay: 31 }), '2024-03-31');

  // Other frequencies
  assert.equal(advanceRecurringDate('2026-01-01', 'weekly'), '2026-01-08');
  assert.equal(advanceRecurringDate('2026-01-01', 'fortnightly'), '2026-01-15');
  assert.equal(advanceRecurringDate('2026-01-15', 'quarterly', { anchorDay: 15 }), '2026-04-15');
  assert.equal(advanceRecurringDate('2026-01-15', 'yearly', { anchorDay: 15 }), '2027-01-15');

  // Projections
  assert.equal(projectedMonthlyMinor(100000, 'monthly'), 100000);
  assert.equal(projectedMonthlyMinor(300000, 'quarterly'), 100000);
  assert.equal(projectedMonthlyMinor(1200000, 'yearly'), 100000);
});

test('Slice 8: recurring DB, idempotency, EMI completion, removed members & RLS', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    await t.test('records EMI idempotently, preserves anchor, and auto-completes', async () => {
      await login(alice);
      const recId = (await db.query(
        "select public.create_recurring_expense($1,'Laptop EMI','Store','EMI','Bills','Card','',500000,$2,$3,'monthly',null,'2026-01-31',null,1,false,true,2) as id",
        [personalA, alice, [alice]]
      )).rows[0].id;

      // Record occurrence 1 (Jan 31) twice — idempotent
      const exp1a = (await db.query("select public.record_recurring_occurrence($1,$2,'2026-01-31') as id", [personalA, recId])).rows[0].id;
      const exp1b = (await db.query("select public.record_recurring_occurrence($1,$2,'2026-01-31') as id", [personalA, recId])).rows[0].id;
      assert.equal(exp1a, exp1b);

      // Next due date anchored to Feb 28
      let row = (await db.query('select next_due_date::text, emi_recorded_installments, status from public.recurring_expenses where id=$1', [recId])).rows[0];
      assert.equal(row.next_due_date, '2026-02-28');
      assert.equal(row.emi_recorded_installments, 1);
      assert.equal(row.status, 'active');

      // Record occurrence 2 (Feb 28) -> completes EMI and anchors Mar 31
      await db.query("select public.record_recurring_occurrence($1,$2,'2026-02-28')", [personalA, recId]);
      row = (await db.query('select next_due_date::text, emi_recorded_installments, status from public.recurring_expenses where id=$1', [recId])).rows[0];
      assert.equal(row.next_due_date, '2026-03-31');
      assert.equal(row.emi_recorded_installments, 2);
      assert.equal(row.status, 'completed');

      // Historical expenses preserved
      const count = (await db.query('select count(*)::int as c from public.expenses where space_id=$1', [personalA])).rows[0].c;
      assert.equal(count, 2);
    });

    await t.test('removed participant flags schedule needs_review and viewer is blocked', async () => {
      await login(viewer);
      await assert.rejects(
        db.query("select public.create_recurring_expense($1,'Hack','','Other','Bills','','',100,$2,$3,'monthly',null,'2026-01-01',null,1,false,false,null)", [sharedHome, viewer, [viewer]]),
        /permission/i
      );

      await login(alice);
      const sharedRec = (await db.query(
        "select public.create_recurring_expense($1,'WiFi','ISP','Utility','Bills','','',99900,$2,$3,'monthly',null,'2026-01-01',null,1,false,false,null) as id",
        [sharedHome, alice, [alice, bob]]
      )).rows[0].id;

      // Bob is removed from sharedHome
      await admin();
      await db.query("update public.space_members set status='removed' where space_id=$1 and user_id=$2", [sharedHome, bob]);

      // Generating occurrence returns null and commits needs_review flag
      await login(alice);
      const flagged = (await db.query('select public.record_recurring_occurrence($1,$2) as id', [sharedHome, sharedRec])).rows[0].id;
      assert.equal(flagged, null);
      const status = (await db.query('select status from public.recurring_expenses where id=$1', [sharedRec])).rows[0].status;
      assert.equal(status, 'needs_review');

      // Bob cannot see Alice's Personal Space recurring schedules
      await login(bob);
      const bobPersonal = (await db.query('select * from public.recurring_expenses where space_id=$1', [personalA])).rows;
      assert.equal(bobPersonal.length, 0);
    });
  } finally {
    await db.close();
  }
});
