import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sha = v => createHash('sha256').update(v).digest('hex');

test('Slice 6: Role management, leave room, historical preservation & People graph', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const charlie = '33333333-3333-4333-8333-333333333333';
  const dave = '44444444-4444-4444-8444-444444444444';

  const admin = async () => { await db.exec('reset role'); };
  const login = async id => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };

  let personalA, sharedHome, otherRoom;
  const future = new Date(Date.now() + 86400_000).toISOString();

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
    await db.query("insert into auth.users values ($1,'charlie@test.local','{\"full_name\":\"Charlie\"}')", [charlie]);
    await db.query("insert into auth.users values ($1,'dave@test.local','{\"full_name\":\"Dave\"}')", [dave]);

    for (const file of [
      '001_foundation.sql',
      '002_expenses.sql',
      '003_files.sql',
      '004_drive_sharing.sql',
      '005_notes_calendar.sql',
      '006_notifications.sql',
      '007_members_invitations.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    // Alice creates Personal Space + Shared Home
    await login(alice);
    personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    // Dave creates an unrelated shared room
    await login(dave);
    otherRoom = (await db.query("select public.create_space('Dave Office','💼','#2f6f6a','INR',0) as id")).rows[0].id;

    // Alice invites Bob and Charlie into sharedHome
    await login(alice);
    await db.query(
      "select public.create_space_invitation($1,'bob@test.local','member',$2,$3)",
      [sharedHome, sha('tok-bob'), future]
    );
    await db.query(
      "select public.create_space_invitation($1,'charlie@test.local','member',$2,$3)",
      [sharedHome, sha('tok-charlie'), future]
    );

    await login(bob);
    await db.query('select * from public.accept_space_invitation($1)', [sha('tok-bob')]);
    await login(charlie);
    await db.query('select * from public.accept_space_invitation($1)', [sha('tok-charlie')]);

    // Simulate granted Drive permission for Charlie so leave_space marks it revoke_pending
    await admin();
    await db.query(
      "update public.drive_folder_permissions set drive_permission_id='perm_charlie_1', status='active' where space_id=$1 and user_id=$2",
      [sharedHome, charlie]
    );

    // Record an expense involving Charlie before Charlie leaves
    await login(alice);
    const expenseId = (await db.query(
      "select public.create_expense($1,'expense','Groceries','Market','Food & Dining','',120000,'2026-12-01',$2,$3,'key-slice6-001') as id",
      [sharedHome, alice, [alice, charlie]]
    )).rows[0].id;
    assert.ok(expenseId);

    await t.test('owner can promote to admin and demote; admin can only toggle member/viewer', async () => {
      await login(alice);
      await db.query("select public.change_member_role($1, $2, 'admin')", [sharedHome, bob]);
      let role = (await db.query("select role from public.space_members where space_id=$1 and user_id=$2", [sharedHome, bob])).rows[0].role;
      assert.equal(role, 'admin');

      // Cannot change owner role or own role
      await assert.rejects(db.query("select public.change_member_role($1, $2, 'member')", [sharedHome, alice]), /owner|own role/i);

      // Admin Bob can toggle Charlie member <-> viewer
      await login(bob);
      await db.query("select public.change_member_role($1, $2, 'viewer')", [sharedHome, charlie]);
      role = (await db.query("select role from public.space_members where space_id=$1 and user_id=$2", [sharedHome, charlie])).rows[0].role;
      assert.equal(role, 'viewer');

      // Admin Bob cannot promote Charlie to admin, change own role, or demote owner Alice
      await assert.rejects(db.query("select public.change_member_role($1, $2, 'admin')", [sharedHome, charlie]), /owner/i);
      await assert.rejects(db.query("select public.change_member_role($1, $2, 'viewer')", [sharedHome, bob]), /own role/i);
      await assert.rejects(db.query("select public.change_member_role($1, $2, 'member')", [sharedHome, alice]), /owner/i);

      // Owner Alice can demote Bob back to member
      await login(alice);
      await db.query("select public.change_member_role($1, $2, 'member')", [sharedHome, bob]);
      role = (await db.query("select role from public.space_members where space_id=$1 and user_id=$2", [sharedHome, bob])).rows[0].role;
      assert.equal(role, 'member');
    });

    await t.test('cross-room role change attempts are rejected', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.change_member_role($1, $2, 'viewer')", [otherRoom, bob]),
        /Only owner or admin|not found/i
      );
      await assert.rejects(
        db.query("select public.change_member_role($1, $2, 'viewer')", [personalA, bob]),
        /Shared space not found/i
      );
    });

    await t.test('list_connected_people shows only shared-space peers and never Personal Space or unrelated users', async () => {
      await login(alice);
      const alicePeers = (await db.query('select * from public.list_connected_people()')).rows;
      const alicePeerIds = alicePeers.map(r => r.user_id).sort();
      assert.deepEqual(alicePeerIds, [bob, charlie].sort());
      assert.ok(alicePeers.every(r => r.space_id === sharedHome));

      // Dave has no shared peers
      await login(dave);
      const davePeers = (await db.query('select * from public.list_connected_people()')).rows;
      assert.equal(davePeers.length, 0);
    });

    await t.test('leave_space blocks owner, revokes member access, marks Drive revoke_pending, preserves expenses', async () => {
      await login(alice);
      await assert.rejects(db.query('select public.leave_space($1)', [sharedHome]), /owner cannot leave/i);

      // Charlie leaves sharedHome
      await login(charlie);
      const revokedPermId = (await db.query('select public.leave_space($1) as perm_id', [sharedHome])).rows[0].perm_id;
      assert.equal(revokedPermId, 'perm_charlie_1');

      // Charlie immediately loses RLS visibility to sharedHome and its expenses
      assert.equal((await db.query('select * from public.expenses where id=$1', [expenseId])).rows.length, 0);
      assert.equal((await db.query('select * from public.list_connected_people()')).rows.length, 0);

      // Drive permission row is marked revoke_pending
      await admin();
      const permStatus = (await db.query(
        'select status from public.drive_folder_permissions where space_id=$1 and user_id=$2',
        [sharedHome, charlie]
      )).rows[0].status;
      assert.equal(permStatus, 'revoke_pending');

      // Historical expense and splits remain intact for Alice
      await login(alice);
      const expenses = (await db.query('select id, amount_minor from public.expenses where id=$1', [expenseId])).rows;
      assert.equal(expenses.length, 1);
      assert.equal(Number(expenses[0].amount_minor), 120000);
      const splits = (await db.query('select user_id, share_minor from public.expense_splits where expense_id=$1', [expenseId])).rows;
      assert.equal(splits.length, 2);
    });
  } finally {
    await db.close();
  }
});
