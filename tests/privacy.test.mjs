import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// A disposable PostgreSQL engine running locally via WASM. We simulate
// Supabase's JWT identity helper and database roles; the actual RLS policies,
// constraints and RPCs are executed by PostgreSQL, not mocked.
test('Slice 1: database privacy and role enforcement', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const charlie = '33333333-3333-4333-8333-333333333333';
  const dto = ['Family','🏠','#2f6f6a','INR',300000];
  let personalA, personalB, shared;
  const admin = async () => { await db.exec('reset role'); };
  const login = async id => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };
  const visible = async () => (await db.query('select id from public.spaces order by id')).rows.map(r=>r.id);
  const personal = async () => (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
  const update = async (id, name='Edited') => db.query(
    'select public.update_space($1,$2,$3,$4,$5,$6)', [id,name,'📁','#2b6cb0','INR',500]);
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
    `);
    for (const id of [alice,bob,charlie]) await db.query('insert into auth.users values ($1)',[id]);
    await db.exec(await readFile(new URL('../supabase/migrations/001_foundation.sql',import.meta.url),'utf8'));

    await t.test('anonymous access and mutations are denied', async () => {
      await db.exec('set role anon');
      await assert.rejects(db.query('select * from public.spaces'), /permission denied/i);
      await assert.rejects(db.query('select public.ensure_personal_space()'), /permission denied/i);
      await admin();
    });
    await t.test('each signed-in user gets exactly one personal space', async () => {
      await login(alice);
      personalA = await personal();
      assert.equal(await personal(), personalA);
      assert.deepEqual(await visible(),[personalA]);
      await login(bob);
      personalB = await personal();
      assert.notEqual(personalA,personalB);
      assert.deepEqual(await visible(),[personalB]);
    });
    await t.test('a newly created shared space is visible only to its owner', async () => {
      await login(alice);
      shared = (await db.query('select public.create_space($1,$2,$3,$4,$5) as id',dto)).rows[0].id;
      assert.deepEqual(new Set(await visible()),new Set([personalA,shared]));
      await login(bob);
      assert.deepEqual(await visible(),[personalB]);
      assert.equal((await db.query('select * from public.spaces where id=$1',[personalA])).rows.length,0);
    });
    await t.test('outsiders cannot edit a private or shared space or add themselves', async () => {
      await login(bob);
      await assert.rejects(update(personalA),/not permitted/i);
      await assert.rejects(update(shared),/not permitted/i);
      await assert.rejects(db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'admin')",[shared,bob]), /permission denied/i);
      await assert.rejects(db.query("update public.spaces set owner_id=$1 where id=$2",[bob,personalA]), /permission denied/i);
    });
    await t.test('even privileged membership fixture cannot attach another person to Personal Space', async () => {
      await admin();
      await assert.rejects(db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'member')",[personalA,bob]),/foreign key/i);
      await assert.rejects(db.query("insert into public.space_members(space_id,space_kind,user_id,role) values($1,'personal',$2,'member')",[personalA,bob]),/check constraint/i);
    });
    await t.test('member can read only the invited shared space, not the owner’s personal space', async () => {
      await admin();
      await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'member')",[shared,bob]);
      await login(bob);
      assert.deepEqual(new Set(await visible()), new Set([personalB,shared]));
      assert.equal((await db.query('select * from public.space_members where space_id=$1',[shared])).rows.length,1);
      await assert.rejects(update(shared),/not permitted/i);
      await assert.rejects(db.query("update public.space_members set role='admin' where space_id=$1 and user_id=$2",[shared,bob]),/permission denied/i);
    });
    await t.test('viewer cannot edit and third-party cannot enumerate members', async () => {
      await admin();
      await db.query("update public.space_members set role='viewer' where space_id=$1 and user_id=$2",[shared,bob]);
      await login(bob);
      assert.ok((await visible()).includes(shared));
      await assert.rejects(update(shared),/not permitted/i);
      await login(charlie);
      assert.equal((await db.query('select * from public.space_members')).rows.length,0);
      assert.deepEqual(await visible(),[]);
    });
    await t.test('admin can edit shared settings but cannot edit a personal space', async () => {
      await admin();
      await db.query("update public.space_members set role='admin' where space_id=$1 and user_id=$2",[shared,bob]);
      await login(bob);
      await update(shared);
      assert.equal((await db.query('select name from public.spaces where id=$1',[shared])).rows[0].name,'Edited');
      await assert.rejects(update(personalA),/not permitted/i);
    });
    await t.test('revocation blocks further reads and settings edits', async () => {
      await admin();
      await db.query("update public.space_members set status='removed' where space_id=$1 and user_id=$2",[shared,bob]);
      await login(bob);
      assert.deepEqual(await visible(),[personalB]);
      await assert.rejects(update(shared),/not permitted/i);
    });
    await t.test('owner can edit settings but cannot rename Personal Space, change ownership, or delete it', async () => {
      await login(alice);
      await update(personalA,'Public room');
      const {rows:[row]}=await db.query('select name,icon,kind,budget_minor,color,owner_id from public.spaces where id=$1',[personalA]);
      assert.equal(row.name,'Personal Space');
      assert.equal(row.icon,'🔒');
      assert.equal(row.kind,'personal');
      assert.equal(Number(row.budget_minor),500);
      assert.equal(row.owner_id,alice);
      await assert.rejects(db.query('delete from public.spaces where id=$1',[personalA]),/permission denied/i);
      await assert.rejects(db.query('update public.spaces set kind=\'shared\' where id=$1',[personalA]),/permission denied/i);
    });
    await t.test('invalid values are rejected by the database', async () => {
      await assert.rejects(db.query('select public.create_space($1,$2,$3,$4,$5)', ['Bad','📁','#2f6f6a','INR',-1]),/check constraint/i);
      await assert.rejects(db.query('select public.create_space($1,$2,$3,$4,$5)', ['Bad','📁','#2f6f6a','BAD',0]),/check constraint/i);
    });
    await t.test('authenticated role without JWT identity cannot bootstrap data', async () => {
      await login('');
      assert.deepEqual(await visible(),[]);
      await assert.rejects(db.query('select public.ensure_personal_space()'),/Sign in required/i);
    });
  } finally { await admin(); await db.close(); }
});
