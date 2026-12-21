'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { SplitAllocationResult, SplitMethod } from '@/lib/splits';

export async function saveExpenseSplitsAction(input: {
  spaceId: string;
  expenseId: string;
  splitMethod: SplitMethod;
  allocations: SplitAllocationResult[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { error } = await supabase.rpc('save_expense_splits', {
    p_space_id: input.spaceId,
    p_expense_id: input.expenseId,
    p_split_method: input.splitMethod,
    p_allocations: input.allocations,
  });

  if (error) return { ok: false, error: error.message || 'Could not save split allocations.' };
  revalidatePath(`/spaces/${input.spaceId}/expenses`);
  revalidatePath(`/spaces/${input.spaceId}/settle-up`);
  return { ok: true };
}
