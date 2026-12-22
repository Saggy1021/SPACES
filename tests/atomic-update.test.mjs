import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Slice 9F: atomic update_expense_with_splits preserves unequal splits on title edit', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;
    await admin();
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'member','active')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,space_kind,user_id,role,status) values($1,'shared',$2,'viewer','active')", [sharedHome, viewer]);

    const allocs70_30 = JSON.stringify([
      { user_id: alice, share_minor: 7000, input_value: 70 },
      { user_id: bob, share_minor: 3000, input_value: 30 },
    ]);

    await login(alice);
    const expId = (await db.query(
      "select public.create_expense_with_splits($1,'Dinner','','Food & Dining','',10000,'2026-12-22',$2,'upd-key-1','percentage',$3::jsonb) as id",
      [sharedHome, alice, allocs70_30]
    )).rows[0].id;

    await t.test('editing title preserves 70/30 percentage allocations atomically', async () => {
      await login(alice);
      await db.query(
        "select public.update_expense_with_splits($1,$2,'Team Dinner','','Food & Dining','',10000,'2026-12-22',$3,'percentage',$4::jsonb)",
        [expId, sharedHome, alice, allocs70_30]
      );
      const exp = (await db.query('select title, split_method from public.expenses where id=$1', [expId])).rows[0];
      assert.equal(exp.title, 'Team Dinner');
      assert.equal(exp.split_method, 'percentage');
      const splits = (await db.query('select share_minor from public.expense_splits where expense_id=$1 order by user_id', [expId])).rows;
      assert.deepEqual(splits.map(s => Number(s.share_minor)), [7000, 3000]);
    });

    await t.test('invalid edit rolls back both title and allocations', async () => {
      await login(alice);
      await assert.rejects(
        db.query(
          "select public.update_expense_with_splits($1,$2,'Hacked Title','','Food & Dining','',10000,'2026-12-22',$3,'percentage',$4::jsonb)",
          [expId, sharedHome, alice, JSON.stringify([
            { user_id: alice, share_minor: 10000, input_value: 70 },
            { user_id: bob, share_minor: 0, input_value: 30 },
          ])]
        ),
        /does not match/i
      );
      const exp = (await db.query('select title from public.expenses where id=$1', [expId])).rows[0];
      assert.equal(exp.title, 'Team Dinner');
    });

    await t.test('viewer cannot call update_expense_with_splits', async () => {
      await login(viewer);
      await assert.rejects(
        db.query(
          "select public.update_expense_with_splits($1,$2,'Viewer Edit','','General','',10000,'2026-12-22',$3,'percentage',$4::jsonb)",
          [expId, sharedHome, alice, allocs70_30]
        ),
        /permission/i
      );
    });
  } finally {
    await db.close();
  }
});
