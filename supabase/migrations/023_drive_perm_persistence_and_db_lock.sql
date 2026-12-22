-- Spaces v2 Migration 023: Server-only Drive permission persistence RPC
-- and database-level Personal Space lock enforcement across sensitive RLS policies.
-- Incremental migration: does NOT modify 001–022.
-- Run ONCE in Supabase SQL Editor AFTER 001–022.
begin;

-- ============================================================================
-- 1. Server-only RPC to persist verified Google Drive permission ID & status
-- ============================================================================
create function public.srv_record_drive_permission(
  p_space_id uuid,
  p_user_id uuid,
  p_drive_permission_id text,
  p_status text,
  p_last_error text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text;
begin
  if p_status not in ('pending', 'active', 'revoke_pending', 'revoked', 'failed') then
    raise exception 'Invalid permission status' using errcode = '22023';
  end if;

  select coalesce(email, '') into v_email from auth.users where id = p_user_id;

  insert into public.drive_folder_permissions(
    space_id, space_kind, user_id, email, drive_permission_id, status, last_error, updated_at
  ) values (
    p_space_id, 'shared', p_user_id, coalesce(nullif(v_email, ''), 'unknown@local'),
    p_drive_permission_id, p_status, left(coalesce(p_last_error, ''), 300), now()
  )
  on conflict (space_id, user_id) do update set
    drive_permission_id = coalesce(excluded.drive_permission_id, public.drive_folder_permissions.drive_permission_id),
    status = excluded.status,
    last_error = excluded.last_error,
    updated_at = now();
end;
$$;

revoke all on function public.srv_record_drive_permission(uuid, uuid, text, text, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.srv_record_drive_permission(uuid, uuid, text, text, text) to service_role;
  end if;
end $$;

-- ============================================================================
-- 2. Database-level Personal Space lock helper (fail-closed)
--    Returns true for shared spaces, or for Personal Space when lock is off
--    or when the caller has a valid non-expired unlock session.
-- ============================================================================
create function spaces_private.is_personal_unlocked(p_space_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.spaces s where s.id = p_space_id and s.kind = 'shared') then true
    when not exists (
      select 1 from spaces_private.personal_lock_settings l
      where l.user_id = (select auth.uid()) and l.enabled = true
    ) then true
    else exists (
      select 1 from spaces_private.personal_unlock_sessions u
      where u.user_id = (select auth.uid()) and u.expires_at > now()
    )
  end;
$$;

revoke all on function spaces_private.is_personal_unlocked(uuid) from public, anon, authenticated;
grant execute on function spaces_private.is_personal_unlocked(uuid) to authenticated;

-- Tighten RLS SELECT policies on sensitive Personal Space tables
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists notes_read on public.notes;
create policy notes_read on public.notes for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists files_read on public.files;
create policy files_read on public.files for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists doc_expiries_read on public.document_expiries;
create policy doc_expiries_read on public.document_expiries for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists category_budgets_read on public.category_budgets;
create policy category_budgets_read on public.category_budgets for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

drop policy if exists recurring_read on public.recurring_expenses;
create policy recurring_read on public.recurring_expenses for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));

commit;
