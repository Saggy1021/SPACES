-- Spaces v2 Slice 9C: Single atomic RPC for creating an expense with advanced splits.
-- Incremental migration: does NOT modify 001–010.
-- Run ONCE in Supabase SQL Editor AFTER 001–010.
begin;

-- Creates an expense and its validated split allocations inside a SINGLE transaction.
-- If split validation fails, the entire transaction rolls back — zero orphaned expenses.
create function public.create_expense_with_splits(
  p_space_id uuid,
  p_title text,
  p_merchant text,
  p_category text,
  p_notes text,
  p_amount_minor bigint,
  p_spent_on date,
  p_paid_by uuid,
  p_idempotency_key text,
  p_split_method text,
  p_allocations jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_currency text;
  v_existing uuid;
  v_exp_id uuid;
  v_count integer := 0;
  v_distinct integer := 0;
  v_sum bigint := 0;
  v_negative boolean := false;
  v_invalid_member boolean := false;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to add expenses here' using errcode = '42501';
  end if;
  if p_split_method not in ('equal', 'percentage', 'exact', 'shares') then
    raise exception 'Invalid split method' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;

  -- Idempotency check
  if p_idempotency_key is not null then
    select id into v_existing
    from public.expenses
    where space_id = p_space_id and idempotency_key = p_idempotency_key;
    if found then return v_existing; end if;
  end if;

  select currency into v_currency from public.spaces where id = p_space_id;
  if not found then raise exception 'Space not found' using errcode = '42501'; end if;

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
  if v_sum <> p_amount_minor then
    raise exception 'Allocated split total (%) must equal expense amount (%)', v_sum, p_amount_minor using errcode = '22023';
  end if;

  -- Validate payer and all participants belong to the space
  select exists (
    select 1 from (
      select p_paid_by as uid
      union
      select (elem->>'user_id')::uuid as uid from jsonb_array_elements(p_allocations) as elem
    ) req
    where not exists (
      select 1 from public.spaces s
      where s.id = p_space_id and (
        s.owner_id = req.uid
        or (s.kind = 'shared' and exists (
          select 1 from public.space_members m
          where m.space_id = s.id and m.user_id = req.uid and m.status = 'active'
        ))
      )
    )
  ) into v_invalid_member;

  if v_invalid_member then
    raise exception 'One or more participants are not active members of this space' using errcode = '42501';
  end if;

  insert into public.expenses(
    space_id, kind, title, merchant, category, notes, amount_minor, currency,
    spent_on, paid_by, created_by, idempotency_key, split_method, split_inputs
  ) values (
    p_space_id, 'expense', btrim(p_title), coalesce(btrim(p_merchant), ''),
    coalesce(nullif(btrim(p_category), ''), 'General'), coalesce(p_notes, ''),
    p_amount_minor, v_currency, p_spent_on, p_paid_by, v_uid,
    p_idempotency_key, p_split_method, p_allocations
  ) returning id into v_exp_id;

  insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
  select v_exp_id, p_space_id, (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint
  from jsonb_array_elements(p_allocations) as elem;

  return v_exp_id;
end;
$$;

revoke all on function public.create_expense_with_splits(uuid, text, text, text, text, bigint, date, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_expense_with_splits(uuid, text, text, text, text, bigint, date, uuid, text, text, jsonb) to authenticated;

commit;
