'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export interface DuplicateMatch {
  expense_id: string;
  title: string;
  merchant: string;
  amount_minor: number;
  currency: string;
  spent_on: string;
  match_reasons: string[];
}

export async function createScannedExpenseAction(input: {
  spaceId: string;
  title: string;
  merchant: string;
  category: string;
  notes: string;
  amountMinor: number;
  spentOn: string;
  paidBy: string;
  participantIds: string[];
  idempotencyKey: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('create_expense', {
    p_space_id: input.spaceId,
    p_kind: 'expense',
    p_title: input.title.trim(),
    p_merchant: input.merchant.trim(),
    p_category: input.category.trim() || 'General',
    p_notes: input.notes.trim(),
    p_amount_minor: input.amountMinor,
    p_spent_on: input.spentOn,
    p_paid_by: input.paidBy,
    p_participants: input.participantIds,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error || !data) return { ok: false, error: error?.message || 'Could not save expense.' };
  revalidatePath(`/spaces/${input.spaceId}/expenses`);
  return { ok: true, id: String(data) };
}

export async function checkDuplicateExpensesAction(input: {
  spaceId: string;
  amountMinor: number | null;
  spentOn: string | null;
  merchant: string;
  txReference: string | null;
  sha256: string | null;
}): Promise<{ ok: true; matches: DuplicateMatch[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('find_duplicate_expenses', {
    p_space_id: input.spaceId,
    p_amount_minor: input.amountMinor,
    p_spent_on: input.spentOn || null,
    p_merchant: input.merchant.trim(),
    p_tx_reference: input.txReference?.trim() || null,
    p_sha256: input.sha256?.trim() || null,
  });

  if (error) return { ok: false, error: 'Could not check duplicates.' };
  return {
    ok: true,
    matches: (data ?? []).map((r: Record<string, unknown>) => ({
      expense_id: String(r.expense_id),
      title: String(r.title),
      merchant: String(r.merchant ?? ''),
      amount_minor: Number(r.amount_minor),
      currency: String(r.currency),
      spent_on: String(r.spent_on),
      match_reasons: Array.isArray(r.match_reasons) ? r.match_reasons.map(String) : [],
    })),
  };
}

export async function attachReceiptFileAction(input: {
  spaceId: string;
  expenseId: string;
  fileId: string;
  sha256: string | null;
  paymentMethod: string;
  txReference: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { error } = await supabase.rpc('attach_receipt_file', {
    p_space_id: input.spaceId,
    p_expense_id: input.expenseId,
    p_file_id: input.fileId,
    p_sha256: input.sha256?.trim() || null,
    p_payment_method: input.paymentMethod.trim(),
    p_tx_reference: input.txReference?.trim() || null,
  });

  if (error) return { ok: false, error: error.message || 'Could not attach receipt file.' };
  return { ok: true };
}
