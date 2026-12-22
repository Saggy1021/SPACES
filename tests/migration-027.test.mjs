import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { generateUnlockToken, hashLockSecret } from '../lib/lock.ts';

test('Migration 027: session-specific lock and guarded broker/transfer operations', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const sessionA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const sessionB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const sessionC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const query = (sql,args=[]) => db.query(sql,args);
  const first = async (sql,args=[]) => (await query(sql,args)).rows[0];
  const admin = async () => { await db.exec('reset role'); };
  const login = async (id, sid, token = null) => {
    await admin();
    await query("select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false), set_config('request.headers',$3,false)",
      [id || '', JSON.stringify({sub:id, session_id:sid}), JSON.stringify(token ? {'x-spaces-unlock':token} : {})]);
    await db.exec(id ? 'set role authenticated' : 'set role service_role');
  };
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb);
      create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id));
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated,service_role;
      grant execute on function auth.uid() to anon,authenticated,service_role;
    `);
    await query("insert into auth.users values ($1,'alice@test.local','{}'),($2,'bob@test.local','{}')",[alice,bob]);
    await query("insert into auth.sessions values ($1,$2),($3,$2),($4,$5)",[sessionA,alice,sessionB,sessionC,bob]);
    const dir = new URL('../supabase/migrations/',import.meta.url);
    for (const name of (await readdir(dir)).filter(n=>/^\d+.*\.sql$/.test(n)).sort()) await db.exec(await readFile(new URL(name,dir),'utf8'));

    await login(alice,sessionA);
    const personal = (await first('select public.ensure_personal_space() id')).id;
    const shared = (await first("select public.create_space('Home','H','#2f6f6a','INR',0) id")).id;
    const expense = (await first("select public.create_expense($1,'expense','Secret','','General','',5000,'2026-12-22',$2,$3,'m27-exp-1') id",[personal,alice,[alice]])).id;
    await admin();
    const note = (await first("insert into public.notes(space_id,kind,title,body,created_by) values($1,'note','Private','secret',$2) returning id",[personal,alice])).id;
    await query("insert into public.space_drive_folders(space_id,owner_id,space_folder_id) values($1,$2,'private-folder')",[personal,alice]);
    const pinHash = hashLockSecret('123456');
    await login(null,null);
    await query("select public.srv_save_bound_lock_settings($1,0,true,'pin6',$2,5)",[alice,pinHash]);
    const reserve = () => first('select * from public.srv_reserve_lock_attempt($1)',[alice]);
    const reserved = await reserve();
    const proof = generateUnlockToken();
    const issue = (session,hash,version) => first('select public.srv_create_bound_unlock_session($1,$2,$3,$4) ttl',[alice,session,hash,version]);
    assert.equal((await issue(sessionA,proof.hash,reserved.lock_version)).ttl,300);
    const allowed = async (id,write=false) => (await first('select public.check_space_access($1,$2) ok',[id,write])).ok;
    const copyExpense = () => query("select public.transfer_expense($1,$2,$3,'copy',$4,$5,'m27-copy-e')",[expense,personal,shared,alice,[alice]]);
    const copyNote = () => query("select public.transfer_note($1,$2,$3,'copy',false,'m27-copy-n')",[note,personal,shared]);
    const register = (session,hash,driveId='drive-1',key='m27-file-1',space=personal,actor=alice) =>
      first("select public.srv_register_verified_file($1,$2,$3,$4,$5,'folder','a.pdf','application/pdf',100,$6,'Document',null,$7) id",[actor,session,hash,space,driveId,'a'.repeat(64),key]);

    await t.test('No proof, cross-session proof, cross-account proof and malformed claim deny private reads and copy RPCs',async()=>{
      for (const [uid,session,token] of [[alice,sessionA,null],[alice,sessionB,proof.raw],[alice,'invalid',proof.raw],[bob,sessionC,proof.raw]]) {
        await login(uid,session,token);
        assert.equal(await allowed(personal),false);
        assert.equal((await query('select * from public.expenses where space_id=$1',[personal])).rows.length,0);
        assert.equal((await query('select * from public.space_drive_folders where space_id=$1',[personal])).rows.length,0);
        await assert.rejects(copyExpense(),/locked|permitted/i);
        await assert.rejects(copyNote(),/locked|permitted/i);
      }
      await login(alice,sessionB);
      assert.equal(await allowed(shared,true),true);
      await assert.rejects(query("select public.update_space($1,'Personal','P','#2f6f6a','INR',100)",[personal]),/locked/i);
    });
    await t.test('Original verified session restores reads, writes and copy with existing accounting',async()=>{
      await login(alice,sessionA,proof.raw);
      assert.equal(await allowed(personal,true),true);
      assert.ok((await first('select public.get_personal_unlock_deadline($1) deadline',[personal])).deadline);
      assert.equal((await query('select * from public.expenses where space_id=$1',[personal])).rows.length,1);
      await copyExpense(); await copyNote();
      assert.equal((await query('select * from public.expenses where space_id=$1',[shared])).rows.length,1);
      assert.equal((await query('select * from public.notes where space_id=$1',[shared])).rows.length,1);
    });
    await t.test('Service broker enforces session and lock proof, returns actual id on matching retry',async()=>{
      await login(null,null);
      await assert.rejects(register(sessionB,proof.hash),/locked/i);
      await assert.rejects(register(sessionA,null),/locked/i);
      await assert.rejects(register(sessionC,proof.hash),/invalid login/i);
      assert.equal((await register(sessionA,proof.hash)).id,'drive-1');
      assert.equal((await register(sessionA,proof.hash,'drive-retry')).id,'drive-1');
      await admin();
      const privateFile = (await first("select id from public.files where drive_file_id='drive-1'")).id;
      await login(null,null);
      await assert.rejects(query("select public.srv_register_verified_file($1,$2,$3,$4,'copy','folder','a.pdf','application/pdf',100,$5,'Document',null,'m27-transfer-file',$6,false)",[alice,sessionB,proof.hash,shared,'a'.repeat(64),privateFile]),/source personal space locked/i);
      await assert.rejects(query("select public.srv_register_file($1,$2,'x','x','a.pdf','application/pdf',100,null,'Document',null,'legacy-key')",[alice,personal]),/permission denied/i);
      await login(alice,sessionA,proof.raw);
      await assert.rejects(register(sessionA,proof.hash),/permission denied/i);
    });
    await t.test('Revoked login session, Lock Now and stale credential version fail closed',async()=>{
      await admin();
      await query('delete from auth.sessions where id=$1',[sessionA]);
      await login(alice,sessionA,proof.raw);
      assert.equal(await allowed(personal),false);
      await admin();
      await query('insert into auth.sessions values($1,$2)',[sessionA,alice]);
      await login(null,null);
      const stale = await reserve();
      await query('select public.srv_clear_unlock_sessions($1)',[alice]);
      await assert.rejects(issue(sessionA,generateUnlockToken().hash,stale.lock_version),/stale/i);
      await assert.rejects(register(sessionA,proof.hash),/locked/i);
      await login(alice,sessionA,proof.raw);
      assert.equal(await allowed(personal),false);
    });
    await t.test('Expired proof fails page, RPC and broker checks',async()=>{
      await login(null,null);
      const fresh=await reserve(); const token=generateUnlockToken();
      await issue(sessionA,token.hash,fresh.lock_version);
      await admin();
      await query("update spaces_private.personal_unlock_sessions set expires_at=now()-interval '1 second' where token_hash=$1",[token.hash]);
      await login(alice,sessionA,token.raw);
      assert.equal(await allowed(personal),false);
      await assert.rejects(query('select public.get_personal_unlock_deadline($1)',[personal]),/locked/i);
      await login(null,null);
      await assert.rejects(register(sessionA,token.hash),/locked/i);
    });
    await t.test('Account-wide attempt reservation denies sixth attempt and legacy issuer',async()=>{
      await admin();
      await query('update spaces_private.personal_lock_settings set failed_attempts=0,locked_until=null where user_id=$1',[alice]);
      await login(null,null);
      for(let i=0;i<5;i++) assert.equal((await reserve()).allowed,true);
      const blocked=await reserve(); assert.equal(blocked.allowed,false); assert.equal(blocked.secret_hash,null);
      await assert.rejects(query('select public.srv_create_unlock_session($1,$2,300)',[alice,proof.hash]),/permission denied/i);
      await assert.rejects(query("select public.srv_record_drive_permission($1,$2,'p1','active','')",[shared,bob]),/no active membership/i);
    });
  } finally { await db.close(); }
});
