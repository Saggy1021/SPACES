import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateUnlockToken, hashLockSecret, verifyLockSecret } from '../lib/lock.ts';

test('Slice 14: scrypt lock hashing & constant-time verification', () => {
  const hash = hashLockSecret('123456');
  assert.ok(!hash.includes('123456'));
  assert.equal(verifyLockSecret('123456', hash), true);
  assert.equal(verifyLockSecret('654321', hash), false);

  const tok = generateUnlockToken();
  assert.equal(tok.raw.length, 64);
  assert.equal(tok.hash.length, 64);
  assert.notEqual(tok.raw, tok.hash);
});

test('Slice 14: Personal Space lock DB, rate-limit cooldown & short-lived sessions', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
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

    for (const file of [
      '001_foundation.sql',
      '020_personal_space_lock.sql',
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await t.test('secret hash table and server RPCs are inaccessible to clients', async () => {
      await login(alice);
      await assert.rejects(db.query('select * from spaces_private.personal_lock_settings'), /permission denied/i);
      await assert.rejects(db.query('select * from public.srv_get_lock_secret($1)', [alice]), /permission denied/i);
    });

    await t.test('5 failed attempts trigger 5-minute cooldown; unlock session clears on lock', async () => {
      await admin();
      await db.query("select public.srv_save_lock_settings($1, true, 'pin6', $2, 5)", [alice, hashLockSecret('123456')]);

      let last;
      for (let i = 0; i < 5; i++) {
        last = (await db.query('select * from public.srv_record_lock_failure($1)', [alice])).rows[0];
      }
      assert.equal(last.failed_attempts, 5);
      assert.ok(last.locked_until !== null);

      const tok = generateUnlockToken();
      await db.query('select public.srv_create_unlock_session($1, $2, 300)', [alice, tok.hash]);
      assert.equal((await db.query('select public.srv_verify_unlock_session($1, $2) as ok', [alice, tok.hash])).rows[0].ok, true);

      await db.query('select public.srv_clear_unlock_sessions($1)', [alice]);
      assert.equal((await db.query('select public.srv_verify_unlock_session($1, $2) as ok', [alice, tok.hash])).rows[0].ok, false);
    });
  } finally {
    await db.close();
  }
});
