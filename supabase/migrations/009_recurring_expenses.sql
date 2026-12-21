-- Spaces v2 Slice 8: Recurring Expenses, EMIs, Anchored Recurrence & Idempotent Occurrences.
-- Incremental migration: does NOT modify 001–008.
-- Run ONCE in Supabase SQL Editor AFTER 001–008.
begin;

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  merchant text not null default '' check (char_length(merchant) <= 80),
  expense_type text not null default 'Other' check (expense_type in (
    'Rent', 'Subscription', 'EMI', 'Utility', 'Insurance', 'Membership', 'Recharge', 'Salary', 'Other'
  )),
  category text not null default 'Bills' check (char_length(btrim(category)) between 1 and 40),
  payment_method text not null default '' check (char_length(payment_method) <= 40),
  notes text not null default '' check (char_length(notes) <= 500),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 999999999999),
  currency text not null check (currency in ('INR','USD','EUR','GBP','AED','SGD','AUD','CAD')),
  paid_by uuid not null references auth.users(id) on delete restrict,
  participant_ids uuid[] not null check (cardinality(participant_ids) >= 1),
  split_mode text not null default 'equal' check (split_mode in ('equal', 'custom')), -- extensible for Slice 9
  frequency text not null check (frequency in ('daily', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'custom')),
  interval_days integer check (interval_days is null or (interval_days >= 1 and interval_days <= 365)),
  anchor_day integer check (anchor_day is null or (anchor_day >= 1 and anchor_day <= 31)),
  start_date date not null,
  next_due_date date not null,
  end_date date,
  timezone text not null default 'Asia/Kolkata',
  reminder_offset_days integer not null default 1 check (reminder_offset_days between 0 and 30),
  auto_record boolean not null default false,
  is_emi boolean not null default false,
  emi_total_installments integer check (emi_total_installments is null or (emi_total_installments >= 1 and emi_total_installments <= 600)),
  emi_recorded_installments integer not null default 0 check (emi_recorded_installments >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'needs_review', 'ended')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id)
);

create table public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  recurring_id uuid not null,
  space_id uuid not null,
  due_date date not null,
  status text not null check (status in ('scheduled', 'recorded', 'skipped')),
  expense_id uuid references public.expenses(id) on delete set null,
  recorded_at timestamptz,
  unique (recurring_id, due_date),
  foreign key (recurring_id, space_id) references public.recurring_expenses(id, space_id) on delete cascade
);

create index recurring_expenses_space_idx on public.recurring_expenses(space_id, status, next_due_date);
create index recurring_occurrences_space_idx on public.recurring_occurrences(space_id, due_date desc);

alter table public.recurring_expenses enable row level security;
alter table public.recurring_occurrences enable row level security;

revoke all on public.recurring_expenses, public.recurring_occurrences from public, anon, authenticated;
grant select on public.recurring_expenses, public.recurring_occurrences to authenticated;

create policy recurring_read on public.recurring_expenses for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

create policy recurring_occ_read on public.recurring_occurrences for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- Helper: advance a date preserving anchor_day for month-based recurrences
create function spaces_private.advance_recurring_date(
  p_date date,
  p_frequency text,
  p_interval_days integer,
  p_anchor_day integer
)
returns date
language plpgsql immutable
as $$
declare
  v_anchor integer := coalesce(p_anchor_day, extract(day from p_date)::int);
  v_target date;
  v_last_day integer;
  v_months integer;
begin
  case p_frequency
    when 'daily' then return p_date + 1;
    when 'weekly' then return p_date + 7;
    when 'fortnightly' then return p_date + 14;
    when 'custom' then return p_date + coalesce(p_interval_days, 30);
    when 'monthly' then v_months := 1;
    when 'quarterly' then v_months := 3;
    when 'half_yearly' then v_months := 6;
    when 'yearly' then v_months := 12;
    else v_months := 1;
  end case;

  v_target := (date_trunc('month', p_date) + make_interval(months => v_months))::date;
  v_last_day := extract(day from (date_trunc('month', v_target) + interval '1 month - 1 day'))::int;
  return v_target + (least(v_anchor, v_last_day) - 1);
end;
$$;

