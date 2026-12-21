import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Standalone JS mirrors for pure accounting checks (keeps test runner zero-transpile)
function splitEquallyMinor(amountMinor, participantIds) {
  const clean = [...new Set(participantIds.filter(Boolean))].sort();
  const base = Math.floor(amountMinor / clean.length);
  const rem = amountMinor % clean.length;
  return clean.map((user_id, idx) => ({ user_id, share_minor: base + (idx < rem ? 1 : 0) }));
}
function computeBalances(expenses, splits) {
  const net = new Map();
  for (const e of expenses) net.set(e.paid_by, (net.get(e.paid_by) || 0) + Number(e.amount_minor));
  for (const s of splits) net.set(s.user_id, (net.get(s.user_id) || 0) - Number(s.share_minor));
  return net;
}
function suggestSettlements(netByUser, toleranceMinor = 50) {
  const creditors = [];
  const debtors = [];
  for (const [user, balance] of netByUser.entries()) {
    if (balance > toleranceMinor) creditors.push({ user, amt: balance });
    else if (balance < -toleranceMinor) debtors.push({ user, amt: -balance });
  }
  creditors.sort((a, b) => b.amt - a.amt || a.user.localeCompare(b.user));
  debtors.sort((a, b) => b.amt - a.amt || a.user.localeCompare(b.user));
  const out = [];
  let ci = 0, di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const pay = Math.min(creditors[ci].amt, debtors[di].amt);
    if (pay > toleranceMinor) out.push({ from: debtors[di].user, to: creditors[ci].user, amount_minor: pay });
    creditors[ci].amt -= pay;
    debtors[di].amt -= pay;
    if (creditors[ci].amt <= toleranceMinor) ci++;
    if (debtors[di].amt <= toleranceMinor) di++;
  }
  return out;
}
function csvCell(raw) {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

test('Slice 2: expenses, equal splits, balances, settlements, transfers & RLS', async t => {
  const db = new PGlite();
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const charlie = '33333333-3333-4333-8333-333333333333';
  const outsider = '44444444-4444-4444-8444-444444444444';

  const admin = async () => { await db.exec('reset role'); };
  const login = async id => {
    await admin();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };

  let personalA, sharedINR, sharedUSD, expPersonal, expShared, expBob;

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
    await db.query("insert into auth.users values ($1,'outsider@test.local','{\"full_name\":\"Outsider\"}')", [outsider]);

    await db.exec(await readFile(new URL('../supabase/migrations/001_foundation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/002_expenses.sql', import.meta.url), 'utf8'));

    // Bootstrap spaces and synthetic memberships via privileged test fixture
    await login(alice);
    personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    sharedINR = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',500000) as id")).rows[0].id;
    sharedUSD = (await db.query("select public.create_space('Trip','✈️','#c08a1a','USD',200000) as id")).rows[0].id;

    await admin();
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'member')", [sharedINR, bob]);
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'viewer')", [sharedINR, charlie]);

    await t.test('anonymous access to expenses and RPCs is denied', async () => {
      await db.exec('set role anon');
      await assert.rejects(db.query('select * from public.expenses'), /permission denied/i);
      await assert.rejects(db.query('select * from public.expense_splits'), /permission denied/i);
      await admin();
    });

    await t.test('Personal Space expenses are private to owner only', async () => {
      await login(alice);
      expPersonal = (await db.query(
        "select public.create_expense($1,'expense','Private coffee','Cafe','Food & Dining','',25000,'2026-12-21',$2,$3,'key-personal-001') as id",
        [personalA, alice, [alice]]
      )).rows[0].id;

      // Idempotent duplicate returns same ID
      const dupId = (await db.query(
        "select public.create_expense($1,'expense','Private coffee','Cafe','Food & Dining','',25000,'2026-12-21',$2,$3,'key-personal-001') as id",
        [personalA, alice, [alice]]
      )).rows[0].id;
      assert.equal(dupId, expPersonal);

      await login(bob);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [personalA])).rows.length, 0);
      await assert.rejects(
        db.query("select public.create_expense($1,'expense','Hack','','General','',100,'2026-12-21',$2,$3,null)", [personalA, bob, [bob]]),
        /permission/i
      );
      await assert.rejects(db.query('select public.delete_expense($1,$2)', [expPersonal, personalA]), /permission|not permitted|not found/i);
    });

    await t.test('equal split rounds remainder deterministically to sum exactly to amount', async () => {
      await login(alice);
      expShared = (await db.query(
        "select public.create_expense($1,'expense','Shared dinner','','Food & Dining','',100,'2026-12-21',$2,$3,'key-dinner-001') as id",
        [sharedINR, alice, [alice, bob, charlie]]
      )).rows[0].id;

      const splits = (await db.query('select user_id, share_minor from public.expense_splits where expense_id=$1 order by user_id', [expShared])).rows;
      assert.equal(splits.length, 3);
      assert.deepEqual(splits.map(s => Number(s.share_minor)), [34, 33, 33]);
      assert.equal(splits.reduce((sum, s) => sum + Number(s.share_minor), 0), 100);

      // Pure JS mirror matches DB exactly
      const jsSplits = splitEquallyMinor(100, [charlie, alice, bob]);
      assert.deepEqual(jsSplits.map(s => s.share_minor), [34, 33, 33]);
    });

    await t.test('viewer cannot create, edit, or delete; member can edit own only; owner can manage all', async () => {
      await login(charlie);
      assert.equal((await db.query('select * from public.expenses where space_id=$1', [sharedINR])).rows.length, 1);
      await assert.rejects(
        db.query("select public.create_expense($1,'expense','Viewer exp','','General','',500,'2026-12-21',$2,$3,null)", [sharedINR, charlie, [charlie]]),
        /permission/i
      );
      await assert.rejects(db.query('select public.delete_expense($1,$2)', [expShared, sharedINR]), /permission/i);

      // Member Bob creates his own expense
      await login(bob);
      expBob = (await db.query(
        "select public.create_expense($1,'expense','Groceries','','Groceries','',60000,'2026-12-21',$2,$3,'key-bob-001') as id",
        [sharedINR, bob, [alice, bob]]
      )).rows[0].id;

      // Bob cannot delete Alice's expense
      await assert.rejects(db.query('select public.delete_expense($1,$2)', [expShared, sharedINR]), /permission/i);

      // Bob CAN update his own expense
      await db.query(
        "select public.update_expense($1,$2,'Groceries Updated','','Groceries','',60000,'2026-12-21',$3,$4)",
        [expBob, sharedINR, bob, [alice, bob]]
      );

      // Outsider sees nothing
      await login(outsider);
      assert.equal((await db.query('select * from public.expenses')).rows.length, 0);
      assert.equal((await db.query('select * from public.list_space_members($1)', [sharedINR])).rows.length, 0);
    });

    await t.test('balance calculation and greedy settlement matching with 0.50 tolerance', async () => {
      await login(alice);
      const exps = (await db.query('select id, kind, amount_minor, paid_by from public.expenses where space_id=$1', [sharedINR])).rows;
      const splits = (await db.query('select expense_id, user_id, share_minor from public.expense_splits where space_id=$1', [sharedINR])).rows;
      const net = computeBalances(exps, splits);
      // Dinner: Alice paid 100 (shares: A=34, B=33, C=33)
      // Groceries: Bob paid 60000 (shares: A=30000, B=30000)
      assert.equal(net.get(alice), 100 - 34 - 30000);
      assert.equal(net.get(bob), 60000 - 33 - 30000);
      assert.equal(net.get(charlie), -33); // below 50 minor (0.50) tolerance!

      const sug = suggestSettlements(net, 50);
      assert.equal(sug.length, 1);
      assert.equal(sug[0].from, alice);
      assert.equal(sug[0].to, bob);
      assert.equal(sug[0].amount_minor, 29934);

      // Record settlement (excluded from spending totals)
      const stlId = (await db.query(
        "select public.create_expense($1,'settlement','Settlement','','General','UPI',29934,'2026-12-21',$2,$3,'key-stl-001') as id",
        [sharedINR, alice, [bob]]
      )).rows[0].id;
      const stlRow = (await db.query('select category from public.expenses where id=$1', [stlId])).rows[0];
      assert.equal(stlRow.category, 'Settlement');

      // Duplicate settlement key is idempotent
      const stlDup = (await db.query(
        "select public.create_expense($1,'settlement','Settlement','','General','UPI',29934,'2026-12-21',$2,$3,'key-stl-001') as id",
        [sharedINR, alice, [bob]]
      )).rows[0].id;
      assert.equal(stlDup, stlId);
    });

    await t.test('currency lock prevents changing space currency after expenses exist', async () => {
      await login(alice);
      await assert.rejects(
        db.query("select public.update_space($1,'Home','🏠','#2f6f6a','USD',500000)", [sharedINR]),
        /Currency cannot be changed/i
      );
    });

    await t.test('transfer_expense enforces Copy/Move rules, currency match, and idempotency', async () => {
      await login(alice);
      // Currency mismatch blocked (INR -> USD)
      await assert.rejects(
        db.query("select public.transfer_expense($1,$2,$3,'copy',$4,$5,'trf-usd-001')", [expPersonal, personalA, sharedUSD, alice, [alice]]),
        /Currency mismatch/i
      );
      // Moving a shared expense with debt is blocked
      await assert.rejects(
        db.query("select public.transfer_expense($1,$2,$3,'move',$4,$5,'trf-move-debt-001')", [expShared, sharedINR, personalA, alice, [alice]]),
        /cannot be moved/i
      );
      // Copying Personal -> Shared (INR -> INR) succeeds & keeps original unchanged
      const copiedId = (await db.query(
        "select public.transfer_expense($1,$2,$3,'copy',$4,$5,'trf-copy-001') as id",
        [expPersonal, personalA, sharedINR, alice, [alice]]
      )).rows[0].id;
      assert.notEqual(copiedId, expPersonal);
      assert.equal((await db.query('select id from public.expenses where id=$1', [expPersonal])).rows.length, 1);

      // Idempotent retry returns same copied ID
      const copiedAgain = (await db.query(
        "select public.transfer_expense($1,$2,$3,'copy',$4,$5,'trf-copy-001') as id",
        [expPersonal, personalA, sharedINR, alice, [alice]]
      )).rows[0].id;
      assert.equal(copiedAgain, copiedId);

      // Moving a single-person self-expense removes original after destination creation
      const selfExp = (await db.query(
        "select public.create_expense($1,'expense','Self item','','General','',5000,'2026-12-21',$2,$3,'key-self-move') as id",
        [personalA, alice, [alice]]
      )).rows[0].id;
      const movedId = (await db.query(
        "select public.transfer_expense($1,$2,$3,'move',$4,$5,'trf-move-001') as id",
        [selfExp, personalA, sharedINR, alice, [alice]]
      )).rows[0].id;
      assert.notEqual(movedId, selfExp);
      assert.equal((await db.query('select id from public.expenses where id=$1', [selfExp])).rows.length, 0);
      assert.equal((await db.query('select id from public.expenses where id=$1', [movedId])).rows.length, 1);
    });

    await t.test('cross-space ID tampering is rejected', async () => {
      await login(alice);
      await assert.rejects(
        db.query('select public.delete_expense($1,$2)', [expPersonal, sharedINR]),
        /not found|not permitted/i
      );
      await admin();
      await assert.rejects(
        db.query('insert into public.expense_splits(expense_id,space_id,user_id,share_minor) values($1,$2,$3,100)', [expPersonal, sharedINR, bob]),
        /foreign key/i
      );
    });

    await t.test('CSV sanitizer neutralizes spreadsheet formula prefixes', () => {
      assert.equal(csvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
      assert.equal(csvCell('+cmd|calc'), `"'+cmd|calc"`);
      assert.equal(csvCell('-100'), `"'-100"`);
      assert.equal(csvCell('@foo'), `"'@foo"`);
      assert.equal(csvCell('Groceries "Fresh"'), `"Groceries ""Fresh"""`);
    });
  } finally {
    await admin();
    await db.close();
  }
});
