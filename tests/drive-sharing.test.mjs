import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sha = v => createHash('sha256').update(v).digest('hex');

test('Slice 3B: Drive folder registry, token broker lock, invites & revocation', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const charlie = '33333333-3333-4333-8333-333333333333';
  const admin = async () => { await db.exec('reset role'); };
  const login = async id => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };

  let personalA, sharedHome, inviteId;
  const future = new Date(Date.now() + 86400_000).toISOString();
  const past = new Date(Date.now() - 86400_000).toISOString();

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

    await db.exec(await readFile(new URL('../supabase/migrations/001_foundation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/002_expenses.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/003_files.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/004_drive_sharing.sql', import.meta.url), 'utf8'));

    await login(alice);
    personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    await t.test('encrypted Drive token RPCs are revoked from client roles', async () => {
      await login(alice);
      await assert.rejects(db.query('select * from public.get_own_drive_token_enc()'), /permission denied/i);
      await assert.rejects(db.query('select * from spaces_private.broker_get_drive_token($1)', [alice]), /permission denied/i);
      await db.exec('set role anon');
      await assert.rejects(db.query('select * from public.get_own_drive_token_enc()'), /permission denied/i);
      await admin();
    });

    await t.test('folder registry hides Personal Space folder from other users', async () => {
      await login(alice);
      await db.query(
        "select public.save_space_drive_folders($1,'drv_pers','r1','d1','p1','v1','o1')",
        [personalA]
      );
      await db.query(
        "select public.save_space_drive_folders($1,'drv_home','r2','d2','p2','v2','o2')",
        [sharedHome]
      );
      await login(bob);
      assert.equal((await db.query('select * from public.space_drive_folders')).rows.length, 0);
      await assert.rejects(
        db.query("select public.save_space_drive_folders($1,'hijack',null,null,null,null,null)", [sharedHome]),
        /Only the space owner/i
      );
    });

    await t.test('invitations and Drive permissions cannot attach to Personal Space', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.create_space_invitation($1,'bob@test.local','member',$2,$3)", [personalA, sha('tok-pers'), future]),
        /shared spaces/i
      );
      await admin();
      await assert.rejects(
        db.query("insert into public.space_invitations(space_id,space_kind,email,role,token_hash,invited_by,expires_at) values($1,'shared','bob@test.local','member',$2,$3,$4)", [personalA, sha('tok-p2'), alice, future]),
        /foreign key/i
      );
      await assert.rejects(
        db.query("insert into public.drive_folder_permissions(space_id,space_kind,user_id,email,status) values($1,'shared',$2,'bob@test.local','pending')", [personalA, bob]),
        /foreign key/i
      );
    });

    await t.test('single-use invite binds to recipient email and blocks reuse/expiry', async () => {
      await login(alice);
      inviteId = (await db.query(
        "select public.create_space_invitation($1,'bob@test.local','member',$2,$3) as id",
        [sharedHome, sha('tok-bob'), future]
      )).rows[0].id;
      assert.ok(inviteId);

      // Expired invite cannot be accepted
      await db.query("select public.create_space_invitation($1,'bob@test.local','viewer',$2,$3)", [sharedHome, sha('tok-future'), future]);
      await admin();
      await db.query("update public.space_invitations set expires_at=$1 where token_hash=$2", [past, sha('tok-future')]);
      await login(bob);
      await assert.rejects(db.query('select * from public.accept_space_invitation($1)', [sha('tok-future')]), /expired/i);

      // Wrong Google account (Charlie) cannot accept Bob's invite
      await login(charlie);
      await assert.rejects(db.query('select * from public.accept_space_invitation($1)', [sha('tok-bob')]), /different Google account/i);

      // Bob accepts successfully; creates pending Drive permission for sharedHome only
      await login(bob);
      const accepted = (await db.query('select * from public.accept_space_invitation($1)', [sha('tok-bob')])).rows[0];
      assert.equal(accepted.space_id, sharedHome);
      assert.equal(accepted.role, 'member');

      // Single-use: second accept fails
      await assert.rejects(db.query('select * from public.accept_space_invitation($1)', [sha('tok-bob')]), /no longer active/i);

      // Bob sees sharedHome folder ONLY, never Personal Space
      const folders = (await db.query('select space_id from public.space_drive_folders')).rows.map(r => r.space_id);
      assert.deepEqual(folders, [sharedHome]);
    });

    await t.test('removing a member blocks app access and marks Drive permission revoke_pending', async () => {
      await login(alice);
      await db.query("select public.record_drive_permission_state($1,$2,'gperm_123','active','')", [sharedHome, bob]);
      const permId = (await db.query('select public.remove_space_member($1,$2) as pid', [sharedHome, bob])).rows[0].pid;
      assert.equal(permId, 'gperm_123');

      const permRow = (await db.query('select status from public.drive_folder_permissions where space_id=$1 and user_id=$2', [sharedHome, bob])).rows[0];
      assert.equal(permRow.status, 'revoke_pending');

      await login(bob);
      assert.equal((await db.query('select * from public.space_drive_folders')).rows.length, 0);
      assert.equal((await db.query('select * from public.spaces where id=$1', [sharedHome])).rows.length, 0);
    });

    await t.test('safe video MIME allowed while active HTML/SVG remain blocked', async () => {
      await login(alice);
      const vidId = (await db.query(
        "select public.register_file($1,'drv_vid','v1','clip.mp4','video/mp4',2048,null,'Video',null,'vid-key-1') as id",
        [personalA]
      )).rows[0].id;
      assert.ok(vidId);
      await assert.rejects(
        db.query("select public.register_file($1,'drv_bad','v1','x.html','text/html',100,null,'Other Files',null,null)", [personalA]),
        /check constraint/i
      );
    });
  } finally {
    await admin();
    await db.close();
  }
});
