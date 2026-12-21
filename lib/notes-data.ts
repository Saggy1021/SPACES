import 'server-only';
import { createClient } from './supabase/server';
import type { NoteRow } from './notes';

export async function loadSpaceNotes(spaceId: string): Promise<{
  notes: NoteRow[];
  migrationMissing: boolean;
}> {
  const client = await createClient();
  const { data, error } = await client
    .from('notes')
    .select('*')
    .eq('space_id', spaceId)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (error) {
    const missing = error.code === '42P01' || error.code === 'PGRST205' || /does not exist/i.test(error.message || '');
    return { notes: [], migrationMissing: missing };
  }
  return { notes: (data || []) as NoteRow[], migrationMissing: false };
}

export async function loadAllVisibleReminders(): Promise<NoteRow[]> {
  try {
    const client = await createClient();
    const { data, error } = await client
      .from('notes')
      .select('*')
      .not('due_date', 'is', null)
      .is('completed_at', null)
      .order('due_date', { ascending: true })
      .limit(50);
    if (error) return [];
    return (data || []) as NoteRow[];
  } catch {
    return [];
  }
}
