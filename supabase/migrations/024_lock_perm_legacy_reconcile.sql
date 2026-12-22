-- Spaces v2 Migration 024: Tighten remaining Personal Space child-table RLS,
-- revoke client access to legacy public.record_drive_permission_state,
-- and reconcile legacy truncated-UUID pending reminder jobs from Migration 021.
-- Incremental migration: does NOT modify 001–023.
-- Run ONCE in Supabase SQL Editor AFTER 001–023.
begin;

-- ============================================================================
-- 1. Tighten remaining sensitive child-table SELECT policies for Personal Space lock
-- ============================================================================
drop policy if exists expense_splits_read on public.expense_splits;
create policy expense_splits_read on public.expense_splits for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists recurring_occ_read on public.recurring_occurrences;
create policy recurring_occ_read on public.recurring_occurrences for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists doc_renewals_read on public.document_renewal_history;
create policy doc_renewals_read on public.document_renewal_history for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists budget_alerts_read on public.budget_alert_events;
create policy budget_alerts_read on public.budget_alert_events for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

-- ============================================================================
-- 2. Revoke client access to legacy public.record_drive_permission_state
--    Use server-only public.srv_record_drive_permission instead.
-- ============================================================================
revoke all on function public.record_drive_permission_state(uuid, uuid, text, text, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.record_drive_permission_state(uuid, uuid, text, text, text) to service_role;
  end if;
end $$;

-- ============================================================================
-- 3. Reconcile legacy truncated-UUID pending reminder jobs from Migration 021
--    Preserves all already-sent delivery history.
-- ============================================================================
update public.notification_jobs
set status = 'cancelled'
where status = 'pending'
  and idempotency_key ~ '^note-[0-9a-f]{8}-[0-9]{8}-d[0-9]+$';

commit;
