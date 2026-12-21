export type SplitMethod = 'equal' | 'percentage' | 'exact' | 'shares';

export interface SplitParticipantInput {
  userId: string;
  /** Used by percentage (e.g. 33.33), exact (minor units), or shares (positive weight). */
  value?: number;
}

export interface SplitAllocationResult {
  user_id: string;
  share_minor: number;
  input_value?: number;
}

export type SplitCalculationOutcome =
  | { ok: true; method: SplitMethod; allocations: SplitAllocationResult[]; remainderMinor: 0 }
  | { ok: false; error: string; remainderMinor: number };

/**
 * Largest-remainder allocator using strictly integer math and stable userId tie-breaking.
 * Guarantees sum(allocations) === totalMinor exactly.
 */
function allocateByWeights(
  totalMinor: number,
  weighted: Array<{ userId: string; weight: number; inputValue?: number }>
): SplitAllocationResult[] {
  const sorted = [...weighted].sort((a, b) => a.userId.localeCompare(b.userId));
  const totalWeight = sorted.reduce((sum, item) => sum + item.weight, 0);

  const items = sorted.map((item, idx) => {
    const exactNum = BigInt(totalMinor) * BigInt(item.weight);
    const base = Number(exactNum / BigInt(totalWeight));
    const rem = Number(exactNum % BigInt(totalWeight));
    return { item, base, rem, idx };
  });

  const allocated = items.reduce((sum, i) => sum + i.base, 0);
  let left = totalMinor - allocated;

  // Deterministic tie-breaking: largest remainder first, then userId ascending
  const byRem = [...items].sort((a, b) =>
    b.rem !== a.rem ? b.rem - a.rem : a.item.userId.localeCompare(b.item.userId)
  );
  for (let i = 0; i < left; i++) {
    byRem[i % byRem.length].base += 1;
  }

  return items
    .sort((a, b) => a.item.userId.localeCompare(b.item.userId))
    .map(i => ({
      user_id: i.item.userId,
      share_minor: i.base,
      ...(i.item.inputValue !== undefined ? { input_value: i.item.inputValue } : {}),
    }));
}

export function calculateSplits(
  totalMinor: number,
  method: SplitMethod,
  participants: SplitParticipantInput[]
): SplitCalculationOutcome {
  if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
    return { ok: false, error: 'Expense amount must be a positive integer in minor units.', remainderMinor: 0 };
  }
  if (participants.length === 0) {
    return { ok: false, error: 'Select at least one participant.', remainderMinor: totalMinor };
  }
  const uniqueIds = new Set(participants.map(p => p.userId));
  if (uniqueIds.size !== participants.length) {
    return { ok: false, error: 'Duplicate participants are not allowed.', remainderMinor: totalMinor };
  }

  if (method === 'equal') {
    const allocations = allocateByWeights(
      totalMinor,
      participants.map(p => ({ userId: p.userId, weight: 1 }))
    );
    return { ok: true, method, allocations, remainderMinor: 0 };
  }

  if (method === 'percentage') {
    // Convert percentages to integer basis points (100.00% = 10000 bps)
    const bpsList = participants.map(p => {
      const pct = p.value ?? 0;
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return { userId: p.userId, bps: -1, pct };
      }
      return { userId: p.userId, bps: Math.round(pct * 100), pct };
    });
    if (bpsList.some(x => x.bps < 0)) {
      return { ok: false, error: 'Percentages must be between 0 and 100.', remainderMinor: totalMinor };
    }
    const totalBps = bpsList.reduce((sum, x) => sum + x.bps, 0);
    if (totalBps !== 10000) {
      return {
        ok: false,
        error: `Percentages must add up to exactly 100% (currently ${(totalBps / 100).toFixed(2)}%).`,
        remainderMinor: totalMinor - Math.round((totalMinor * totalBps) / 10000),
      };
    }
    const allocations = allocateByWeights(
      totalMinor,
      bpsList.map(x => ({ userId: x.userId, weight: x.bps, inputValue: x.pct }))
    );
    return { ok: true, method, allocations, remainderMinor: 0 };
  }

  if (method === 'exact') {
    const exactList = participants.map(p => {
      const minor = p.value ?? 0;
      if (!Number.isInteger(minor) || minor < 0) {
        return { userId: p.userId, minor: -1 };
      }
      return { userId: p.userId, minor };
    });
    if (exactList.some(x => x.minor < 0)) {
      return { ok: false, error: 'Exact amounts cannot be negative.', remainderMinor: totalMinor };
    }
    const sum = exactList.reduce((s, x) => s + x.minor, 0);
    if (sum !== totalMinor) {
      return {
        ok: false,
        error: 'Exact amounts must add up to the full expense total.',
        remainderMinor: totalMinor - sum,
      };
    }
    return {
      ok: true,
      method,
      allocations: exactList
        .sort((a, b) => a.userId.localeCompare(b.userId))
        .map(x => ({ user_id: x.userId, share_minor: x.minor, input_value: x.minor })),
      remainderMinor: 0,
    };
  }

  // method === 'shares'
  const shareList = participants.map(p => {
    const w = p.value ?? 0;
    if (!Number.isInteger(w) || w <= 0) {
      return { userId: p.userId, weight: 0 };
    }
    return { userId: p.userId, weight: w };
  });
  if (shareList.some(x => x.weight <= 0)) {
    return { ok: false, error: 'Share weights must be positive integers.', remainderMinor: totalMinor };
  }
  const allocations = allocateByWeights(
    totalMinor,
    shareList.map(x => ({ userId: x.userId, weight: x.weight, inputValue: x.weight }))
  );
  return { ok: true, method, allocations, remainderMinor: 0 };
}
