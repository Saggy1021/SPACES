-- Spaces v2 Slice 9D: Database-authoritative split allocation validation.
-- Fixes vulnerability where client could submit 50/50 percentage inputs with 100/0 share_minor.
-- Incremental migration: does NOT modify 001–011.
-- Run ONCE in Supabase SQL Editor AFTER 001–011.
begin;

-- Authoritative largest-remainder split calculator inside PostgreSQL.
-- Computes the exact expected share_minor for each participant from input_value
-- and rejects any client-submitted share_minor that disagrees.
create function spaces_private.verify_and_compute_splits(
  p_amount_minor bigint,
  p_split_method text,
  p_allocations jsonb
)
returns table(user_id uuid, share_minor bigint, input_value numeric)
language plpgsql immutable
as $$
declare
  v_count integer;
  v_distinct integer;
  v_total_weight bigint := 0;
  v_allocated bigint := 0;
  v_rem bigint;
  v_bad boolean;
begin
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Expense amount must be positive' using errcode = '22023';
  end if;
  if p_split_method not in ('equal', 'percentage', 'exact', 'shares') then
    raise exception 'Invalid split method' using errcode = '22023';
  end if;
  if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'At least one participant is required' using errcode = '22023';
  end if;

  select count(*), count(distinct (elem->>'user_id')::uuid)
  into v_count, v_distinct
  from jsonb_array_elements(p_allocations) as elem;

  if v_count <> v_distinct then
    raise exception 'Duplicate participants are not allowed' using errcode = '22023';
  end if;

  -- Check for negative client share_minor values
  select coalesce(bool_or((elem->>'share_minor')::bigint < 0), false)
  into v_bad
  from jsonb_array_elements(p_allocations) as elem
  where elem ? 'share_minor';
  if v_bad then
    raise exception 'Split amounts cannot be negative' using errcode = '22023';
  end if;

  if p_split_method = 'exact' then
    select coalesce(sum((elem->>'share_minor')::bigint), 0)
    into v_allocated
    from jsonb_array_elements(p_allocations) as elem;
    if v_allocated <> p_amount_minor then
      raise exception 'Exact split total (%) must equal expense amount (%)', v_allocated, p_amount_minor using errcode = '22023';
    end if;
    return query
      select (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint, (elem->>'share_minor')::numeric
      from jsonb_array_elements(p_allocations) as elem
      order by (elem->>'user_id')::uuid;
    return;
  end if;

  -- Validate weights for equal, percentage (basis points summing to 10000), and shares (> 0 integer)
  if p_split_method = 'percentage' then
    select
      coalesce(bool_or(not (elem ? 'input_value') or (elem->>'input_value')::numeric < 0 or (elem->>'input_value')::numeric > 100), false),
      coalesce(sum(round((elem->>'input_value')::numeric * 100)::bigint), 0)
    into v_bad, v_total_weight
    from jsonb_array_elements(p_allocations) as elem;

    if v_bad then
      raise exception 'Percentages must be provided and between 0 and 100' using errcode = '22023';
    end if;
    if v_total_weight <> 10000 then
      raise exception 'Percentages must sum to exactly 100%% (got % bps)', v_total_weight using errcode = '22023';
    end if;
  elsif p_split_method = 'shares' then
    select
      coalesce(bool_or(not (elem ? 'input_value') or (elem->>'input_value')::numeric <= 0 or floor((elem->>'input_value')::numeric) <> (elem->>'input_value')::numeric), false),
      coalesce(sum((elem->>'input_value')::bigint), 0)
    into v_bad, v_total_weight
    from jsonb_array_elements(p_allocations) as elem;

    if v_bad or v_total_weight <= 0 then
      raise exception 'Share weights must be positive integers' using errcode = '22023';
    end if;
  else
    -- equal
    v_total_weight := v_count;
  end if;

  -- Compute deterministic largest-remainder allocations and verify against client share_minor
  return query
  with raw as (
    select
      (elem->>'user_id')::uuid as uid,
      case
        when p_split_method = 'equal' then 1::bigint
        when p_split_method = 'percentage' then round((elem->>'input_value')::numeric * 100)::bigint
        else (elem->>'input_value')::bigint
      end as w,
      case when p_split_method = 'equal' then null::numeric else (elem->>'input_value')::numeric end as iv,
      case when elem ? 'share_minor' then (elem->>'share_minor')::bigint else null::bigint end as client_share
    from jsonb_array_elements(p_allocations) as elem
  ),
  calc as (
    select
      uid,
      iv,
      client_share,
      (p_amount_minor * w) / v_total_weight as base_share,
      (p_amount_minor * w) % v_total_weight as rem
    from raw
  ),
  ranked as (
    select
      uid,
      iv,
      client_share,
      base_share,
      row_number() over (order by rem desc, uid asc) as rn,
      (p_amount_minor - sum(base_share) over ()) as leftover
    from calc
  ),
  final as (
    select
      uid,
      (base_share + case when rn <= leftover then 1 else 0 end)::bigint as expected_share,
      iv,
      client_share
    from ranked
  )
  select
    f.uid,
    f.expected_share,
    f.iv
  from final f
  order by f.uid;

  -- Reject if any client-submitted share_minor disagrees with authoritative calculation
  if exists (
    with raw as (
      select
        (elem->>'user_id')::uuid as uid,
        case
          when p_split_method = 'equal' then 1::bigint
          when p_split_method = 'percentage' then round((elem->>'input_value')::numeric * 100)::bigint
          else (elem->>'input_value')::bigint
        end as w,
        case when elem ? 'share_minor' then (elem->>'share_minor')::bigint else null::bigint end as client_share
      from jsonb_array_elements(p_allocations) as elem
    ),
    calc as (
      select
        uid,
        client_share,
        (p_amount_minor * w) / v_total_weight as base_share,
        (p_amount_minor * w) % v_total_weight as rem
      from raw
    ),
    ranked as (
      select
        uid,
        client_share,
        base_share,
        row_number() over (order by rem desc, uid asc) as rn,
        (p_amount_minor - sum(base_share) over ()) as leftover
      from calc
    )
    select 1 from ranked
    where client_share is not null
      and client_share <> (base_share + case when rn <= leftover then 1 else 0 end)
  ) then
    raise exception 'Submitted split allocation does not match the declared % inputs', p_split_method using errcode = '22023';
  end if;
end;
$$;

-- Harden public.save_expense_splits to use authoritative DB verification
create or replace function public.save_expense_splits(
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
  v_invalid_member boolean;
  v_verified jsonb;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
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

  -- Authoritative server-side verification & calculation
  select jsonb_agg(
    jsonb_build_object('user_id', r.user_id, 'share_minor', r.share_minor, 'input_value', r.input_value)
    order by r.user_id
  )
  into v_verified
  from spaces_private.verify_and_compute_splits(v_amount, p_split_method, p_allocations) r;

  select exists (
    select 1 from jsonb_array_elements(v_verified) as elem
    where not exists (
      select 1 from public.spaces s
      where s.id = p_space_id and (
        s.owner_id = (elem->>'user_id')::uuid
        or (s.kind = 'shared' and exists (
          select 1 from public.space_members m
          where m.space_id = s.id and m.user_id = (elem->>'user_id')::uuid and m.status = 'active'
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
  from jsonb_array_elements(v_verified) as elem;

  update public.expenses
  set split_method = p_split_method,
      split_inputs = v_verified,
      updated_at = now()
  where id = p_expense_id and space_id = p_space_id;
end;
$$;

-- Harden public.create_expense_with_splits to use authoritative DB verification
create or replace function public.create_expense_with_splits(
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
  v_invalid_member boolean := false;
  v_verified jsonb;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to add expenses here' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select id into v_existing
    from public.expenses
    where space_id = p_space_id and idempotency_key = p_idempotency_key;
    if found then return v_existing; end if;
  end if;

  select currency into v_currency from public.spaces where id = p_space_id;
  if not found then raise exception 'Space not found' using errcode = '42501'; end if;

  -- Authoritative server-side verification & calculation
  select jsonb_agg(
    jsonb_build_object('user_id', r.user_id, 'share_minor', r.share_minor, 'input_value', r.input_value)
    order by r.user_id
  )
  into v_verified
  from spaces_private.verify_and_compute_splits(p_amount_minor, p_split_method, p_allocations) r;

  select exists (
    select 1 from (
      select p_paid_by as uid
      union
      select (elem->>'user_id')::uuid as uid from jsonb_array_elements(v_verified) as elem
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
    p_idempotency_key, p_split_method, v_verified
  ) returning id into v_exp_id;

  insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
  select v_exp_id, p_space_id, (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint
  from jsonb_array_elements(v_verified) as elem;

  return v_exp_id;
end;
$$;

revoke all on function spaces_private.verify_and_compute_splits(bigint, text, jsonb) from public, anon, authenticated;
commit;
