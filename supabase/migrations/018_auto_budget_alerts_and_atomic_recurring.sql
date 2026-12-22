-- Spaces v2 Slice 10C: Automatic budget alert trigger (in-app + Web Push jobs)
-- and single atomic create_recurring_expense_with_splits RPC.
-- Incremental migration: does NOT modify 001–017.
-- Run ONCE in Supabase SQL Editor AFTER 001–017.
begin;

-- ============================================================================
-- 1. Automatic budget alert trigger on public.expenses (non-settlements)
--    Fires for manual create, edit, scanner, import, transfer, and cron!
-- ============================================================================
create function spaces_private.on_expense_check_budget_alerts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_month text;
  v_owner uuid;
  v_kind text;
  v_limit bigint;
  v_spent bigint;
  v_pct integer;
  v_thresh integer;
  v_rowcount integer;
begin
  if new.kind = 'settlement' then
    return new;
  end if;

  v_month := to_char(new.spent_on, 'YYYY-MM');

  select limit_minor into v_limit
  from public.category_budgets
  where space_id = new.space_id
    and category = new.category
    and month_key in ('default', v_month)
    and limit_minor > 0
  order by (case when month_key = v_month then 0 else 1 end)
  limit 1;

  if not found or v_limit <= 0 then
    return new;
  end if;

  select coalesce(sum(amount_minor), 0)::bigint into v_spent
  from public.expenses
  where space_id = new.space_id
    and kind <> 'settlement'
    and category = new.category
    and spent_on >= (v_month || '-01')::date
    and spent_on < ((v_month || '-01')::date + interval '1 month')::date;

  v_pct := floor((v_spent::numeric * 100) / v_limit::numeric)::int;
  select owner_id, kind into v_owner, v_kind from public.spaces where id = new.space_id;

  foreach v_thresh in array array[80, 100] loop
    if v_pct >= v_thresh then
      insert into public.budget_alert_events(space_id, category, month_key, threshold_pct)
      values (new.space_id, new.category, v_month, v_thresh)
      on conflict (space_id, category, month_key, threshold_pct) do nothing;
      get diagnostics v_rowcount = row_count;
      if v_rowcount > 0 then
        -- In-app notification
        insert into public.notifications(user_id, space_id, kind, title, body, link_path)
        values (
          v_owner,
          new.space_id,
          'system',
          case when v_thresh = 100 then 'Budget limit reached' else 'Budget approaching limit' end,
          case
            when v_kind = 'personal' then 'A private space budget reached ' || v_thresh || '%.'
            else new.category || ' reached ' || v_thresh || '% for ' || v_month || '.'
          end,
          '/spaces/' || new.space_id::text || '/budgets?month=' || v_month
        );
        -- Scheduled Web Push notification job
        insert into public.notification_jobs(user_id, space_id, source_kind, channel, scheduled_for, status, idempotency_key)
        values (
          v_owner,
          new.space_id,
          'system',
          'push',
          now(),
          'pending',
          'budget-' || left(new.space_id::text, 8) || '-' || new.category || '-' || v_month || '-' || v_thresh
        )
        on conflict (idempotency_key) do nothing;
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists expenses_auto_budget_alerts on public.expenses;
create trigger expenses_auto_budget_alerts
  after insert or update of amount_minor, category, spent_on on public.expenses
  for each row execute function spaces_private.on_expense_check_budget_alerts();

-- ============================================================================
-- 2. Single atomic create_recurring_expense_with_splits RPC
-- ============================================================================
create function public.create_recurring_expense_with_splits(
  p_space_id uuid,
  p_title text,
  p_merchant text,
  p_expense_type text,
  p_category text,
  p_payment_method text,
  p_notes text,
  p_amount_minor bigint,
  p_paid_by uuid,
  p_split_mode text,
  p_split_inputs jsonb,
  p_frequency text,
  p_interval_days integer,
  p_start_date date,
  p_end_date date,
  p_reminder_offset_days integer,
  p_auto_record boolean,
  p_is_emi boolean,
  p_emi_total_installments integer
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_currency text;
  v_verified jsonb;
  v_verified_uids uuid[];
  v_invalid_member boolean;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to create recurring schedules here' using errcode = '42501';
  end if;

  select currency into v_currency from public.spaces where id = p_space_id;
  if not found then raise exception 'Space not found' using errcode = '42501'; end if;

  select
    jsonb_agg(
      jsonb_build_object('user_id', r.user_id, 'share_minor', r.share_minor, 'input_value', r.input_value)
      order by r.user_id
    ),
    array_agg(r.user_id order by r.user_id)
  into v_verified, v_verified_uids
  from spaces_private.verify_and_compute_splits(p_amount_minor, p_split_mode, p_split_inputs) r;

  select exists (
    select 1 from (
      select p_paid_by as uid
      union
      select unnest(v_verified_uids) as uid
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

  insert into public.recurring_expenses(
    space_id, title, merchant, expense_type, category, payment_method, notes,
    amount_minor, currency, paid_by, participant_ids, split_mode, split_inputs,
    frequency, interval_days, anchor_day, start_date, next_due_date, end_date,
    reminder_offset_days, auto_record, is_emi, emi_total_installments, created_by
  ) values (
    p_space_id, btrim(p_title), coalesce(btrim(p_merchant), ''),
    coalesce(p_expense_type, 'Other'), coalesce(nullif(btrim(p_category), ''), 'Bills'),
    coalesce(btrim(p_payment_method), ''), coalesce(p_notes, ''),
    p_amount_minor, v_currency, p_paid_by, v_verified_uids, p_split_mode, v_verified,
    p_frequency, p_interval_days, extract(day from p_start_date)::int,
    p_start_date, p_start_date, p_end_date,
    coalesce(p_reminder_offset_days, 1), coalesce(p_auto_record, false),
    coalesce(p_is_emi, false), p_emi_total_installments, v_uid
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_recurring_expense_with_splits(uuid, text, text, text, text, text, text, bigint, uuid, text, jsonb, text, integer, date, date, integer, boolean, boolean, integer) from public, anon, authenticated;
grant execute on function public.create_recurring_expense_with_splits(uuid, text, text, text, text, text, text, bigint, uuid, text, jsonb, text, integer, date, date, integer, boolean, boolean, integer) to authenticated;

commit;
