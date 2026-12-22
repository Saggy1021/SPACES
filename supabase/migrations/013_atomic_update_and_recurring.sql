-- Spaces v2 Slice 9F: Atomic update_expense_with_splits RPC.
-- Ensures editing an existing unequal-split expense never silently resets it to equal.
-- Incremental migration: does NOT modify 001–012.
-- Run ONCE in Supabase SQL Editor AFTER 001–012.
begin;

create function public.update_expense_with_splits(
  p_id uuid,
  p_space_id uuid,
  p_title text,
  p_merchant text,
  p_category text,
  p_notes text,
  p_amount_minor bigint,
  p_spent_on date,
  p_paid_by uuid,
  p_split_method text,
  p_allocations jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_created_by uuid;
  v_invalid_member boolean := false;
  v_verified jsonb;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to edit expenses here' using errcode = '42501';
  end if;

  select kind, created_by
  into v_kind, v_created_by
  from public.expenses
  where id = p_id and space_id = p_space_id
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
  from spaces_private.verify_and_compute_splits(p_amount_minor, p_split_method, p_allocations) r;

  -- Validate payer and all participants belong to the space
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

  update public.expenses
  set title = btrim(p_title),
      merchant = coalesce(btrim(p_merchant), ''),
      category = coalesce(nullif(btrim(p_category), ''), 'General'),
      notes = coalesce(p_notes, ''),
      amount_minor = p_amount_minor,
      spent_on = p_spent_on,
      paid_by = p_paid_by,
      split_method = p_split_method,
      split_inputs = v_verified,
      updated_at = now()
  where id = p_id and space_id = p_space_id;

  delete from public.expense_splits
  where expense_id = p_id and space_id = p_space_id;

  insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
  select p_id, p_space_id, (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint
  from jsonb_array_elements(v_verified) as elem;
end;
$$;

revoke all on function public.update_expense_with_splits(uuid, uuid, text, text, text, text, bigint, date, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.update_expense_with_splits(uuid, uuid, text, text, text, text, bigint, date, uuid, text, jsonb) to authenticated;

commit;
