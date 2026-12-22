import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCsvMapping, parseBankStatementCsv, parseCsvMatrix } from '../lib/csv-import.ts';

test('Slice 11: bank statement CSV parser handles Indian numbers, quotes, balance exclusion & direction', () => {
  const csv = [
    'Txn Date,Narration,Debit,Credit,Balance,Ref No',
    '21/12/2026,"UPI-Zomato, Bangalore","1,250.50","","45,000.00",UTR001',
    '22/12/2026,"Salary Credit","","1,25,000.00","1,70,000.00",UTR002',
    '22/12/2026,"Refund Amazon","","499.00","1,70,499.00",UTR003',
    '22/12/2026,"Self transfer to savings","5,000.00","","1,65,499.00",UTR004',
  ].join('\n');

  const matrix = parseCsvMatrix(csv);
  assert.equal(matrix.length, 5);

  const mapping = detectCsvMapping(matrix[0]);
  assert.equal(mapping.dateCol, 0);
  assert.equal(mapping.descCol, 1);
  assert.equal(mapping.debitCol, 2);
  assert.equal(mapping.creditCol, 3);
  assert.equal(mapping.amountCol, -1); // Running Balance is NEVER picked as amount
  assert.equal(mapping.refCol, 5);

  const rows = parseBankStatementCsv(matrix, mapping, true);
  assert.equal(rows.length, 4);

  // Debit auto-selected
  assert.equal(rows[0].direction, 'debit');
  assert.equal(rows[0].amountMinor, 125050);
  assert.equal(rows[0].spentOn, '2026-12-21');
  assert.equal(rows[0].category, 'Food & Dining');
  assert.equal(rows[0].selected, true);

  // Credit NOT auto-selected
  assert.equal(rows[1].direction, 'credit');
  assert.equal(rows[1].amountMinor, 12500000);
  assert.equal(rows[1].selected, false);

  // Refund NOT auto-selected
  assert.equal(rows[2].direction, 'refund');
  assert.equal(rows[2].selected, false);

  // Transfer NOT auto-selected
  assert.equal(rows[3].direction, 'transfer');
  assert.equal(rows[3].selected, false);
});
