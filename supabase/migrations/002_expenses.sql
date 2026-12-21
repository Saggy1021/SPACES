-- Spaces v2 Slice 2: Expenses, Equal Splits, Balances, Settlements & Safe Transfers.
-- Run ONCE in your Supabase SQL Editor AFTER 001_foundation.sql.
-- Entire migration is transactional. Does NOT modify 001_foundation.sql.
begin;

-- ============================================================================
-- 1. Tables
-- ============================================================================
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  kind text not null default 'expense' check (kind in ('expense', 'settlement')),
  title text not null check (char_length(btrim(title)) between 1 and 80 and title = btrim(title)),
  merchant text not null default '' check (char_length(merchant) <= 80),
  category text not null default 'General' check (char_length(btrim(category)) between 1 and 40 and category = btrim(category)),
  notes text not null default '' check (char_length(notes) <= 500),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 999999999999),
  currency text not null check (currency in ('INR','USD','EUR','GBP','AED','SGD','AUD','CAD')),
  spent_on date not null,
  paid_by uuid not null references auth.users(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id),
  check (kind <> 'settlement' or category = 'Settlement')
);

create unique index expenses_idempotency_idx
  on public.expenses(space_id, idempotency_key)
  where idempotency_key is not null;

create index expenses_space_date_idx
  on public.expenses(space_id, spent_on desc, created_at desc);

-- Composite FK (expense_id, space_id) guarantees splits can NEVER reference
-- an expense belonging to a different space.
create table public.expense_splits (
  expense_id uuid not null,
  space_id uuid not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  share_minor bigint not null check (share_minor >= 0 and share_minor <= 999999999999),
  primary key (expense_id, user_id),
  foreign key (expense_id, space_id) references public.expenses(id, space_id) on delete cascade
);

create index expense_splits_space_idx on public.expense_splits(space_id, user_id);

-- ============================================================================
-- 2. Currency lock: prevent relabelling historical amounts once expenses exist
-- ============================================================================
create function spaces_private.prevent_currency_change_with_expenses()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.currency is distinct from old.currency and exists (
    select 1 from public.expenses e where e.space_id = old.id
  ) then
    raise exception 'Currency cannot be changed after expenses exist' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger spaces_lock_currency_with_expenses
  before update of currency on public.spaces
  for each row execute function spaces_private.prevent_currency_change_with_expenses();

-- ============================================================================
-- 3. Row-Level Security (clients have SELECT only; mutations via RPCs)
-- ============================================================================
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;

revoke all on public.expenses, public.expense_splits from public, anon, authenticated;
grant select on public.expenses, public.expense_splits to authenticated;

create policy expenses_read on public.expenses for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

create policy expense_splits_read on public.expense_splits for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- ============================================================================
-- 4. Private authorisation helpers
-- ============================================================================
create function spaces_private.can_write(p_space_id uuid, p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space_id and (
      s.owner_id = p_uid
      or (s.kind = 'shared' and exists (
        select 1 from public.space_members m
        where m.space_id = s.id and m.user_id = p_uid
          and m.status = 'active' and m.role in ('admin', 'member')
      ))
    )
  );
$$;

create function spaces_private.is_manager(p_space_id uuid, p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space_id and (
      s.owner_id = p_uid
      or (s.kind = 'shared' and exists (
        select 1 from public.space_members m
        where m.space_id = s.id and m.user_id = p_uid
          and m.status = 'active' and m.role = 'admin'
      ))
    )
  );
$$;

create function spaces_private.is_eligible_member(p_space_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space_id and (
      s.owner_id = p_user_id
      or (s.kind = 'shared' and exists (
        select 1 from public.space_members m
        where m.space_id = s.id and m.user_id = p_user_id
          and m.status = 'active'
      ))
    )
  );
$$;

revoke all on function spaces_private.prevent_currency_change_with_expenses() from public, anon, authenticated;
revoke all on function spaces_private.can_write(uuid, uuid) from public, anon, authenticated;
revoke all on function spaces_private.is_manager(uuid, uuid) from public, anon, authenticated;
revoke all on function spaces_private.is_eligible_member(uuid, uuid) from public, anon, authenticated;

