-- Spaces v2 Slice 4: Notes, Repeating Reminders, Events & Safe Transfers.
-- Run ONCE in Supabase SQL Editor AFTER 001, 002, 003, and 004.
-- Entire migration is transactional. Does NOT modify earlier migrations.
begin;

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'reminder', 'event')),
  title text not null check (char_length(btrim(title)) between 1 and 120 and title = btrim(title)),
  body text not null default '' check (char_length(body) <= 2000),
  due_date date,
  due_time time,
  timezone text not null default 'Asia/Kolkata',
  reminder_offset text not null default 'none' check (reminder_offset in ('none', 'on_day', '1d_before', '3d_before', '1w_before')),
  repeat_rule text not null default 'none' check (repeat_rule in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  completed_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id)
);

create unique index notes_idempotency_idx
  on public.notes(space_id, idempotency_key)
  where idempotency_key is not null;

create index notes_space_due_idx on public.notes(space_id, due_date, created_at desc);

alter table public.notes enable row level security;
revoke all on public.notes from public, anon, authenticated;
grant select on public.notes to authenticated;

create policy notes_read on public.notes for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

create function public.create_note(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_due_date date default null,
  p_due_time time default null,
  p_reminder_offset text default 'none',
  p_repeat_rule text default 'none',
  p_idempotency_key text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_existing uuid;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to add notes here' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select n.id into v_existing
    from public.notes n
    where n.space_id = p_space_id and n.idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;

  select timezone into v_tz from public.spaces where id = p_space_id;

  insert into public.notes(
    space_id, kind, title, body, due_date, due_time, timezone,
    reminder_offset, repeat_rule, created_by, idempotency_key
  )
  values (
    p_space_id, p_kind, btrim(p_title), btrim(coalesce(p_body, '')),
    p_due_date, p_due_time, coalesce(v_tz, 'Asia/Kolkata'),
    coalesce(p_reminder_offset, 'none'), coalesce(p_repeat_rule, 'none'),
    v_uid, p_idempotency_key
  )
  returning id into v_id;

  return v_id;
end;
$$;

create function public.update_note(
  p_id uuid,
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_due_date date default null,
  p_due_time time default null,
  p_reminder_offset text default 'none',
  p_repeat_rule text default 'none'
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_created_by uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select created_by into v_created_by from public.notes where id = p_id and space_id = p_space_id;
  if not found then raise exception 'Item not found or not permitted' using errcode = '42501'; end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to edit this item' using errcode = '42501';
  end if;

  update public.notes set
    kind = p_kind,
    title = btrim(p_title),
    body = btrim(coalesce(p_body, '')),
    due_date = p_due_date,
    due_time = p_due_time,
    reminder_offset = coalesce(p_reminder_offset, 'none'),
    repeat_rule = coalesce(p_repeat_rule, 'none'),
    updated_at = now()
  where id = p_id and space_id = p_space_id;
end;
$$;

-- Completing a repeating reminder advances due_date instead of permanently completing it.
create function public.complete_note(
  p_id uuid,
  p_space_id uuid,
  p_next_due_date date default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n public.notes%rowtype;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into v_n from public.notes where id = p_id and space_id = p_space_id;
  if not found then raise exception 'Item not found or not permitted' using errcode = '42501'; end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_n.created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to complete this item' using errcode = '42501';
  end if;

  if v_n.repeat_rule <> 'none' and p_next_due_date is not null then
    update public.notes
    set due_date = p_next_due_date, completed_at = null, updated_at = now()
    where id = p_id and space_id = p_space_id;
  else
    update public.notes
    set completed_at = coalesce(completed_at, now()), updated_at = now()
    where id = p_id and space_id = p_space_id;
  end if;
end;
$$;

create function public.reopen_note(p_id uuid, p_space_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_created_by uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select created_by into v_created_by from public.notes where id = p_id and space_id = p_space_id;
  if not found then raise exception 'Item not found or not permitted' using errcode = '42501'; end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to reopen this item' using errcode = '42501';
  end if;

  update public.notes set completed_at = null, updated_at = now()
  where id = p_id and space_id = p_space_id;
end;
$$;

create function public.delete_note(p_id uuid, p_space_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_created_by uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select created_by into v_created_by from public.notes where id = p_id and space_id = p_space_id;
  if not found then raise exception 'Item not found or not permitted' using errcode = '42501'; end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_created_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to delete this item' using errcode = '42501';
  end if;

  delete from public.notes where id = p_id and space_id = p_space_id;
end;
$$;

create function public.transfer_note(
  p_note_id uuid,
  p_source_space_id uuid,
  p_dest_space_id uuid,
  p_mode text,
  p_copy_schedule boolean,
  p_idempotency_key text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_src public.notes%rowtype;
  v_existing uuid;
  v_new_id uuid;
  v_tz text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_mode not in ('copy', 'move') then raise exception 'Invalid transfer mode' using errcode = '22023'; end if;
  if p_source_space_id = p_dest_space_id then raise exception 'Destination must differ from source' using errcode = '22023'; end if;
  if not spaces_private.can_write(p_dest_space_id, v_uid) then
    raise exception 'No write permission in destination space' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select id into v_existing from public.notes where space_id = p_dest_space_id and idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;

  if not (p_source_space_id in (select spaces_private.visible_ids())) then
    raise exception 'Source space not permitted' using errcode = '42501';
  end if;

  select * into v_src from public.notes where id = p_note_id and space_id = p_source_space_id;
  if not found then raise exception 'Item not found in source space' using errcode = '42501'; end if;

  if p_mode = 'move' and not (spaces_private.is_manager(p_source_space_id, v_uid) or (v_src.created_by = v_uid and spaces_private.can_write(p_source_space_id, v_uid))) then
    raise exception 'No permission to move this item' using errcode = '42501';
  end if;

  select timezone into v_tz from public.spaces where id = p_dest_space_id;

  insert into public.notes(
    space_id, kind, title, body, due_date, due_time, timezone,
    reminder_offset, repeat_rule, created_by, idempotency_key
  )
  values (
    p_dest_space_id,
    case when p_copy_schedule then v_src.kind else 'note' end,
    v_src.title,
    v_src.body,
    case when p_copy_schedule then v_src.due_date else null end,
    case when p_copy_schedule then v_src.due_time else null end,
    coalesce(v_tz, 'Asia/Kolkata'),
    case when p_copy_schedule then v_src.reminder_offset else 'none' end,
    case when p_copy_schedule then v_src.repeat_rule else 'none' end,
    v_uid,
    p_idempotency_key
  )
  returning id into v_new_id;

  if p_mode = 'move' then
    delete from public.notes where id = v_src.id and space_id = v_src.space_id;
  end if;

  return v_new_id;
end;
$$;

revoke all on function public.create_note(uuid, text, text, text, date, time, text, text, text) from public, anon, authenticated;
revoke all on function public.update_note(uuid, uuid, text, text, text, date, time, text, text) from public, anon, authenticated;
revoke all on function public.complete_note(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.reopen_note(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_note(uuid, uuid) from public, anon, authenticated;
revoke all on function public.transfer_note(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated;

grant execute on function public.create_note(uuid, text, text, text, date, time, text, text, text) to authenticated;
grant execute on function public.update_note(uuid, uuid, text, text, text, date, time, text, text) to authenticated;
grant execute on function public.complete_note(uuid, uuid, date) to authenticated;
grant execute on function public.reopen_note(uuid, uuid) to authenticated;
grant execute on function public.delete_note(uuid, uuid) to authenticated;
grant execute on function public.transfer_note(uuid, uuid, uuid, text, boolean, text) to authenticated;

commit;
