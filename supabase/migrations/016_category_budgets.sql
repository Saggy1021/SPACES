-- Spaces v2 Slice 10: Per-Space Category Budgets, Monthly Overrides & Alert Threshold Tracking.
-- Incremental migration: does NOT modify 001–015.
-- Run ONCE in Supabase SQL Editor AFTER 001–015.
begin;

create table public.category_budgets (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 1 and 40),
  -- month_key = 'default' for recurring template, or 'YYYY-MM' for month-specific override
  month_key text not null default 'default' check (month_key = 'default' or month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  limit_minor bigint not null check (limit_minor >= 0 and limit_minor <= 999999999999),
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  unique (space_id, category, month_key)
);

-- Tracks which 80% / 100% alerts have already been sent to prevent duplicate notifications
create table public.budget_alert_events (
  space_id uuid not null references public.spaces(id) on delete cascade,
  category text not null,
  month_key text not null check (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  threshold_pct integer not null check (threshold_pct in (80, 100)),
  triggered_at timestamptz not null default now(),
  primary key (space_id, category, month_key, threshold_pct)
);

create index category_budgets_space_month_idx on public.category_budgets(space_id, month_key);

alter table public.category_budgets enable row level security;
alter table public.budget_alert_events enable row level security;

revoke all on public.category_budgets, public.budget_alert_events from public, anon, authenticated;
grant select on public.category_budgets, public.budget_alert_events to authenticated;

create policy category_budgets_read on public.category_budgets for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

create policy budget_alerts_read on public.budget_alert_events for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- Only owner or admin (managers) can create/update/delete category budgets
create function public.upsert_category_budget(
  p_space_id uuid,
  p_category text,
  p_month_key text,
  p_limit_minor bigint
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only the space owner or an admin can manage budgets' using errcode = '42501';
  end if;
  if p_month_key <> 'default' and p_month_key !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid month key' using errcode = '22023';
  end if;
  if p_limit_minor < 0 then
    raise exception 'Budget limit cannot be negative' using errcode = '22023';
  end if;

  insert into public.category_budgets(space_id, category, month_key, limit_minor, updated_by, updated_at)
  values (p_space_id, btrim(p_category), p_month_key, p_limit_minor, v_uid, now())
  on conflict (space_id, category, month_key) do update
    set limit_minor = excluded.limit_minor,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

create function public.delete_category_budget(
  p_space_id uuid,
  p_budget_id uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only the space owner or an admin can manage budgets' using errcode = '42501';
  end if;
  delete from public.category_budgets where id = p_budget_id and space_id = p_space_id;
end;
$$;

create function public.copy_budgets_from_month(
  p_space_id uuid,
  p_source_month text,
  p_target_month text
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only the space owner or an admin can copy budgets' using errcode = '42501';
  end if;

  insert into public.category_budgets(space_id, category, month_key, limit_minor, updated_by, updated_at)
  select space_id, category, p_target_month, limit_minor, v_uid, now()
  from public.category_budgets
  where space_id = p_space_id and month_key = p_source_month
  on conflict (space_id, category, month_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.upsert_category_budget(uuid, text, text, bigint) from public, anon, authenticated;
revoke all on function public.delete_category_budget(uuid, uuid) from public, anon, authenticated;
revoke all on function public.copy_budgets_from_month(uuid, text, text) from public, anon, authenticated;

grant execute on function public.upsert_category_budget(uuid, text, text, bigint) to authenticated;
grant execute on function public.delete_category_budget(uuid, uuid) to authenticated;
grant execute on function public.copy_budgets_from_month(uuid, text, text) to authenticated;

commit;
