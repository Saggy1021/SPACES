-- Spaces v2 Slice 7: Receipt Scanner metadata, attachment link & duplicate detection.
-- Incremental migration: does NOT modify 001–007 or duplicate existing tables.
-- Run ONCE in Supabase SQL Editor AFTER 001–007.
begin;

-- Optional receipt metadata columns on existing expenses table.
-- Raw OCR text is intentionally NOT stored.
alter table public.expenses
  add column if not exists payment_method text not null default '' check (char_length(payment_method) <= 40),
  add column if not exists tx_reference text check (tx_reference is null or char_length(btrim(tx_reference)) between 1 and 100),
  add column if not exists receipt_file_id uuid,
  add column if not exists receipt_sha256 text check (receipt_sha256 is null or char_length(receipt_sha256) = 64);

-- Ensure receipt_file_id can only ever reference a file in the SAME space.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'expenses_receipt_file_space_fk'
  ) then
    alter table public.expenses
      add constraint expenses_receipt_file_space_fk
      foreign key (receipt_file_id, space_id)
      references public.files(id, space_id)
      on delete set null (receipt_file_id);
  end if;
end $$;

create index if not exists expenses_receipt_sha256_idx
  on public.expenses(space_id, receipt_sha256)
  where receipt_sha256 is not null;

create index if not exists expenses_tx_reference_idx
  on public.expenses(space_id, tx_reference)
  where tx_reference is not null;

-- Attach an already-uploaded receipt file to an expense in the same space.
create function public.attach_receipt_file(
  p_space_id uuid,
  p_expense_id uuid,
  p_file_id uuid,
  p_sha256 text default null,
  p_payment_method text default '',
  p_tx_reference text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_created_by uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to attach receipts here' using errcode = '42501';
  end if;

  select created_by into v_created_by
  from public.expenses
  where id = p_expense_id and space_id = p_space_id;
  if not found then raise exception 'Expense not found in this space' using errcode = '42501'; end if;

  if v_created_by <> v_uid and not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'You do not have permission to modify this expense' using errcode = '42501';
  end if;

  if p_file_id is not null and not exists (
    select 1 from public.files where id = p_file_id and space_id = p_space_id
  ) then
    raise exception 'Receipt file not found in this space' using errcode = '42501';
  end if;

  update public.expenses
  set receipt_file_id = p_file_id,
      receipt_sha256 = coalesce(nullif(btrim(p_sha256), ''), receipt_sha256),
      payment_method = coalesce(nullif(btrim(p_payment_method), ''), payment_method),
      tx_reference = coalesce(nullif(btrim(p_tx_reference), ''), tx_reference),
      updated_at = now()
  where id = p_expense_id and space_id = p_space_id;
end;
$$;

-- Find potential duplicate expenses strictly inside the caller's authorised space.
-- Never exposes expenses belonging to inaccessible rooms.
create function public.find_duplicate_expenses(
  p_space_id uuid,
  p_amount_minor bigint default null,
  p_spent_on date default null,
  p_merchant text default '',
  p_tx_reference text default null,
  p_sha256 text default null
)
returns table(
  expense_id uuid,
  title text,
  merchant text,
  amount_minor bigint,
  currency text,
  spent_on date,
  match_reasons text[]
)
language sql stable security definer set search_path = ''
as $$
  select
    e.id,
    e.title,
    e.merchant,
    e.amount_minor,
    e.currency,
    e.spent_on,
    array_remove(array[
      case when p_sha256 is not null and char_length(btrim(p_sha256)) = 64 and e.receipt_sha256 = btrim(p_sha256) then 'sha256' end,
      case when p_tx_reference is not null and char_length(btrim(p_tx_reference)) >= 4 and lower(e.tx_reference) = lower(btrim(p_tx_reference)) then 'tx_reference' end,
      case when p_amount_minor is not null and p_spent_on is not null and e.amount_minor = p_amount_minor and e.spent_on = p_spent_on then 'amount_date' end,
      case when p_merchant is not null and char_length(btrim(p_merchant)) >= 3 and lower(e.merchant) = lower(btrim(p_merchant)) and p_amount_minor is not null and e.amount_minor = p_amount_minor then 'merchant_amount' end
    ], null) as match_reasons
  from public.expenses e
  where e.space_id = p_space_id
    and e.space_id in (select spaces_private.visible_ids())
    and (
      (p_sha256 is not null and char_length(btrim(p_sha256)) = 64 and e.receipt_sha256 = btrim(p_sha256))
      or (p_tx_reference is not null and char_length(btrim(p_tx_reference)) >= 4 and lower(e.tx_reference) = lower(btrim(p_tx_reference)))
      or (p_amount_minor is not null and p_spent_on is not null and e.amount_minor = p_amount_minor and e.spent_on = p_spent_on)
      or (p_merchant is not null and char_length(btrim(p_merchant)) >= 3 and lower(e.merchant) = lower(btrim(p_merchant)) and p_amount_minor is not null and e.amount_minor = p_amount_minor)
    )
  order by e.spent_on desc, e.created_at desc
  limit 10;
$$;

revoke all on function public.attach_receipt_file(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.find_duplicate_expenses(uuid, bigint, date, text, text, text) from public, anon, authenticated;

grant execute on function public.attach_receipt_file(uuid, uuid, uuid, text, text, text) to authenticated;
grant execute on function public.find_duplicate_expenses(uuid, bigint, date, text, text, text) to authenticated;

commit;
