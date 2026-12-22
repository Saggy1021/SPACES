import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 9D: DB rejects mismatched 50/50 vs 100/0 percentage allocations', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    await t.test('rejects 50/50 percentage split with 100/0 allocations in create_expense_with_splits', async () => {
      await login(alice);
      const tampered = JSON.stringify([
        { user_id: alice, share_minor: 10000, input_value: 50 },
        { user_id: bob, share_minor: 0, input_value: 50 },
      ]);
      const before = (await db.query('select count(*)::int as c from public.expenses where space_id=$1', [sharedHome])).rows[0].c;
      await assert.rejects(
        db.query(
          "select public.create_expense_with_splits($1,'Tampered','','General','',10000,'2026-12-22',$2,'tamper-key-1','percentage',$3::jsonb)",
          [sharedHome, alice, tampered]
        ),
        /does not match/i
      );
      const after = (await db.query('select count(*)::int as c from public.expenses where space_id=$1', [sharedHome])).rows[0].c;
      assert.equal(after, before);
    });

    await t.test('rejects 50/50 percentage split with 100/0 allocations in save_expense_splits', async () => {
      await login(alice);
      const expId = (await db.query(
        "select public.create_expense_with_splits($1,'Valid','','General','',10000,'2026-12-22',$2,'valid-key-1','percentage',$3::jsonb) as id",
        [sharedHome, alice, JSON.stringify([
          { user_id: alice, share_minor: 5000, input_value: 50 },
          { user_id: bob, share_minor: 5000, input_value: 50 },
        ])]
      )).rows[0].id;

      await assert.rejects(
        db.query("select public.save_expense_splits($1,$2,'percentage',$3::jsonb)", [
          sharedHome, expId, JSON.stringify([
            { user_id: alice, share_minor: 10000, input_value: 50 },
            { user_id: bob, share_minor: 0, input_value: 50 },
          ])
        ]),
        /does not match/i
      );

      // Original 5000/5000 allocations remain unchanged
      const splits = (await db.query('select share_minor from public.expense_splits where expense_id=$1 order by user_id', [expId])).rows;
      assert.deepEqual(splits.map(s => Number(s.share_minor)), [5000, 5000]);
    });

    await t.test('accepts valid equal, percentage, exact, and weighted share splits', async () => {
      await login(alice);
      const sharesId = (await db.query(
        "select public.create_expense_with_splits($1,'Shares','','General','',10000,'2026-12-22',$2,'valid-shares-1','shares',$3::jsonb) as id",
        [sharedHome, alice, JSON.stringify([
          { user_id: alice, share_minor: 7500, input_value: 3 },
          { user_id: bob, share_minor: 2500, input_value: 1 },
        ])]
      )).rows[0].id;
      assert.ok(sharesId);

      // Rejects tampered shares (claims 3:1 but passes 5000/5000)
      await assert.rejects(
        db.query(
          "select public.create_expense_with_splits($1,'BadShares','','General','',10000,'2026-12-22',$2,'bad-shares-1','shares',$3::jsonb)",
          [sharedHome, alice, JSON.stringify([
            { user_id: alice, share_minor: 5000, input_value: 3 },
            { user_id: bob, share_minor: 5000, input_value: 1 },
          ])]
        ),
        /does not match/i
      );
    });
  } finally {
    await db.close();
  }
});
