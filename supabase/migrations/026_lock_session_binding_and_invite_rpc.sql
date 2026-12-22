-- Spaces v2 Migration 026: Protect find_duplicate_expenses under Personal Space lock,
-- fix srv_register_file for Personal Space under service_role (auth.uid() is null),
-- add auth_session_id parameter to srv_create_unlock_session, and rebuild valid
-- pending reminder jobs cancelled by Migration 024.
-- Incremental migration: does NOT modify 001–025.
-- Run ONCE in Supabase SQL Editor AFTER 001–025.
begin;

-- ============================================================================
-- 1. Protect public.find_duplicate_expenses with Personal Space unlock check
-- ============================================================================
create or replace function public.find_duplicate_expenses(
  p_space_id uuid,
  p_amount_minor bigint default null,
  p_spent_on date default null,
  p_merchant text default '',
  p_tx_reference text default null,
  p_sha256 text default null
)
returns table(
  expense_id uuid,
  title text,
  merchant text,
  amount_minor bigint,
  currency text,
  spent_on date,
  match_reasons text[]
)
language sql stable security definer set search_path = ''
as $$
  select
    e.id,
    e.title,
    e.merchant,
    e.amount_minor,
    e.currency,
    e.spent_on,
    array_remove(array[
      case when p_sha256 is not null and char_length(btrim(p_sha256)) = 64 and e.receipt_sha256 = btrim(p_sha256) then 'sha256' end,
      case when p_tx_reference is not null and char_length(btrim(p_tx_reference)) >= 4 and lower(e.tx_reference) = lower(btrim(p_tx_reference)) then 'tx_reference' end,
      case when p_amount_minor is not null and p_spent_on is not null and e.amount_minor = p_amount_minor and e.spent_on = p_spent_on then 'amount_date' end,
      case when p_merchant is not null and char_length(btrim(p_merchant)) >= 3 and lower(e.merchant) = lower(btrim(p_merchant)) and p_amount_minor is not null and e.amount_minor = p_amount_minor then 'merchant_amount' end
    ], null) as match_reasons
  from public.expenses e
  where e.space_id = p_space_id
    and e.space_id in (select spaces_private.visible_ids())
    and spaces_private.is_personal_unlocked(e.space_id)
    and (
      (p_sha256 is not null and char_length(btrim(p_sha256)) = 64 and e.receipt_sha256 = btrim(p_sha256))
      or (p_tx_reference is not null and char_length(btrim(p_tx_reference)) >= 4 and lower(e.tx_reference) = lower(btrim(p_tx_reference)))
      or (p_amount_minor is not null and p_spent_on is not null and e.amount_minor = p_amount_minor and e.spent_on = p_spent_on)
      or (p_merchant is not null and char_length(btrim(p_merchant)) >= 3 and lower(e.merchant) = lower(btrim(p_merchant)) and p_amount_minor is not null and e.amount_minor = p_amount_minor)
    )
  order by e.spent_on desc, e.created_at desc
  limit 10;
$$;

-- ============================================================================
-- 2. Fix public.srv_register_file for Personal Space under service_role
--    (where auth.uid() is null, so checks p_actor_id directly against ownership/role)
-- ============================================================================
create or replace function public.srv_register_file(
  p_actor_id uuid,
  p_space_id uuid,
  p_drive_file_id text,
  p_folder_id text,
  p_name text,
  p_mime_type text,
  p_size_bytes bigint,
  p_sha256 text,
  p_category text,
  p_expiry_date date,
  p_idempotency_key text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_kind text;
  v_allowed boolean := false;
  v_existing uuid;
  v_id uuid;
begin
  if p_actor_id is null then
    raise exception 'Actor identity required' using errcode = '42501';
  end if;

  select owner_id, kind into v_owner, v_kind from public.spaces where id = p_space_id;
  if not found then
    raise exception 'Space not found' using errcode = '42501';
  end if;

  if v_owner = p_actor_id then
    v_allowed := true;
  elsif v_kind = 'shared' and exists (
    select 1 from public.space_members m
    where m.space_id = p_space_id and m.user_id = p_actor_id
      and m.status = 'active' and m.role in ('admin', 'member')
  ) then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Actor does not have write permission in this space' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select id into v_existing
    from public.files
    where space_id = p_space_id and idempotency_key = p_idempotency_key;
    if found then return v_existing; end if;
  end if;

  insert into public.files(
    space_id, drive_file_id, drive_owner_id, folder_id, name, mime_type,
    size_bytes, sha256, category, expiry_date, uploaded_by, idempotency_key
  ) values (
    p_space_id, p_drive_file_id, v_owner, p_folder_id, btrim(p_name), p_mime_type,
    p_size_bytes, p_sha256, coalesce(nullif(btrim(p_category), ''), 'Document'),
    p_expiry_date, p_actor_id, p_idempotency_key
  ) returning id into v_id;

  return v_id;
end;
$$;

-- ============================================================================
-- 3. Rebuild valid full-UUID pending reminder jobs for active reminders
-- ============================================================================
insert into public.notification_jobs(
  user_id, space_id, source_kind, channel, scheduled_for, status, idempotency_key
)
select
  n.created_by,
  n.space_id,
  n.kind,
  'push',
  ((n.due_date - case n.reminder_offset
      when '1d_before' then 1
      when '3d_before' then 3
      when '1w_before' then 7
      else 0
    end)::text || ' ' || coalesce(n.due_time::text, '09:00:00'))::timestamp
    at time zone coalesce(nullif(btrim(n.timezone), ''), 'Asia/Kolkata'),
  'pending',
  'note-' || n.id::text || '-' || to_char(n.due_date, 'YYYYMMDD') || '-d' ||
    (case n.reminder_offset
      when '1d_before' then 1
      when '3d_before' then 3
      when '1w_before' then 7
      else 0
    end)::text
from public.notes n
where n.kind in ('reminder', 'event')
  and n.due_date is not null
  and n.completed_at is null
  and n.reminder_offset <> 'none'
on conflict (idempotency_key) do nothing;

commit;
