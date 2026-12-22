-- Spaces v2 Slice 10B: Fix Web Push private schema RPCs, recurring participant validation,
-- and idempotent budget threshold alert generation.
-- Incremental migration: does NOT modify 001–016.
-- Run ONCE in Supabase SQL Editor AFTER 001–016.
begin;

-- ============================================================================
-- 1. Server-only RPCs for spaces_private.push_subscriptions (uses auth_secret)
-- ============================================================================
create function public.srv_get_push_subscriptions(p_user_id uuid)
returns table(id uuid, endpoint text, p256dh text, auth_secret text)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.endpoint, s.p256dh, s.auth_secret
  from spaces_private.push_subscriptions s
  where s.user_id = p_user_id;
$$;

create function public.srv_delete_push_subscription(p_subscription_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from spaces_private.push_subscriptions where id = p_subscription_id;
$$;

revoke all on function public.srv_get_push_subscriptions(uuid) from public, anon, authenticated;
revoke all on function public.srv_delete_push_subscription(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.srv_get_push_subscriptions(uuid) to service_role;
    grant execute on function public.srv_delete_push_subscription(uuid) to service_role;
  end if;
end $$;

-- ============================================================================
-- 2. Harden recurring schedule creation & editing against outsider participants
-- ============================================================================
create or replace function public.update_recurring_expense_with_splits(
  p_space_id uuid,
  p_recurring_id uuid,
  p_title text,
  p_merchant text,
  p_expense_type text,
  p_amount_minor bigint,
  p_paid_by uuid,
  p_participant_ids uuid[],
  p_split_mode text,
  p_split_inputs jsonb,
  p_frequency text,
  p_reminder_offset_days integer,
  p_auto_record boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_verified jsonb;
  v_invalid_member boolean;
  v_verified_uids uuid[];
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to edit recurring schedules here' using errcode = '42501';
  end if;

  select
    jsonb_agg(
      jsonb_build_object('user_id', r.user_id, 'share_minor', r.share_minor, 'input_value', r.input_value)
      order by r.user_id
    ),
    array_agg(r.user_id order by r.user_id)
  into v_verified, v_verified_uids
  from spaces_private.verify_and_compute_splits(p_amount_minor, p_split_mode, p_split_inputs) r;

  -- Every participant (payer + all split participants) must be an active member or owner
  select exists (
    select 1 from (
      select p_paid_by as uid
      union
      select unnest(v_verified_uids) as uid
      union
      select unnest(p_participant_ids) as uid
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

  update public.recurring_expenses
  set title = btrim(p_title),
      merchant = coalesce(btrim(p_merchant), ''),
      expense_type = coalesce(p_expense_type, expense_type),
      amount_minor = p_amount_minor,
      paid_by = p_paid_by,
      participant_ids = v_verified_uids,
      split_mode = p_split_mode,
      split_inputs = v_verified,
      frequency = p_frequency,
      reminder_offset_days = coalesce(p_reminder_offset_days, reminder_offset_days),
      auto_record = coalesce(p_auto_record, auto_record),
      status = case when status = 'needs_review' then 'active' else status end,
      updated_at = now()
  where id = p_recurring_id and space_id = p_space_id;
  if not found then raise exception 'Recurring expense not found' using errcode = '42501'; end if;
end;
$$;

-- ============================================================================
-- 3. Automatic idempotent budget threshold alert evaluation (80% & 100%)
-- ============================================================================
create function public.evaluate_budget_alerts(
  p_space_id uuid,
  p_month_key text
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_start date;
  v_end date;
  v_owner uuid;
  v_kind text;
  v_row record;
  v_pct integer;
  v_thresh integer;
  v_inserted integer := 0;
  v_rowcount integer;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_month_key !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid month key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.spaces s where s.id = p_space_id and s.id in (select spaces_private.visible_ids())) then
    raise exception 'Space not accessible' using errcode = '42501';
  end if;

  select owner_id, kind into v_owner, v_kind from public.spaces where id = p_space_id;
  v_start := (p_month_key || '-01')::date;
  v_end := (v_start + interval '1 month')::date;

  for v_row in
    with effective_budgets as (
      select distinct on (category) category, limit_minor
      from public.category_budgets
      where space_id = p_space_id and month_key in ('default', p_month_key) and limit_minor > 0
      order by category, (case when month_key = p_month_key then 0 else 1 end)
    ),
    actual_spend as (
      select category, coalesce(sum(amount_minor), 0)::bigint as spent_minor
      from public.expenses
      where space_id = p_space_id
        and kind <> 'settlement'
        and spent_on >= v_start and spent_on < v_end
      group by category
    )
    select b.category, b.limit_minor, coalesce(a.spent_minor, 0)::bigint as spent_minor
    from effective_budgets b
    left join actual_spend a on a.category = b.category
  loop
    v_pct := floor((v_row.spent_minor::numeric * 100) / v_row.limit_minor::numeric)::int;
    foreach v_thresh in array array[80, 100] loop
      if v_pct >= v_thresh then
        insert into public.budget_alert_events(space_id, category, month_key, threshold_pct)
        values (p_space_id, v_row.category, p_month_key, v_thresh)
        on conflict (space_id, category, month_key, threshold_pct) do nothing;
        get diagnostics v_rowcount = row_count;
        if v_rowcount > 0 then
          insert into public.notifications(user_id, space_id, kind, title, body, link_path)
          values (
            v_owner,
            p_space_id,
            'system',
            case when v_thresh = 100 then 'Budget limit reached' else 'Budget approaching limit' end,
            case
              when v_kind = 'personal' then 'A private space budget reached ' || v_thresh || '%.'
              else v_row.category || ' reached ' || v_thresh || '% for ' || p_month_key || '.'
            end,
            '/spaces/' || p_space_id::text || '/budgets?month=' || p_month_key
          );
          v_inserted := v_inserted + 1;
        end if;
      end if;
    end loop;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.evaluate_budget_alerts(uuid, text) from public, anon, authenticated;
grant execute on function public.evaluate_budget_alerts(uuid, text) to authenticated;

commit;