create function public.create_recurring_expense(
  p_space_id uuid,
  p_title text,
  p_merchant text,
  p_expense_type text,
  p_category text,
  p_payment_method text,
  p_notes text,
  p_amount_minor bigint,
  p_paid_by uuid,
  p_participant_ids uuid[],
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
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to create recurring expenses here' using errcode = '42501';
  end if;
  select currency into v_currency from public.spaces where id = p_space_id;
  if not found then raise exception 'Space not found' using errcode = '42501'; end if;

  insert into public.recurring_expenses(
    space_id, title, merchant, expense_type, category, payment_method, notes,
    amount_minor, currency, paid_by, participant_ids, frequency, interval_days,
    anchor_day, start_date, next_due_date, end_date, reminder_offset_days,
    auto_record, is_emi, emi_total_installments, created_by
  ) values (
    p_space_id, btrim(p_title), coalesce(btrim(p_merchant), ''),
    coalesce(p_expense_type, 'Other'), coalesce(nullif(btrim(p_category), ''), 'Bills'),
    coalesce(btrim(p_payment_method), ''), coalesce(p_notes, ''),
    p_amount_minor, v_currency, p_paid_by, p_participant_ids,
    p_frequency, p_interval_days,
    extract(day from p_start_date)::int,
    p_start_date, p_start_date, p_end_date,
    coalesce(p_reminder_offset_days, 1),
    coalesce(p_auto_record, false),
    coalesce(p_is_emi, false),
    p_emi_total_installments,
    v_uid
  ) returning id into v_id;

  return v_id;
end;
$$;

create function public.set_recurring_status(
  p_space_id uuid,
  p_recurring_id uuid,
  p_status text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to update recurring expenses here' using errcode = '42501';
  end if;
  if p_status not in ('active', 'paused', 'ended') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.recurring_expenses
  set status = p_status, updated_at = now()
  where id = p_recurring_id and space_id = p_space_id;
  if not found then raise exception 'Recurring expense not found' using errcode = '42501'; end if;
end;
$$;

create function public.record_recurring_occurrence(
  p_space_id uuid,
  p_recurring_id uuid,
  p_due_date date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rec public.recurring_expenses%rowtype;
  v_due date;
  v_existing_exp uuid;
  v_exp_id uuid;
  v_next date;
  v_new_emi integer;
  v_new_status text;
  v_idem text;
  v_bad_member boolean;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to record recurring expenses here' using errcode = '42501';
  end if;

  select * into v_rec
  from public.recurring_expenses
  where id = p_recurring_id and space_id = p_space_id
  for update;
  if not found then raise exception 'Recurring expense not found' using errcode = '42501'; end if;

  v_due := coalesce(p_due_date, v_rec.next_due_date);

  -- Idempotency: return existing expense if this occurrence was already recorded
  select expense_id into v_existing_exp
  from public.recurring_occurrences
  where recurring_id = v_rec.id and due_date = v_due and status = 'recorded';
  if found and v_existing_exp is not null then
    return v_existing_exp;
  end if;

  -- Check if payer or any participant was removed from the shared space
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

  v_idem := 'rec-' || left(v_rec.id::text, 12) || '-' || to_char(v_due, 'YYYYMMDD');
  v_exp_id := public.create_expense(
    v_rec.space_id, 'expense', v_rec.title, v_rec.merchant,
    v_rec.category, v_rec.notes, v_rec.amount_minor, v_due,
    v_rec.paid_by, v_rec.participant_ids, v_idem
  );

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

create function public.skip_recurring_occurrence(
  p_space_id uuid,
  p_recurring_id uuid
)
returns date
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rec public.recurring_expenses%rowtype;
  v_next date;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to skip recurring expenses here' using errcode = '42501';
  end if;

  select * into v_rec
  from public.recurring_expenses
  where id = p_recurring_id and space_id = p_space_id
  for update;
  if not found then raise exception 'Recurring expense not found' using errcode = '42501'; end if;

  insert into public.recurring_occurrences(recurring_id, space_id, due_date, status, recorded_at)
  values (v_rec.id, v_rec.space_id, v_rec.next_due_date, 'skipped', now())
  on conflict (recurring_id, due_date) do nothing;

  v_next := spaces_private.advance_recurring_date(v_rec.next_due_date, v_rec.frequency, v_rec.interval_days, v_rec.anchor_day);
  update public.recurring_expenses
  set next_due_date = v_next, updated_at = now()
  where id = v_rec.id;

  return v_next;
end;
$$;

revoke all on function public.create_recurring_expense(uuid, text, text, text, text, text, text, bigint, uuid, uuid[], text, integer, date, date, integer, boolean, boolean, integer) from public, anon, authenticated;
revoke all on function public.set_recurring_status(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.record_recurring_occurrence(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.skip_recurring_occurrence(uuid, uuid) from public, anon, authenticated;

grant execute on function public.create_recurring_expense(uuid, text, text, text, text, text, text, bigint, uuid, uuid[], text, integer, date, date, integer, boolean, boolean, integer) to authenticated;
grant execute on function public.set_recurring_status(uuid, uuid, text) to authenticated;
grant execute on function public.record_recurring_occurrence(uuid, uuid, date) to authenticated;
grant execute on function public.skip_recurring_occurrence(uuid, uuid) to authenticated;

commit;
