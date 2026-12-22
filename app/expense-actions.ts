'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { isValidDateISO, parseAmountMinor } from '@/lib/expenses';

export type ExpenseActionState = { error: string; ok?: boolean };
const f = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

function friendlyError(code?: string, message?: string) {
  if (code === '42P01' || code === '42883' || /does not exist/i.test(message || '')) {
    return 'Run supabase/migrations/002_expenses.sql in Supabase SQL Editor first.';
  }
  if (code === '42501') return 'You do not have permission for this action.';
  if (message && /Currency mismatch|Settlement|cannot be moved|at least one participant/i.test(message)) {
    return message;
  }
  return message || 'Could not save. Please check your entries and try again.';
}

export async function createExpenseAction(
  _prev: ExpenseActionState,
  form: FormData
): Promise<ExpenseActionState> {
  const spaceId = f(form, 'space_id');
  const title = f(form, 'title');
  const merchant = f(form, 'merchant');
  const category = f(form, 'category') || 'General';
  const notes = f(form, 'notes');
  const spentOn = f(form, 'spent_on');
  const paidBy = f(form, 'paid_by');
  const idempotencyKey = f(form, 'idempotency_key') || null;
  const amountMinor = parseAmountMinor(f(form, 'amount'));
  const participants = form.getAll('participants').map(v => String(v).trim()).filter(isUUID);

  if (!isUUID(spaceId)) return { error: 'Invalid space.' };
  if (!title || title.length > 80) return { error: 'Enter a title up to 80 characters.' };
  if (amountMinor === null) return { error: 'Enter a positive amount with up to two decimals.' };
  if (!isValidDateISO(spentOn)) return { error: 'Choose a valid date.' };
  if (!isUUID(paidBy)) return { error: 'Choose who paid.' };
  if (participants.length === 0) return { error: 'Select at least one participant.' };

  try {
    const client = await createClient();
    const { data: { user }, error: authErr } = await client.auth.getUser();
    if (authErr || !user) return { error: 'Session expired. Sign in again.' };

    const splitMethod = f(form, 'split_method') || 'equal';
    const allocationsRaw = f(form, 'allocations_json');
    let parsedAllocs: unknown = null;
    if (allocationsRaw) {
      try { parsedAllocs = JSON.parse(allocationsRaw); } catch { return { error: 'Invalid split allocations.' }; }
    }

    const { error } = parsedAllocs && Array.isArray(parsedAllocs)
      ? await client.rpc('create_expense_with_splits', {
          p_space_id: spaceId,
          p_title: title,
          p_merchant: merchant,
          p_category: category,
          p_notes: notes,
          p_amount_minor: amountMinor,
          p_spent_on: spentOn,
          p_paid_by: paidBy,
          p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
          p_split_method: splitMethod,
          p_allocations: parsedAllocs,
        })
      : await client.rpc('create_expense', {
          p_space_id: spaceId,
          p_kind: 'expense',
          p_title: title,
          p_merchant: merchant,
          p_category: category,
          p_notes: notes,
          p_amount_minor: amountMinor,
          p_spent_on: spentOn,
          p_paid_by: paidBy,
          p_participants: participants,
          p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
        });
    if (error) return { error: friendlyError(error.code, error.message) };
  } catch {
    return { error: 'Connection failed. Please try again.' };
  }

  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  revalidatePath(`/spaces/${spaceId}/settle-up`);
  redirect(`/spaces/${spaceId}/expenses`);
}

