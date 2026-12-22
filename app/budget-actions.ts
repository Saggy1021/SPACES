'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export async function upsertBudgetAction(input: {
  spaceId: string;
  category: string;
  monthKey: string;
  limitMinor: number;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('upsert_category_budget', {
    p_space_id: input.spaceId,
    p_category: input.category,
    p_month_key: input.monthKey,
    p_limit_minor: input.limitMinor,
  });
  if (error || !data) return { ok: false, error: error?.message || 'Could not save budget.' };
  revalidatePath(`/spaces/${input.spaceId}/budgets`);
  revalidatePath(`/spaces/${input.spaceId}`);
  return { ok: true, id: String(data) };
}

export async function deleteBudgetAction(spaceId: string, budgetId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_category_budget', {
    p_space_id: spaceId,
    p_budget_id: budgetId,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/budgets`);
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true as const };
}

export async function copyPreviousMonthBudgetsAction(
  spaceId: string,
  sourceMonth: string,
  targetMonth: string
) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('copy_budgets_from_month', {
    p_space_id: spaceId,
    p_source_month: sourceMonth,
    p_target_month: targetMonth,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/budgets`);
  return { ok: true as const, copied: Number(data ?? 0) };
}
