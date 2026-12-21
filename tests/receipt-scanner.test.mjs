import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { parseAmountToMinor, parseReceiptText } from '../lib/receipt-parser.ts';

test('Slice 7: receipt parser, Indian currency, statuses & missing fields', async t => {
  await t.test('parses Indian comma grouping accurately into minor units', () => {
    assert.equal(parseAmountToMinor('₹1,25,000.50'), 12500050);
    assert.equal(parseAmountToMinor('Rs. 1,499'), 149900);
    assert.equal(parseAmountToMinor('INR 450.00'), 45000);
    assert.equal(parseAmountToMinor(''), null);
    assert.equal(parseAmountToMinor('0.00'), null);
  });

  await t.test('extracts GPay/UPI receipt details and ignores balance/tax/discount', () => {
    const sample = `
      Google Pay
      Paid to Swiggy
      Sub Total: ₹500.00
      GST: ₹25.00
      Discount: ₹50.00
      Cashback earned: ₹20.00
      Total Paid: ₹475.00
      Available Balance: ₹45,000.00
      21 Dec 2026, 08:45 PM
      UPI Transaction ID: 435612345678
      Payment Successful
    `;
    const r = parseReceiptText(sample);
    assert.equal(r.amountMinor, 47500);
    assert.equal(r.currency, 'INR');
    assert.equal(r.merchant, 'Swiggy');
    assert.equal(r.category, 'Food & Dining');
    assert.equal(r.spentOn, '2026-12-21');
    assert.equal(r.spentTime, '20:45');
    assert.equal(r.paymentMethod, 'Google Pay (UPI)');
    assert.equal(r.txReference, '435612345678');
    assert.equal(r.status, 'succeeded');
  });

  await t.test('detects failed and pending payments with warnings', () => {
    const failed = parseReceiptText('PhonePe\nPaid to Amazon\n₹1,299.00\nTransaction Failed');
    assert.equal(failed.status, 'failed');
    assert.ok(failed.warnings.some(w => /FAILED/i.test(w)));

    const pending = parseReceiptText('Paytm\nPaid to Uber\n₹340.00\nPayment Pending');
    assert.equal(pending.status, 'pending');
    assert.ok(pending.warnings.some(w => /PENDING/i.test(w)));
  });

  await t.test('does not invent missing amounts, dates, currencies, or merchants', () => {
    const empty = parseReceiptText('hello blurry image');
    assert.equal(empty.amountMinor, null);
    assert.equal(empty.currency, null);
    assert.equal(empty.spentOn, null);
    assert.ok(empty.ambiguousFields.includes('amount'));
    assert.ok(empty.ambiguousFields.includes('currency'));
    assert.ok(empty.ambiguousFields.includes('date'));
  });
});

test('Slice 7: database receipt attachment, duplicate detection & RLS', async t => {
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
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }

    await login(alice);
    const personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    const sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    // Add viewer to sharedHome
    await admin();
    await db.query(
      "insert into public.space_members(space_id, space_kind, user_id, role, status) values($1,'shared',$2,'viewer','active')",
      [sharedHome, viewer]
    );

    const sha = 'a'.repeat(64);
    await login(alice);
    const expPersonal = (await db.query(
      "select public.create_expense($1,'expense','Swiggy','Swiggy','Food & Dining','',47500,'2026-12-21',$2,$3,'scan-key-001') as id",
      [personalA, alice, [alice]]
    )).rows[0].id;

    const expShared = (await db.query(
      "select public.create_expense($1,'expense','DMart','DMart','Groceries','',120000,'2026-12-21',$2,$3,'scan-key-002') as id",
      [sharedHome, alice, [alice]]
    )).rows[0].id;

    await admin();
    const fileId = (await db.query(
      "insert into public.files(space_id,drive_file_id,drive_owner_id,name,mime_type,size_bytes,sha256,category,uploaded_by) values($1,'drv_r1',$2,'receipt.jpg','image/jpeg',12345,$3,'Receipt',$2) returning id",
      [personalA, alice, sha]
    )).rows[0].id;

    await t.test('attaches receipt file in same space and rejects cross-space file', async () => {
      await login(alice);
      await db.query(
        "select public.attach_receipt_file($1,$2,$3,$4,'Google Pay (UPI)','UTR123456')",
        [personalA, expPersonal, fileId, sha]
      );
      await assert.rejects(
        db.query("select public.attach_receipt_file($1,$2,$3,$4,'UPI',null)", [sharedHome, expShared, fileId, sha]),
        /not found/i
      );
    });

    await t.test('duplicate detection is scoped strictly to authorised space', async () => {
      await login(alice);
      const hits = (await db.query(
        "select * from public.find_duplicate_expenses($1,47500,'2026-12-21','Swiggy','UTR123456',$2)",
        [personalA, sha]
      )).rows;
      assert.equal(hits.length, 1);
      assert.equal(hits[0].expense_id, expPersonal);
      assert.ok(hits[0].match_reasons.includes('sha256'));
      assert.ok(hits[0].match_reasons.includes('tx_reference'));

      // Bob cannot probe Alice's Personal Space for duplicates
      await login(bob);
      const bobHits = (await db.query(
        "select * from public.find_duplicate_expenses($1,47500,'2026-12-21','Swiggy','UTR123456',$2)",
        [personalA, sha]
      )).rows;
      assert.equal(bobHits.length, 0);
    });

    await t.test('viewer cannot attach receipts to shared expenses', async () => {
      await login(viewer);
      await assert.rejects(
        db.query("select public.attach_receipt_file($1,$2,null,null,'UPI',null)", [sharedHome, expShared]),
        /permission/i
      );
    });
  } finally {
    await db.close();
  }
});