export async function updateExpenseAction(
  _prev: ExpenseActionState,
  form: FormData
): Promise<ExpenseActionState> {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  const title = f(form, 'title');
  const merchant = f(form, 'merchant');
  const category = f(form, 'category') || 'General';
  const notes = f(form, 'notes');
  const spentOn = f(form, 'spent_on');
  const paidBy = f(form, 'paid_by');
  const amountMinor = parseAmountMinor(f(form, 'amount'));
  const participants = form.getAll('participants').map(v => String(v).trim()).filter(isUUID);

  if (!isUUID(id) || !isUUID(spaceId)) return { error: 'Invalid expense.' };
  if (!title || title.length > 80) return { error: 'Enter a title up to 80 characters.' };
  if (amountMinor === null) return { error: 'Enter a positive amount with up to two decimals.' };
  if (!isValidDateISO(spentOn)) return { error: 'Choose a valid date.' };
  if (!isUUID(paidBy)) return { error: 'Choose who paid.' };
  if (participants.length === 0) return { error: 'Select at least one participant.' };

  try {
    const client = await createClient();
    const { data: { user }, error: authErr } = await client.auth.getUser();
    if (authErr || !user) return { error: 'Session expired. Sign in again.' };

    const splitMethod = f(form, 'split_method') || 'equal';
    const allocationsRaw = f(form, 'allocations_json');
    let parsedAllocs: unknown = null;
    if (allocationsRaw) {
      try { parsedAllocs = JSON.parse(allocationsRaw); } catch { return { error: 'Invalid split allocations.' }; }
    }

    const { error } = parsedAllocs && Array.isArray(parsedAllocs)
      ? await client.rpc('update_expense_with_splits', {
          p_id: id,
          p_space_id: spaceId,
          p_title: title,
          p_merchant: merchant,
          p_category: category,
          p_notes: notes,
          p_amount_minor: amountMinor,
          p_spent_on: spentOn,
          p_paid_by: paidBy,
          p_split_method: splitMethod,
          p_allocations: parsedAllocs,
        })
      : await client.rpc('update_expense', {
          p_id: id,
          p_space_id: spaceId,
          p_title: title,
          p_merchant: merchant,
          p_category: category,
          p_notes: notes,
          p_amount_minor: amountMinor,
          p_spent_on: spentOn,
          p_paid_by: paidBy,
          p_participants: participants,
        });
    if (error) return { error: friendlyError(error.code, error.message) };
  } catch {
    return { error: 'Connection failed. Please try again.' };
  }

  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  revalidatePath(`/spaces/${spaceId}/settle-up`);
  redirect(`/spaces/${spaceId}/expenses`);
}

export async function deleteExpenseAction(form: FormData) {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  if (!isUUID(id) || !isUUID(spaceId)) redirect('/');

  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/');

  const { error } = await client.rpc('delete_expense', { p_id: id, p_space_id: spaceId });
  if (error) redirect(`/spaces/${spaceId}/expenses?error=${encodeURIComponent(friendlyError(error.code, error.message))}`);

  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  revalidatePath(`/spaces/${spaceId}/settle-up`);
  redirect(`/spaces/${spaceId}/expenses`);
}

export async function duplicateExpenseAction(form: FormData) {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  if (!isUUID(id) || !isUUID(spaceId)) redirect('/');

  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/');

  const { data: orig } = await client.from('expenses').select('*').eq('id', id).eq('space_id', spaceId).maybeSingle();
  const { data: origSplits } = await client.from('expense_splits').select('user_id').eq('expense_id', id).eq('space_id', spaceId);
  if (!orig || !origSplits || origSplits.length === 0) redirect(`/spaces/${spaceId}/expenses`);

  await client.rpc('create_expense', {
    p_space_id: spaceId,
    p_kind: 'expense',
    p_title: `${orig.title} (Copy)`.slice(0, 80),
    p_merchant: orig.merchant,
    p_category: orig.category === 'Settlement' ? 'General' : orig.category,
    p_notes: orig.notes,
    p_amount_minor: Number(orig.amount_minor),
    p_spent_on: orig.spent_on,
    p_paid_by: orig.paid_by,
    p_participants: origSplits.map(s => s.user_id),
    p_idempotency_key: crypto.randomUUID(),
  });

  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  redirect(`/spaces/${spaceId}/expenses`);
}

