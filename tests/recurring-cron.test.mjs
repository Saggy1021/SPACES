import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { advanceRecurringDate } from '../lib/recurring.ts';
import { calculateSplits } from '../lib/splits.ts';

test('Recurring cron route enforces Bearer CRON_SECRET auth', async () => {
  const src = await readFile(new URL('../app/api/notifications/cron/route.ts', import.meta.url), 'utf8');
  assert.match(src, /Bearer \$\{cronSecret\}/);
  assert.match(src, /status:\s*401/);
  assert.match(src, /auto_record/);
  assert.match(src, /needs_review/);
  assert.match(src, /idempotency_key/);
  assert.match(src, /recurring_occurrences/);
});

test('Recurring cron catch-up preserves month-end anchor across missed months', () => {
  let due = '2026-01-31';
  const visited = [];
  for (let i = 0; i < 3; i++) {
    visited.push(due);
    due = advanceRecurringDate(due, 'monthly', { anchorDay: 31 });
  }
  assert.deepEqual(visited, ['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('Recurring cron split helper allocates exact total with zero drift', () => {
  const res = calculateSplits(10000, 'equal', [
    { userId: 'u1' },
    { userId: 'u2' },
    { userId: 'u3' },
  ]);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.allocations.reduce((s, a) => s + a.share_minor, 0), 10000);
  }
});
