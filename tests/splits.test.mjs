import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { calculateSplits } from '../lib/splits.ts';

test('Slice 9: deterministic split calculations (equal, percentage, exact, shares)', () => {
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const c = '33333333-3333-4333-8333-333333333333';

  // Equal split: ₹100.00 (10000 paise) / 3 -> exact sum 10000
  const eq = calculateSplits(10000, 'equal', [{ userId: c }, { userId: a }, { userId: b }]);
  assert.equal(eq.ok, true);
  if (eq.ok) {
    assert.deepEqual(eq.allocations.map(x => x.share_minor), [3334, 3333, 3333]);
    assert.equal(eq.allocations.reduce((s, x) => s + x.share_minor, 0), 10000);
  }

  // Percentage split: 50% / 30% / 20%
  const pct = calculateSplits(10000, 'percentage', [
    { userId: a, value: 50 },
    { userId: b, value: 30 },
    { userId: c, value: 20 },
  ]);
  assert.equal(pct.ok, true);
  if (pct.ok) {
    assert.deepEqual(pct.allocations.map(x => x.share_minor), [5000, 3000, 2000]);
  }
  const badPct = calculateSplits(10000, 'percentage', [
    { userId: a, value: 50 },
    { userId: b, value: 49.9 },
  ]);
  assert.equal(badPct.ok, false);

  // Exact split
  const exact = calculateSplits(10000, 'exact', [
    { userId: a, value: 7000 },
    { userId: b, value: 3000 },
  ]);
  assert.equal(exact.ok, true);
  const badExact = calculateSplits(10000, 'exact', [
    { userId: a, value: 6000 },
    { userId: b, value: 3000 },
  ]);
  assert.equal(badExact.ok, false);
  assert.equal(badExact.remainderMinor, 1000);

  // Share-based weighted split: 3:2:1 on ₹100.00 (10000 paise)
  const shares = calculateSplits(10000, 'shares', [
    { userId: a, value: 3 },
    { userId: b, value: 2 },
    { userId: c, value: 1 },
  ]);
  assert.equal(shares.ok, true);
  if (shares.ok) {
    assert.equal(shares.allocations.reduce((s, x) => s + x.share_minor, 0), 10000);
    assert.deepEqual(shares.allocations.map(x => x.share_minor), [5000, 3333, 1667]);
  }

  // Invalid inputs
  assert.equal(calculateSplits(10000, 'shares', [{ userId: a, value: 0 }]).ok, false);
  assert.equal(calculateSplits(10000, 'equal', [{ userId: a }, { userId: a }]).ok, false);
  assert.equal(calculateSplits(10000, 'equal', []).ok, false);
  assert.equal(calculateSplits(0, 'equal', [{ userId: a }]).ok, false);
});

test('Slice 9: DB save_expense_splits atomic validation & RLS', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const viewer = '33333333-3333-4333-8333-333333333333';
  const outsider = '44444444-4444-4444-8444-444444444444';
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
    await db.query("insert into auth.users values ($1,'outsider@test.local','{\"full_name\":\"Outsider\"}')", [outsider]);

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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    await login(alice);
    const expId = (await db.query(
      "select public.create_expense($1,'expense','Dinner','','Food & Dining','',10000,'2026-12-21',$2,$3,'split-key-001') as id",
      [sharedHome, alice, [alice, bob]]
    )).rows[0].id;

    await t.test('saves exact/percentage/share splits atomically and rejects wrong totals', async () => {
      await login(alice);
      await db.query(
        "select public.save_expense_splits($1,$2,'shares',$3::jsonb)",
        [sharedHome, expId, JSON.stringify([
          { user_id: alice, share_minor: 7500, input_value: 3 },
          { user_id: bob, share_minor: 2500, input_value: 1 },
        ])]
      );
      const splits = (await db.query('select user_id, share_minor from public.expense_splits where expense_id=$1 order by user_id', [expId])).rows;
      assert.deepEqual(splits.map(s => Number(s.share_minor)), [7500, 2500]);

      // Wrong total rejected
      await assert.rejects(
        db.query("select public.save_expense_splits($1,$2,'exact',$3::jsonb)", [
          sharedHome, expId, JSON.stringify([{ user_id: alice, share_minor: 5000 }, { user_id: bob, share_minor: 4000 }])
        ]),
        /must equal/i
      );

      // Outsider participant rejected
      await assert.rejects(
        db.query("select public.save_expense_splits($1,$2,'exact',$3::jsonb)", [
          sharedHome, expId, JSON.stringify([{ user_id: alice, share_minor: 5000 }, { user_id: outsider, share_minor: 5000 }])
        ]),
        /not active members/i
      );
    });

    await t.test('viewer cannot modify splits', async () => {
      await login(viewer);
      await assert.rejects(
        db.query("select public.save_expense_splits($1,$2,'equal',$3::jsonb)", [
          sharedHome, expId, JSON.stringify([{ user_id: alice, share_minor: 5000 }, { user_id: bob, share_minor: 5000 }])
        ]),
        /permission/i
      );
    });
  } finally {
    await db.close();
  }
});
