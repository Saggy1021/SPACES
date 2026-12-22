-- Spaces v2 Slice 9G: Single transactional recurring generation function for manual & cron.
-- Incremental migration: does NOT modify 001–013.
-- Run ONCE in Supabase SQL Editor AFTER 001–013.
begin;

-- Shared transactional core: locks schedule, checks idempotency, validates members,
-- computes authoritative splits from stored split_inputs, creates expense + splits +
-- occurrence, advances next_due_date (preserving anchor_day), and updates EMI status.
create function spaces_private.record_recurring_occurrence_tx(
  p_space_id uuid,
  p_recurring_id uuid,
  p_due_date date,
  p_actor_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_rec public.recurring_expenses%rowtype;
  v_due date;
  v_existing_exp uuid;
  v_exp_id uuid;
  v_next date;
  v_new_emi integer;
  v_new_status text;
  v_idem text;
  v_bad_member boolean;
  v_alloc_input jsonb;
  v_verified jsonb;
begin
  select * into v_rec
  from public.recurring_expenses
  where id = p_recurring_id and space_id = p_space_id
  for update;
  if not found then raise exception 'Recurring expense not found' using errcode = '42501'; end if;

  if v_rec.status in ('paused', 'completed', 'ended') then
    return null;
  end if;

  v_due := coalesce(p_due_date, v_rec.next_due_date);

  -- Idempotency: return existing expense if this occurrence was already recorded
  select expense_id into v_existing_exp
  from public.recurring_occurrences
  where recurring_id = v_rec.id and due_date = v_due and status = 'recorded';
  if found and v_existing_exp is not null then
    return v_existing_exp;
  end if;

  -- Check if payer or any participant was removed from the space
  select exists (
    select 1 from unnest(v_rec.participant_ids || array[v_rec.paid_by]) as uid
    where not exists (
      select 1 from public.spaces s
      where s.id = v_rec.space_id and (
        s.owner_id = uid
        or (s.kind = 'shared' and exists (
          select 1 from public.space_members m
          where m.space_id = s.id and m.user_id = uid and m.status = 'active'
        ))
      )
    )
  ) into v_bad_member;

  if v_bad_member then
    update public.recurring_expenses set status = 'needs_review', updated_at = now() where id = v_rec.id;
    return null;
  end if;

  -- Build authoritative split inputs from stored split_inputs or equal participant_ids
  if v_rec.split_inputs is not null and jsonb_typeof(v_rec.split_inputs) = 'array' and jsonb_array_length(v_rec.split_inputs) > 0 then
    v_alloc_input := v_rec.split_inputs;
  else
    select jsonb_agg(jsonb_build_object('user_id', uid))
    into v_alloc_input
    from unnest(v_rec.participant_ids) as uid;
  end if;

  -- Validate and calculate authoritative allocations inside DB
  select jsonb_agg(
    jsonb_build_object('user_id', r.user_id, 'share_minor', r.share_minor, 'input_value', r.input_value)
    order by r.user_id
  )
  into v_verified
  from spaces_private.verify_and_compute_splits(
    v_rec.amount_minor,
    coalesce(nullif(v_rec.split_mode, ''), 'equal'),
    v_alloc_input
  ) r;

  v_idem := 'rec-' || left(v_rec.id::text, 12) || '-' || to_char(v_due, 'YYYYMMDD');

  insert into public.expenses(
    space_id, kind, title, merchant, category, notes, amount_minor, currency,
    spent_on, paid_by, created_by, idempotency_key, split_method, split_inputs
  ) values (
    v_rec.space_id, 'expense', v_rec.title, v_rec.merchant, v_rec.category, v_rec.notes,
    v_rec.amount_minor, v_rec.currency, v_due, v_rec.paid_by, p_actor_id,
    v_idem, coalesce(nullif(v_rec.split_mode, ''), 'equal'), v_verified
  )
  on conflict (space_id, idempotency_key) where idempotency_key is not null do nothing
  returning id into v_exp_id;

  if v_exp_id is null then
    select id into v_exp_id from public.expenses
    where space_id = v_rec.space_id and idempotency_key = v_idem;
  else
    insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
    select v_exp_id, v_rec.space_id, (elem->>'user_id')::uuid, (elem->>'share_minor')::bigint
    from jsonb_array_elements(v_verified) as elem
    on conflict (expense_id, user_id) do nothing;
  end if;

  insert into public.recurring_occurrences(recurring_id, space_id, due_date, status, expense_id, recorded_at)
  values (v_rec.id, v_rec.space_id, v_due, 'recorded', v_exp_id, now())
  on conflict (recurring_id, due_date) do update
    set status = 'recorded', expense_id = excluded.expense_id, recorded_at = now();

  v_next := spaces_private.advance_recurring_date(v_due, v_rec.frequency, v_rec.interval_days, v_rec.anchor_day);
  v_new_emi := case when v_rec.is_emi then v_rec.emi_recorded_installments + 1 else v_rec.emi_recorded_installments end;
  v_new_status := v_rec.status;

  if v_rec.is_emi and v_rec.emi_total_installments is not null and v_new_emi >= v_rec.emi_total_installments then
    v_new_status := 'completed';
  elsif v_rec.end_date is not null and v_next > v_rec.end_date then
    v_new_status := 'completed';
  end if;

  update public.recurring_expenses
  set next_due_date = v_next,
      emi_recorded_installments = v_new_emi,
      status = v_new_status,
      updated_at = now()
  where id = v_rec.id;

  return v_exp_id;
end;
$$;

-- Authenticated manual recording delegates to the shared transactional core
create or replace function public.record_recurring_occurrence(
  p_space_id uuid,
  p_recurring_id uuid,
  p_due_date date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to record recurring expenses here' using errcode = '42501';
  end if;
  return spaces_private.record_recurring_occurrence_tx(p_space_id, p_recurring_id, p_due_date, v_uid);
end;
$$;

-- Server-only cron recording RPC (revoked from client roles)
create function public.cron_record_recurring_occurrence(
  p_recurring_id uuid,
  p_due_date date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_space_id uuid;
  v_created_by uuid;
begin
  select space_id, created_by into v_space_id, v_created_by
  from public.recurring_expenses
  where id = p_recurring_id and status = 'active' and auto_record = true;
  if not found then return null; end if;
  return spaces_private.record_recurring_occurrence_tx(v_space_id, p_recurring_id, p_due_date, v_created_by);
end;
$$;

revoke all on function spaces_private.record_recurring_occurrence_tx(uuid, uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.cron_record_recurring_occurrence(uuid, date) from public, anon, authenticated;

commit;
