import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

function encryptToken(plaintext, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}
function decryptToken(payload, key) {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}
function signState(userId, key) {
  const exp = Math.floor(Date.now() / 1000) + 600;
  const body = `${userId}.${exp}.${randomBytes(12).toString('base64url')}`;
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
}
function verifyState(state, expectedUid, key) {
  const p = state.split('.');
  if (p.length !== 4 || p[0] !== expectedUid) return false;
  const body = `${p[0]}.${p[1]}.${p[2]}`;
  const sig = createHmac('sha256', key).update(body).digest('base64url');
  return p[3].length === sig.length && timingSafeEqual(Buffer.from(p[3]), Buffer.from(sig));
}

test('Slice 3: Google Drive file locker privacy, constraints & crypto', async t => {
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

  let personalA, sharedA, filePersonal, fileShared;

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

    await login(alice);
    personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    sharedA = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    await admin();
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'member')", [sharedA, bob]);
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'viewer')", [sharedA, charlie]);

    await t.test('AES-256-GCM encryption and HMAC OAuth state round-trip cleanly', () => {
      const key = randomBytes(32);
      const token = '1//0fake-refresh-token-value';
      const enc = encryptToken(token, key);
      assert.notEqual(enc, token);
      assert.equal(decryptToken(enc, key), token);
      assert.throws(() => decryptToken(enc, randomBytes(32)));

      const state = signState(alice, key);
      assert.equal(verifyState(state, alice, key), true);
      assert.equal(verifyState(state, bob, key), false);
      assert.equal(verifyState(state + 'x', alice, key), false);
    });

    await t.test('encrypted Drive credentials table is inaccessible directly to clients', async () => {
      await login(alice);
      const key = randomBytes(32);
      const enc = encryptToken('1//refresh', key);
      await db.query("select public.save_own_drive_connection('alice@test.local','root_123',$1)", [enc]);
      await assert.rejects(db.query('select * from spaces_private.drive_connections'), /permission denied/i);

      // Member sees connected=true but NEVER owner email or token
      await login(bob);
      const st = (await db.query('select * from public.get_space_drive_status($1)', [sharedA])).rows[0];
      assert.equal(st.connected, true);
      assert.equal(st.owner_is_caller, false);
      assert.equal(st.account_email, '');
      assert.equal(st.refresh_token_enc, undefined);
      assert.equal((await db.query('select * from public.get_own_drive_token_enc()')).rows.length, 0);
    });

    await t.test('Personal Space files are strictly private to owner', async () => {
      await login(alice);
      filePersonal = (await db.query(
        "select public.register_file($1,'drv_1','fld_1','Passport.pdf','application/pdf',2048,$2,'ID','2030-01-01','fid-key-001') as id",
        [personalA, 'a'.repeat(64)]
      )).rows[0].id;
      const dup = (await db.query(
        "select public.register_file($1,'drv_1','fld_1','Passport.pdf','application/pdf',2048,$2,'ID','2030-01-01','fid-key-001') as id",
        [personalA, 'a'.repeat(64)]
      )).rows[0].id;
      assert.equal(dup, filePersonal);

      await login(bob);
      assert.equal((await db.query('select * from public.files where space_id=$1', [personalA])).rows.length, 0);
      await assert.rejects(db.query('select public.delete_file_record($1,$2)', [filePersonal, personalA]), /permission|not found/i);
    });

    await t.test('MIME allowlist and 10 MB size cap are enforced by the database', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.register_file($1,'drv_bad','fld_1','evil.html','text/html',100,null,'Other',null,null)", [personalA]),
        /check constraint/i
      );
      await assert.rejects(
        db.query("select public.register_file($1,'drv_bad','fld_1','evil.svg','image/svg+xml',100,null,'Other',null,null)", [personalA]),
        /check constraint/i
      );
      await assert.rejects(
        db.query("select public.register_file($1,'drv_big','fld_1','huge.pdf','application/pdf',10485761,null,'Document',null,null)", [personalA]),
        /check constraint/i
      );
    });

    await t.test('viewer cannot upload or delete; cross-space file_id tampering rejected', async () => {
      await login(bob);
      fileShared = (await db.query(
        "select public.register_file($1,'drv_sh','fld_sh','Receipt.jpg','image/jpeg',4096,null,'Receipt',null,'fid-sh-001') as id",
        [sharedA]
      )).rows[0].id;

      await login(charlie);
      assert.equal((await db.query('select * from public.files where space_id=$1', [sharedA])).rows.length, 1);
      await assert.rejects(
        db.query("select public.register_file($1,'drv_v','fld_v','No.pdf','application/pdf',500,null,'Document',null,null)", [sharedA]),
        /permission/i
      );
      await assert.rejects(db.query('select public.delete_file_record($1,$2)', [fileShared, sharedA]), /permission/i);

      await login(alice);
      await assert.rejects(db.query('select public.delete_file_record($1,$2)', [filePersonal, sharedA]), /not found|permission/i);
    });
  } finally {
    await admin();
    await db.close();
  }
});
