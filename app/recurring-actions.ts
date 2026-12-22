'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export async function createRecurringAction(input: {
  spaceId: string;
  title: string;
  merchant: string;
  expenseType: string;
  category: string;
  paymentMethod: string;
  notes: string;
  amountMinor: number;
  paidBy: string;
  participantIds: string[];
  frequency: string;
  intervalDays: number | null;
  startDate: string;
  endDate: string | null;
  reminderOffsetDays: number;
  autoRecord: boolean;
  isEmi: boolean;
  emiTotalInstallments: number | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('create_recurring_expense', {
    p_space_id: input.spaceId,
    p_title: input.title,
    p_merchant: input.merchant,
    p_expense_type: input.expenseType,
    p_category: input.category,
    p_payment_method: input.paymentMethod,
    p_notes: input.notes,
    p_amount_minor: input.amountMinor,
    p_paid_by: input.paidBy,
    p_participant_ids: input.participantIds,
    p_frequency: input.frequency,
    p_interval_days: input.intervalDays,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reminder_offset_days: input.reminderOffsetDays,
    p_auto_record: input.autoRecord,
    p_is_emi: input.isEmi,
    p_emi_total_installments: input.emiTotalInstallments,
  });

  if (error || !data) return { ok: false, error: error?.message || 'Could not create recurring schedule.' };
  revalidatePath(`/spaces/${input.spaceId}/expenses/recurring`);
  return { ok: true, id: String(data) };
}

export async function setRecurringStatusAction(spaceId: string, recurringId: string, status: 'active' | 'paused' | 'ended') {
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_recurring_status', {
    p_space_id: spaceId,
    p_recurring_id: recurringId,
    p_status: status,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/expenses/recurring`);
  return { ok: true as const };
}

export async function recordRecurringAction(spaceId: string, recurringId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('record_recurring_occurrence', {
    p_space_id: spaceId,
    p_recurring_id: recurringId,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/expenses/recurring`);
  revalidatePath(`/spaces/${spaceId}/expenses`);
  if (!data) {
    return { ok: false as const, error: 'A participant is no longer in this space. Schedule flagged for review.' };
  }
  return { ok: true as const, expenseId: String(data) };
}

export async function skipRecurringAction(spaceId: string, recurringId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('skip_recurring_occurrence', {
    p_space_id: spaceId,
    p_recurring_id: recurringId,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/expenses/recurring`);
  return { ok: true as const };
}

export async function updateRecurringWithSplitsAction(input: {
  spaceId: string;
  recurringId: string;
  title: string;
  merchant: string;
  expenseType: string;
  amountMinor: number;
  paidBy: string;
  participantIds: string[];
  splitMode: string;
  splitInputs: unknown[];
  frequency: string;
  reminderOffsetDays: number;
  autoRecord: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_recurring_expense_with_splits', {
    p_space_id: input.spaceId,
    p_recurring_id: input.recurringId,
    p_title: input.title,
    p_merchant: input.merchant,
    p_expense_type: input.expenseType,
    p_amount_minor: input.amountMinor,
    p_paid_by: input.paidBy,
    p_participant_ids: input.participantIds,
    p_split_mode: input.splitMode,
    p_split_inputs: input.splitInputs,
    p_frequency: input.frequency,
    p_reminder_offset_days: input.reminderOffsetDays,
    p_auto_record: input.autoRecord,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/spaces/${input.spaceId}/expenses/recurring`);
  return { ok: true };
}

export async function createRecurringWithSplitsAction(input: {
  spaceId: string;
  title: string;
  merchant: string;
  expenseType: string;
  category: string;
  paymentMethod: string;
  notes: string;
  amountMinor: number;
  paidBy: string;
  splitMode: string;
  splitInputs: unknown[];
  frequency: string;
  intervalDays: number | null;
  startDate: string;
  endDate: string | null;
  reminderOffsetDays: number;
  autoRecord: boolean;
  isEmi: boolean;
  emiTotalInstallments: number | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('create_recurring_expense_with_splits', {
    p_space_id: input.spaceId,
    p_title: input.title,
    p_merchant: input.merchant,
    p_expense_type: input.expenseType,
    p_category: input.category,
    p_payment_method: input.paymentMethod,
    p_notes: input.notes,
    p_amount_minor: input.amountMinor,
    p_paid_by: input.paidBy,
    p_split_mode: input.splitMode,
    p_split_inputs: input.splitInputs,
    p_frequency: input.frequency,
    p_interval_days: input.intervalDays,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reminder_offset_days: input.reminderOffsetDays,
    p_auto_record: input.autoRecord,
    p_is_emi: input.isEmi,
    p_emi_total_installments: input.emiTotalInstallments,
  });

  if (error || !data) return { ok: false, error: error?.message || 'Could not create recurring schedule.' };
  revalidatePath(`/spaces/${input.spaceId}/expenses/recurring`);
  return { ok: true, id: String(data) };
}