-- ============================================================================
-- 5. Deterministic equal-split helper (sum of shares == amount_minor)
-- ============================================================================
create function spaces_private.insert_equal_splits(
  p_expense_id uuid,
  p_space_id uuid,
  p_amount_minor bigint,
  p_participants uuid[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_clean uuid[];
  v_count int;
  v_base bigint;
  v_rem bigint;
  v_i int;
begin
  select array_agg(distinct u order by u) into v_clean
  from unnest(p_participants) as u
  where u is not null;

  v_count := coalesce(array_length(v_clean, 1), 0);
  if v_count = 0 then
    raise exception 'At least one participant is required' using errcode = '22023';
  end if;

  for v_i in 1..v_count loop
    if not spaces_private.is_eligible_member(p_space_id, v_clean[v_i]) then
      raise exception 'Participant is not an active member of this space' using errcode = '42501';
    end if;
  end loop;

  v_base := p_amount_minor / v_count;
  v_rem := p_amount_minor % v_count;

  for v_i in 1..v_count loop
    insert into public.expense_splits(expense_id, space_id, user_id, share_minor)
    values (
      p_expense_id,
      p_space_id,
      v_clean[v_i],
      v_base + case when v_i <= v_rem then 1 else 0 end
    );
  end loop;
end;
$$;

revoke all on function spaces_private.insert_equal_splits(uuid, uuid, bigint, uuid[]) from public, anon, authenticated;

-- ============================================================================
-- 6. Public RPCs (narrow mutation surface)
-- ============================================================================

-- List members for ONE authorised space only (never exposes unrelated users)
create function public.list_space_members(p_space_id uuid)
returns table(user_id uuid, role text, status text, label text)
language sql stable security definer set search_path = ''
as $$
  select s.owner_id, 'owner'::text, 'active'::text,
         coalesce(nullif(u.raw_user_meta_data->>'full_name',''),
                  nullif(u.raw_user_meta_data->>'name',''),
                  split_part(coalesce(u.email,''),'@',1),
                  'Owner')
  from public.spaces s
  left join auth.users u on u.id = s.owner_id
  where s.id = p_space_id
    and s.id in (select spaces_private.visible_ids())
  union all
  select m.user_id, m.role, m.status,
         coalesce(nullif(u.raw_user_meta_data->>'full_name',''),
                  nullif(u.raw_user_meta_data->>'name',''),
                  split_part(coalesce(u.email,''),'@',1),
                  'Member')
  from public.space_members m
  join public.spaces s on s.id = m.space_id
  left join auth.users u on u.id = m.user_id
  where m.space_id = p_space_id
    and s.kind = 'shared'
    and m.space_id in (select spaces_private.visible_ids());
$$;

-- Create expense or settlement atomically with deterministic equal splits
create function public.create_expense(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_merchant text,
  p_category text,
  p_notes text,
  p_amount_minor bigint,
  p_spent_on date,
  p_paid_by uuid,
  p_participants uuid[],
  p_idempotency_key text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_currency text;
  v_existing uuid;
  v_id uuid;
  v_category text;
  v_clean uuid[];
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to add expenses here' using errcode = '42501';
  end if;
  if p_kind not in ('expense', 'settlement') then
    raise exception 'Invalid record kind' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;
  if not spaces_private.is_eligible_member(p_space_id, p_paid_by) then
    raise exception 'Payer is not an active member of this space' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select e.id into v_existing
    from public.expenses e
    where e.space_id = p_space_id and e.idempotency_key = p_idempotency_key;
    if v_existing is not null then
      return v_existing;
    end if;
  end if;

  select s.currency into v_currency from public.spaces s where s.id = p_space_id;
  if v_currency is null then
    raise exception 'Space not found' using errcode = '42501';
  end if;

  v_category := case when p_kind = 'settlement' then 'Settlement' else btrim(coalesce(nullif(p_category,''), 'General')) end;

  if p_kind = 'settlement' then
    select array_agg(distinct u order by u) into v_clean
    from unnest(p_participants) as u where u is not null;
    if coalesce(array_length(v_clean, 1), 0) <> 1 or v_clean[1] = p_paid_by then
      raise exception 'Settlement requires exactly one recipient different from payer' using errcode = '22023';
    end if;
  end if;

  insert into public.expenses(
    space_id, kind, title, merchant, category, notes,
    amount_minor, currency, spent_on, paid_by, created_by, idempotency_key
  )
  values (
    p_space_id,
    p_kind,
    btrim(p_title),
    btrim(coalesce(p_merchant, '')),
    v_category,
    btrim(coalesce(p_notes, '')),
    p_amount_minor,
    v_currency,
    p_spent_on,
    p_paid_by,
    v_uid,
    p_idempotency_key
  )
  returning id into v_id;

  perform spaces_private.insert_equal_splits(v_id, p_space_id, p_amount_minor, p_participants);
  return v_id;
end;
$$;

-- Update expense atomically (owner/admin or creator with write role)
create function public.update_expense(
  p_id uuid,
  p_space_id uuid,
  p_title text,
  p_merchant text,
  p_category text,
  p_notes text,
  p_amount_minor bigint,
  p_spent_on date,
  p_paid_by uuid,
  p_participants uuid[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_created_by uuid;
  v_clean uuid[];
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  select e.kind, e.created_by into v_kind, v_created_by
  from public.expenses e
  where e.id = p_id and e.space_id = p_space_id;

  if not found then
    raise exception 'Expense not found or not permitted' using errcode = '42501';
  end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to edit this expense' using errcode = '42501';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;

  if not spaces_private.is_eligible_member(p_space_id, p_paid_by) then
    raise exception 'Payer is not an active member of this space' using errcode = '42501';
  end if;

  if v_kind = 'settlement' then
    select array_agg(distinct u order by u) into v_clean
    from unnest(p_participants) as u where u is not null;
    if coalesce(array_length(v_clean, 1), 0) <> 1 or v_clean[1] = p_paid_by then
      raise exception 'Settlement requires exactly one recipient different from payer' using errcode = '22023';
    end if;
  end if;

  update public.expenses set
    title = btrim(p_title),
    merchant = btrim(coalesce(p_merchant, '')),
    category = case when v_kind = 'settlement' then 'Settlement' else btrim(coalesce(nullif(p_category,''), 'General')) end,
    notes = btrim(coalesce(p_notes, '')),
    amount_minor = p_amount_minor,
    spent_on = p_spent_on,
    paid_by = p_paid_by,
    updated_at = now()
  where id = p_id and space_id = p_space_id;

  delete from public.expense_splits where expense_id = p_id and space_id = p_space_id;
  perform spaces_private.insert_equal_splits(p_id, p_space_id, p_amount_minor, p_participants);
end;
$$;

-- Delete expense (owner/admin or creator with write role)
create function public.delete_expense(p_id uuid, p_space_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_created_by uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  select e.created_by into v_created_by
  from public.expenses e
  where e.id = p_id and e.space_id = p_space_id;

  if not found then
    raise exception 'Expense not found or not permitted' using errcode = '42501';
  end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to delete this expense' using errcode = '42501';
  end if;

  delete from public.expenses where id = p_id and space_id = p_space_id;
end;
$$;

-- Safe atomic Copy / Move expense between authorised spaces.
-- Creates a brand new independent record (no private backlink).
-- Blocks incompatible currencies and blocks Move of shared debt/settlements.
create function public.transfer_expense(
  p_expense_id uuid,
  p_source_space_id uuid,
  p_dest_space_id uuid,
  p_mode text,
  p_paid_by uuid,
  p_participants uuid[],
  p_idempotency_key text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_src public.expenses%rowtype;
  v_src_currency text;
  v_dest_currency text;
  v_split_count int;
  v_other_split_count int;
  v_existing uuid;
  v_new_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_mode not in ('copy', 'move') then
    raise exception 'Transfer mode must be copy or move' using errcode = '22023';
  end if;
  if p_source_space_id = p_dest_space_id then
    raise exception 'Destination space must be different from source space' using errcode = '22023';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    raise exception 'Valid idempotency key required' using errcode = '22023';
  end if;

  -- Check destination write permission & idempotency
  if not spaces_private.can_write(p_dest_space_id, v_uid) then
    raise exception 'You do not have permission to add expenses in the destination space' using errcode = '42501';
  end if;

  select e.id into v_existing
  from public.expenses e
  where e.space_id = p_dest_space_id and e.idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return v_existing;
  end if;

  -- Check source read permission
  if not (p_source_space_id in (select spaces_private.visible_ids())) then
    raise exception 'Source space not found or not permitted' using errcode = '42501';
  end if;

  select * into v_src
  from public.expenses e
  where e.id = p_expense_id and e.space_id = p_source_space_id;
  if not found then
    raise exception 'Expense not found in source space' using errcode = '42501';
  end if;

  -- Currency compatibility check (never relabel amounts)
  select currency into v_src_currency from public.spaces where id = p_source_space_id;
  select currency into v_dest_currency from public.spaces where id = p_dest_space_id;
  if v_src.currency <> v_dest_currency or v_src_currency <> v_dest_currency then
    raise exception 'Currency mismatch: cannot transfer between % and %', v_src.currency, v_dest_currency using errcode = '22023';
  end if;

  -- Move safety rules: protect shared balances & settled financial history
  if p_mode = 'move' then
    if not (spaces_private.is_manager(p_source_space_id, v_uid) or (v_src.created_by = v_uid and spaces_private.can_write(p_source_space_id, v_uid))) then
      raise exception 'You do not have permission to move this expense from the source space' using errcode = '42501';
    end if;
    if v_src.kind = 'settlement' then
      raise exception 'Settlement payments cannot be moved between spaces' using errcode = '22023';
    end if;
    select count(*), count(*) filter (where es.user_id <> v_src.paid_by)
    into v_split_count, v_other_split_count
    from public.expense_splits es
    where es.expense_id = v_src.id and es.space_id = v_src.space_id;
    if v_split_count > 1 or v_other_split_count > 0 then
      raise exception 'Shared expenses with balances cannot be moved. Use Copy instead.' using errcode = '22023';
    end if;
  end if;

  if not spaces_private.is_eligible_member(p_dest_space_id, p_paid_by) then
    raise exception 'Selected payer is not an active member of the destination space' using errcode = '42501';
  end if;

  -- Independent destination record (no link back to source space/id)
  insert into public.expenses(
    space_id, kind, title, merchant, category, notes,
    amount_minor, currency, spent_on, paid_by, created_by, idempotency_key
  )
  values (
    p_dest_space_id,
    case when v_src.kind = 'settlement' then 'expense' else v_src.kind end,
    v_src.title,
    v_src.merchant,
    case when v_src.category = 'Settlement' then 'General' else v_src.category end,
    v_src.notes,
    v_src.amount_minor,
    v_dest_currency,
    v_src.spent_on,
    p_paid_by,
    v_uid,
    p_idempotency_key
  )
  returning id into v_new_id;

  perform spaces_private.insert_equal_splits(v_new_id, p_dest_space_id, v_src.amount_minor, p_participants);

  -- Delete original only AFTER verified destination creation (atomic tx)
  if p_mode = 'move' then
    delete from public.expenses where id = v_src.id and space_id = v_src.space_id;
  end if;

  return v_new_id;
end;
$$;

revoke all on function public.list_space_members(uuid) from public, anon, authenticated;
revoke all on function public.create_expense(uuid, text, text, text, text, text, bigint, date, uuid, uuid[], text) from public, anon, authenticated;
revoke all on function public.update_expense(uuid, uuid, text, text, text, text, bigint, date, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.delete_expense(uuid, uuid) from public, anon, authenticated;
revoke all on function public.transfer_expense(uuid, uuid, uuid, text, uuid, uuid[], text) from public, anon, authenticated;

grant execute on function public.list_space_members(uuid) to authenticated;
grant execute on function public.create_expense(uuid, text, text, text, text, text, bigint, date, uuid, uuid[], text) to authenticated;
grant execute on function public.update_expense(uuid, uuid, text, text, text, text, bigint, date, uuid, uuid[]) to authenticated;
grant execute on function public.delete_expense(uuid, uuid) to authenticated;
grant execute on function public.transfer_expense(uuid, uuid, uuid, text, uuid, uuid[], text) to authenticated;

commit;
