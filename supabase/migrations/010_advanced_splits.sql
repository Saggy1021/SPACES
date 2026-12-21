-- Spaces v2 Slice 9: Advanced Expense Splitting (equal, percentage, exact, shares).
-- Incremental migration: does NOT modify 001–009.
-- Run ONCE in Supabase SQL Editor AFTER 001–009.
begin;

-- Store split method and original allocation inputs on existing expenses table.
-- Existing equal-split expenses remain completely valid with default 'equal'.
alter table public.expenses
  add column if not exists split_method text not null default 'equal'
    check (split_method in ('equal', 'percentage', 'exact', 'shares')),
  add column if not exists split_inputs jsonb not null default '[]'::jsonb;

-- Allow recurring templates to persist unequal split configurations.
alter table public.recurring_expenses
  drop constraint if exists recurring_expenses_split_mode_check;

alter table public.recurring_expenses
  add constraint recurring_expenses_split_mode_check
    check (split_mode in ('equal', 'percentage', 'exact', 'shares')),
  add column if not exists split_inputs jsonb not null default '[]'::jsonb;

-- Authoritative atomic RPC to apply validated split allocations to an expense.
-- Expects p_allocations: JSON array of { "user_id": uuid, "share_minor": bigint, "input_value"?: number }
-- Validates exact sum == expenses.amount_minor, active membership, no duplicates, no negatives.
create function public.save_expense_splits(
  p_space_id uuid,
  p_expense_id uuid,
  p_split_method text,
  p_allocations jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_amount bigint;
  v_kind text;
  v_created_by uuid;
  v_sum bigint := 0;
  v_count integer := 0;
  v_distinct integer := 0;
  v_invalid_member boolean;
  v_negative boolean;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_split_method not in ('equal', 'percentage', 'exact', 'shares') then
    raise exception 'Invalid split method' using errcode = '22023';
  end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to edit expense splits here' using errcode = '42501';
  end if;

  select amount_minor, kind, created_by
  into v_amount, v_kind, v_created_by
  from public.expenses
  where id = p_expense_id and space_id = p_space_id
  for update;
  if not found then raise exception 'Expense not found in this space' using errcode = '42501'; end if;

  if v_kind = 'settlement' then
    raise exception 'Settlement records cannot use custom splitting' using errcode = '22023';
  end if;
  if v_created_by <> v_uid and not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'You do not have permission to modify this expense' using errcode = '42501';
  end if;

  if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'At least one participant is required' using errcode = '22023';
  end if;

  select
    count(*),
    count(distinct (elem->>'user_id')::uuid),
    coalesce(sum((elem->>'share_minor')::bigint), 0),
    coalesce(bool_or((elem->>'share_minor')::bigint < 0), false)
  into v_count, v_distinct, v_sum, v_negative
  from jsonb_array_elements(p_allocations) as elem;

  if v_count <> v_distinct then
    raise exception 'Duplicate participants are not allowed' using errcode = '22023';
  end if;
  if v_negative then
    raise exception 'Split amounts cannot be negative' using errcode = '22023';
  end if;
  if v_sum <> v_amount then
    raise exception 'Allocated split total (%) must equal expense amount (%)', v_sum, v_amount using errcode = '22023';
  end if;

  -- Every participant must be the owner or an active member of the space
  select exists (
    select 1 from jsonb_array_elements(p_allocations) as elem
    where not exists (
      select 1 from public.spaces s
      where s.id = p_space_id and (
        s.owner_id = (elem->>'user_id')::uuid
        or (s.kind = 'shared' and exists (
          select 1 from public.space_members m
          where m.space_id = s.id
            and m.user_id = (elem->>'user_id')::uuid
            and m.status = 'active'
        ))
      )
    )
  ) into v_invalid_member;

  if v_invalid_member then
    raise exception 'One or more participants are not active members of this space' using errcode = '42501';
  end if;

  delete from public.expense_splits
  where expense_id = p_expense_id and space_id = p_space_id;

  insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
  select p_expense_id, p_space_id, (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint
  from jsonb_array_elements(p_allocations) as elem;

  update public.expenses
  set split_method = p_split_method,
      split_inputs = p_allocations,
      updated_at = now()
  where id = p_expense_id and space_id = p_space_id;
end;
$$;

revoke all on function public.save_expense_splits(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_expense_splits(uuid, uuid, text, jsonb) to authenticated;

commit;
