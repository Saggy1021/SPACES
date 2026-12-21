import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

function daysInMonthUTC(year, monthIndex0) {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}
function computeNextOccurrence(dueDateISO, rule) {
  const [y, m, d] = dueDateISO.split('-').map(Number);
  if (rule === 'daily') return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  if (rule === 'weekly') return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  if (rule === 'monthly') {
    const ny = m === 12 ? y + 1 : y;
    const nm0 = m === 12 ? 0 : m;
    return `${ny}-${String(nm0 + 1).padStart(2, '0')}-${String(Math.min(d, daysInMonthUTC(ny, nm0))).padStart(2, '0')}`;
  }
  if (rule === 'yearly') {
    const ny = y + 1;
    return `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonthUTC(ny, m - 1))).padStart(2, '0')}`;
  }
  return null;
}
function escapeIcsText(raw) {
  return String(raw ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

test('Slice 4: notes, repeating reminders, calendar, .ics & RLS', async t => {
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

  let personalA, sharedHome, notePersonal, remRepeat;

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
    await db.exec(await readFile(new URL('../supabase/migrations/005_notes_calendar.sql', import.meta.url), 'utf8'));

    await login(alice);
    personalA = (await db.query('select public.ensure_personal_space() as id')).rows[0].id;
    sharedHome = (await db.query("select public.create_space('Home','🏠','#2f6f6a','INR',0) as id")).rows[0].id;

    await admin();
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'member')", [sharedHome, bob]);
    await db.query("insert into public.space_members(space_id,user_id,role) values($1,$2,'viewer')", [sharedHome, charlie]);

    await t.test('recurrence math handles month-end and leap-year boundaries', () => {
      assert.equal(computeNextOccurrence('2024-01-31', 'monthly'), '2024-02-29');
      assert.equal(computeNextOccurrence('2025-01-31', 'monthly'), '2025-02-28');
      assert.equal(computeNextOccurrence('2024-02-29', 'yearly'), '2025-02-28');
      assert.equal(computeNextOccurrence('2026-12-31', 'daily'), '2027-01-01');
      assert.equal(computeNextOccurrence('2026-12-28', 'weekly'), '2027-01-04');
    });

    await t.test('ICS escaping safely escapes delimiters and newlines', () => {
      assert.equal(escapeIcsText('Rent, water; power\nCall\\owner'), 'Rent\\, water\\; power\\nCall\\\\owner');
    });

    await t.test('Personal Space notes are strictly private to owner', async () => {
      await login(alice);
      notePersonal = (await db.query(
        "select public.create_note($1,'reminder','Passport check','Verify expiry','2026-12-30','09:00','1w_before','none','note-pers-1') as id",
        [personalA]
      )).rows[0].id;
      const dup = (await db.query(
        "select public.create_note($1,'reminder','Passport check','Verify expiry','2026-12-30','09:00','1w_before','none','note-pers-1') as id",
        [personalA]
      )).rows[0].id;
      assert.equal(dup, notePersonal);

      await login(bob);
      assert.equal((await db.query('select * from public.notes where space_id=$1', [personalA])).rows.length, 0);
      await assert.rejects(db.query('select public.delete_note($1,$2)', [notePersonal, personalA]), /permission|not found/i);
    });

    await t.test('completing a repeating reminder advances due_date instead of closing it', async () => {
      await login(alice);
      remRepeat = (await db.query(
        "select public.create_note($1,'reminder','Rent due','','2025-01-31',null,'1d_before','monthly','rem-rent-1') as id",
        [sharedHome]
      )).rows[0].id;

      await db.query("select public.complete_note($1,$2,'2025-02-28')", [remRepeat, sharedHome]);
      const row = (await db.query('select due_date::text, completed_at from public.notes where id=$1', [remRepeat])).rows[0];
      assert.equal(row.due_date, '2025-02-28');
      assert.equal(row.completed_at, null);
    });

    await t.test('viewer cannot create/delete; copy_schedule=false strips reminder schedule', async () => {
      await login(charlie);
      assert.equal((await db.query('select * from public.notes where space_id=$1', [sharedHome])).rows.length, 1);
      await assert.rejects(
        db.query("select public.create_note($1,'note','No','','2026-12-25',null,'none','none',null)", [sharedHome]),
        /permission/i
      );

      await login(alice);
      const copiedId = (await db.query(
        "select public.transfer_note($1,$2,$3,'copy',false,'ntrf-copy-1') as id",
        [notePersonal, personalA, sharedHome]
      )).rows[0].id;
      const copied = (await db.query('select kind, due_date, reminder_offset, repeat_rule from public.notes where id=$1', [copiedId])).rows[0];
      assert.equal(copied.kind, 'note');
      assert.equal(copied.due_date, null);
      assert.equal(copied.reminder_offset, 'none');
      assert.equal(copied.repeat_rule, 'none');
      // Original stays untouched in Personal Space
      assert.equal((await db.query('select id from public.notes where id=$1', [notePersonal])).rows.length, 1);
    });
  } finally {
    await admin();
    await db.close();
  }
});
