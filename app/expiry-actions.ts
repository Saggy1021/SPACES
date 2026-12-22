'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export async function createDocumentExpiryAction(input: {
  spaceId: string;
  title: string;
  docType: string;
  provider: string;
  issueDate: string | null;
  expiryDate: string;
  renewalCostMinor: number | null;
  notes: string;
  fileId: string | null;
  reminderOffsets: number[];
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in required' };

  const { data, error } = await supabase.rpc('create_document_expiry', {
    p_space_id: input.spaceId,
    p_title: input.title,
    p_doc_type: input.docType,
    p_provider: input.provider,
    p_issue_date: input.issueDate || null,
    p_expiry_date: input.expiryDate,
    p_renewal_cost_minor: input.renewalCostMinor,
    p_notes: input.notes,
    p_file_id: input.fileId || null,
    p_reminder_offsets: input.reminderOffsets,
  });

  if (error || !data) return { ok: false, error: error?.message || 'Could not save document expiry.' };
  revalidatePath(`/spaces/${input.spaceId}/files/expiries`);
  revalidatePath(`/spaces/${input.spaceId}/files`);
  return { ok: true, id: String(data) };
}

export async function renewDocumentExpiryAction(input: {
  spaceId: string;
  documentId: string;
  newExpiryDate: string;
  renewalCostMinor: number | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('renew_document_expiry', {
    p_space_id: input.spaceId,
    p_document_id: input.documentId,
    p_new_expiry_date: input.newExpiryDate,
    p_renewal_cost_minor: input.renewalCostMinor,
    p_new_file_id: null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/spaces/${input.spaceId}/files/expiries`);
  return { ok: true };
}

export async function setDocumentExpiryStatusAction(spaceId: string, documentId: string, status: 'active' | 'archived') {
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_document_expiry_status', {
    p_space_id: spaceId,
    p_document_id: documentId,
    p_status: status,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/files/expiries`);
  return { ok: true as const };
}

export async function deleteDocumentExpiryAction(spaceId: string, documentId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_document_expiry', {
    p_space_id: spaceId,
    p_document_id: documentId,
  });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath(`/spaces/${spaceId}/files/expiries`);
  return { ok: true as const };
}
