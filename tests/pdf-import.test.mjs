import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePdfStatementText } from '../lib/pdf-import.ts';

test('Slice 11B: multi-page PDF statement text extraction handles debits, credits & duplicates', () => {
  const pages = [
    '21/12/2026 Swiggy Bangalore 475.00 45,000.00 DR\n22/12/2026 Salary Deposit 1,25,000.00 1,70,000.00 CR',
    '22/12/2026 Amazon Refund 499.00 1,70,499.00 CR\n21/12/2026 Swiggy Bangalore 475.00 45,000.00 DR',
  ];

  const rows = parsePdfStatementText(pages);
  assert.equal(rows.length, 4);

  // First debit auto-selected
  assert.equal(rows[0].direction, 'debit');
  assert.equal(rows[0].amountMinor, 47500);
  assert.equal(rows[0].spentOn, '2026-12-21');
  assert.equal(rows[0].selected, true);

  // Credit & refund NOT auto-selected
  assert.equal(rows[1].direction, 'credit');
  assert.equal(rows[1].selected, false);
  assert.equal(rows[2].direction, 'refund');
  assert.equal(rows[2].selected, false);

  // Duplicate across page 2 flagged and NOT auto-selected
  assert.ok(rows[3].warnings.includes('Duplicate within batch'));
  assert.equal(rows[3].selected, false);
});
