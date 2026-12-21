'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isUUID } from '@/lib/spaces';
import { computeNextOccurrence, type RepeatRule } from '@/lib/notes';

export type NoteActionState = { error: string };
const f = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function createNoteAction(_prev: NoteActionState, form: FormData): Promise<NoteActionState> {
  const spaceId = f(form, 'space_id');
  const kind = f(form, 'kind') || 'note';
  const title = f(form, 'title');
  const body = f(form, 'body');
  const dueDate = f(form, 'due_date') || null;
  const dueTime = f(form, 'due_time') || null;
  const reminderOffset = f(form, 'reminder_offset') || 'none';
  const repeatRule = f(form, 'repeat_rule') || 'none';
  const idempotencyKey = f(form, 'idempotency_key') || null;

  if (!isUUID(spaceId)) return { error: 'Invalid space.' };
  if (!title || title.length > 120) return { error: 'Enter a title up to 120 characters.' };

  try {
    const client = await createClient();
    const { error } = await client.rpc('create_note', {
      p_space_id: spaceId,
      p_kind: kind,
      p_title: title,
      p_body: body,
      p_due_date: dueDate,
      p_due_time: dueTime,
      p_reminder_offset: reminderOffset,
      p_repeat_rule: repeatRule,
      p_idempotency_key: idempotencyKey && idempotencyKey.length >= 8 ? idempotencyKey : null,
    });
    if (error) {
      return {
        error: error.code === '42883' ? 'Run supabase/migrations/005_notes_calendar.sql in Supabase SQL Editor first.' : error.message,
      };
    }
  } catch {
    return { error: 'Connection failed. Try again.' };
  }

  revalidatePath(`/spaces/${spaceId}/notes`);
  revalidatePath(`/spaces/${spaceId}/calendar`);
  revalidatePath('/notifications');
  redirect(`/spaces/${spaceId}/notes`);
}

export async function completeNoteAction(form: FormData) {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  const dueDate = f(form, 'due_date');
  const repeatRule = (f(form, 'repeat_rule') || 'none') as RepeatRule;
  if (!isUUID(id) || !isUUID(spaceId)) return;

  const nextDue = repeatRule !== 'none' && dueDate ? computeNextOccurrence(dueDate, repeatRule) : null;
  const client = await createClient();
  await client.rpc('complete_note', { p_id: id, p_space_id: spaceId, p_next_due_date: nextDue });

  revalidatePath(`/spaces/${spaceId}/notes`);
  revalidatePath(`/spaces/${spaceId}/calendar`);
  revalidatePath('/notifications');
}

export async function reopenNoteAction(form: FormData) {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  if (!isUUID(id) || !isUUID(spaceId)) return;
  const client = await createClient();
  await client.rpc('reopen_note', { p_id: id, p_space_id: spaceId });
  revalidatePath(`/spaces/${spaceId}/notes`);
  revalidatePath(`/spaces/${spaceId}/calendar`);
  revalidatePath('/notifications');
}

export async function deleteNoteAction(form: FormData) {
  const id = f(form, 'id');
  const spaceId = f(form, 'space_id');
  if (!isUUID(id) || !isUUID(spaceId)) return;
  const client = await createClient();
  await client.rpc('delete_note', { p_id: id, p_space_id: spaceId });
  revalidatePath(`/spaces/${spaceId}/notes`);
  revalidatePath(`/spaces/${spaceId}/calendar`);
  revalidatePath('/notifications');
}