export async function recordSettlementAction(
  _prev: ExpenseActionState,
  form: FormData
): Promise<ExpenseActionState> {
  const spaceId = f(form, 'space_id');
  const fromUser = f(form, 'from_user');
  const toUser = f(form, 'to_user');
  const spentOn = f(form, 'spent_on');
  const notes = f(form, 'notes');
  const idempotencyKey = f(form, 'idempotency_key') || null;
  const amountMinor = parseAmountMinor(f(form, 'amount'));

  if (!isUUID(spaceId) || !isUUID(fromUser) || !isUUID(toUser)) return { error: 'Invalid settlement participants.' };
  if (fromUser === toUser) return { error: 'Payer and recipient must be different people.' };
  if (amountMinor === null) return { error: 'Enter a positive settlement amount.' };
  if (!isValidDateISO(spentOn)) return { error: 'Choose a valid date.' };

  try {
    const client = await createClient();
    const { data: { user }, error: authErr } = await client.auth.getUser();
    if (authErr || !user) return { error: 'Session expired. Sign in again.' };

    const { error } = await client.rpc('create_expense', {
      p_space_id: spaceId,
      p_kind: 'settlement',
      p_title: 'Settlement payment',
      p_merchant: '',
      p_category: 'Settlement',
      p_notes: notes,
      p_amount_minor: amountMinor,
      p_spent_on: spentOn,
      p_paid_by: fromUser,
      p_participants: [toUser],
      p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
    });
    if (error) return { error: friendlyError(error.code, error.message) };
  } catch {
    return { error: 'Connection failed. Please try again.' };
  }

  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/settle-up`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  return { error: '', ok: true };
}

export async function transferExpenseAction(
  _prev: ExpenseActionState,
  form: FormData
): Promise<ExpenseActionState> {
  const expenseId = f(form, 'expense_id');
  const sourceSpaceId = f(form, 'source_space_id');
  const destSpaceId = f(form, 'dest_space_id');
  const mode = f(form, 'mode') === 'move' ? 'move' : 'copy';
  const paidBy = f(form, 'paid_by');
  const confirmed = f(form, 'confirm_privacy') === 'on';
  const idempotencyKey = f(form, 'idempotency_key');
  const participants = form.getAll('participants').map(v => String(v).trim()).filter(isUUID);

  if (!isUUID(expenseId) || !isUUID(sourceSpaceId) || !isUUID(destSpaceId)) {
    return { error: 'Choose a valid expense and destination space.' };
  }
  if (!confirmed) {
    return { error: 'Confirm the privacy notice before transferring.' };
  }
  if (!isUUID(paidBy) || participants.length === 0) {
    return { error: 'Confirm the payer and at least one participant.' };
  }
  if (!idempotencyKey || idempotencyKey.length < 8) {
    return { error: 'Transfer token missing. Reload and try again.' };
  }

  try {
    const client = await createClient();
    const { data: { user }, error: authErr } = await client.auth.getUser();
    if (authErr || !user) return { error: 'Session expired. Sign in again.' };

    const { error } = await client.rpc('transfer_expense', {
      p_expense_id: expenseId,
      p_source_space_id: sourceSpaceId,
      p_dest_space_id: destSpaceId,
      p_mode: mode,
      p_paid_by: paidBy,
      p_participants: participants,
      p_idempotency_key: idempotencyKey,
    });
    if (error) return { error: friendlyError(error.code, error.message) };
  } catch {
    return { error: 'Connection failed. Please try again.' };
  }

  revalidatePath(`/spaces/${sourceSpaceId}`);
  revalidatePath(`/spaces/${sourceSpaceId}/expenses`);
  revalidatePath(`/spaces/${destSpaceId}`);
  revalidatePath(`/spaces/${destSpaceId}/expenses`);
  redirect(`/spaces/${destSpaceId}/expenses`);
}
