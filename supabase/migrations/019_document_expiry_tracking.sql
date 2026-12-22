-- Spaces v2 Slice 12: Document Expiry Tracking, Renewal History & Idempotent Reminders.
-- Incremental migration: does NOT modify 001–018.
-- Run ONCE in Supabase SQL Editor AFTER 001–018.
begin;

create table public.document_expiries (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  file_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  doc_type text not null default 'Custom' check (char_length(btrim(doc_type)) between 1 and 40),
  provider text not null default '' check (char_length(provider) <= 80),
  issue_date date,
  expiry_date date not null,
  renewal_cost_minor bigint check (renewal_cost_minor is null or renewal_cost_minor >= 0),
  notes text not null default '' check (char_length(notes) <= 500),
  reminder_offsets integer[] not null default array[30, 7, 1, 0],
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id),
  -- Composite FK ensures linked Drive file MUST belong to the SAME space
  foreign key (file_id, space_id) references public.files(id, space_id) on delete set null (file_id)
);

create table public.document_renewal_history (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  space_id uuid not null,
  previous_expiry_date date not null,
  new_expiry_date date not null,
  previous_file_id uuid,
  renewal_cost_minor bigint,
  renewed_by uuid not null references auth.users(id) on delete restrict,
  renewed_at timestamptz not null default now(),
  foreign key (document_id, space_id) references public.document_expiries(id, space_id) on delete cascade
);

create index document_expiries_space_date_idx on public.document_expiries(space_id, status, expiry_date);
create index document_renewals_doc_idx on public.document_renewal_history(document_id, renewed_at desc);

alter table public.document_expiries enable row level security;
alter table public.document_renewal_history enable row level security;

revoke all on public.document_expiries, public.document_renewal_history from public, anon, authenticated;
grant select on public.document_expiries, public.document_renewal_history to authenticated;

create policy doc_expiries_read on public.document_expiries for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

create policy doc_renewals_read on public.document_renewal_history for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- Helper: schedule idempotent push notification jobs for each reminder offset
create function spaces_private.schedule_document_expiry_jobs(
  p_doc_id uuid,
  p_space_id uuid,
  p_user_id uuid,
  p_expiry_date date,
  p_offsets integer[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_off integer;
  v_sched timestamptz;
begin
  -- Cancel any previously pending push jobs for this document
  update public.notification_jobs
  set status = 'cancelled'
  where space_id = p_space_id
    and status = 'pending'
    and idempotency_key like ('expiry-' || left(p_doc_id::text, 8) || '-%');

  foreach v_off in array coalesce(p_offsets, array[30, 7, 1, 0]) loop
    if v_off >= 0 and v_off <= 365 then
      v_sched := ((p_expiry_date - v_off)::text || ' 09:00:00+05:30')::timestamptz;
      insert into public.notification_jobs(
        user_id, space_id, source_kind, channel, scheduled_for, status, idempotency_key
      ) values (
        p_user_id, p_space_id, 'expiry', 'push', v_sched, 'pending',
        'expiry-' || left(p_doc_id::text, 8) || '-' || to_char(p_expiry_date, 'YYYYMMDD') || '-d' || v_off
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end loop;
end;
$$;

create function public.create_document_expiry(
  p_space_id uuid,
  p_title text,
  p_doc_type text,
  p_provider text,
  p_issue_date date,
  p_expiry_date date,
  p_renewal_cost_minor bigint,
  p_notes text,
  p_file_id uuid,
  p_reminder_offsets integer[]
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to track documents here' using errcode = '42501';
  end if;

  if p_file_id is not null and not exists (
    select 1 from public.files where id = p_file_id and space_id = p_space_id
  ) then
    raise exception 'Linked file does not belong to this space' using errcode = '42501';
  end if;

  insert into public.document_expiries(
    space_id, file_id, title, doc_type, provider, issue_date, expiry_date,
    renewal_cost_minor, notes, reminder_offsets, created_by
  ) values (
    p_space_id, p_file_id, btrim(p_title), coalesce(nullif(btrim(p_doc_type), ''), 'Custom'),
    coalesce(btrim(p_provider), ''), p_issue_date, p_expiry_date,
    p_renewal_cost_minor, coalesce(p_notes, ''),
    coalesce(p_reminder_offsets, array[30, 7, 1, 0]), v_uid
  ) returning id into v_id;

  -- Sync expiry_date onto linked file if present
  if p_file_id is not null then
    update public.files set expiry_date = p_expiry_date where id = p_file_id and space_id = p_space_id;
  end if;

  perform spaces_private.schedule_document_expiry_jobs(v_id, p_space_id, v_uid, p_expiry_date, coalesce(p_reminder_offsets, array[30, 7, 1, 0]));
  return v_id;
end;
$$;

-- Transactional renewal: archives old expiry into history, updates expiry, cancels old jobs, schedules new jobs
create function public.renew_document_expiry(
  p_space_id uuid,
  p_document_id uuid,
  p_new_expiry_date date,
  p_renewal_cost_minor bigint default null,
  p_new_file_id uuid default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_doc public.document_expiries%rowtype;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to renew documents here' using errcode = '42501';
  end if;

  select * into v_doc
  from public.document_expiries
  where id = p_document_id and space_id = p_space_id
  for update;
  if not found then raise exception 'Document not found' using errcode = '42501'; end if;

  if p_new_file_id is not null and not exists (
    select 1 from public.files where id = p_new_file_id and space_id = p_space_id
  ) then
    raise exception 'Replacement file does not belong to this space' using errcode = '42501';
  end if;

  insert into public.document_renewal_history(
    document_id, space_id, previous_expiry_date, new_expiry_date,
    previous_file_id, renewal_cost_minor, renewed_by
  ) values (
    v_doc.id, v_doc.space_id, v_doc.expiry_date, p_new_expiry_date,
    v_doc.file_id, coalesce(p_renewal_cost_minor, v_doc.renewal_cost_minor), v_uid
  );

  update public.document_expiries
  set expiry_date = p_new_expiry_date,
      file_id = coalesce(p_new_file_id, file_id),
      renewal_cost_minor = coalesce(p_renewal_cost_minor, renewal_cost_minor),
      status = 'active',
      updated_at = now()
  where id = v_doc.id;

  if coalesce(p_new_file_id, v_doc.file_id) is not null then
    update public.files
    set expiry_date = p_new_expiry_date
    where id = coalesce(p_new_file_id, v_doc.file_id) and space_id = p_space_id;
  end if;

  perform spaces_private.schedule_document_expiry_jobs(v_doc.id, v_doc.space_id, v_doc.created_by, p_new_expiry_date, v_doc.reminder_offsets);
end;
$$;

create function public.set_document_expiry_status(
  p_space_id uuid,
  p_document_id uuid,
  p_status text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to update documents here' using errcode = '42501';
  end if;
  if p_status not in ('active', 'archived') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.document_expiries set status = p_status, updated_at = now()
  where id = p_document_id and space_id = p_space_id;
  if p_status = 'archived' then
    update public.notification_jobs set status = 'cancelled'
    where space_id = p_space_id and status = 'pending'
      and idempotency_key like ('expiry-' || left(p_document_id::text, 8) || '-%');
  end if;
end;
$$;

create function public.delete_document_expiry(
  p_space_id uuid,
  p_document_id uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to delete documents here' using errcode = '42501';
  end if;
  update public.notification_jobs set status = 'cancelled'
  where space_id = p_space_id and status = 'pending'
    and idempotency_key like ('expiry-' || left(p_document_id::text, 8) || '-%');
  delete from public.document_expiries where id = p_document_id and space_id = p_space_id;
end;
$$;

revoke all on function spaces_private.schedule_document_expiry_jobs(uuid, uuid, uuid, date, integer[]) from public, anon, authenticated;
revoke all on function public.create_document_expiry(uuid, text, text, text, date, date, bigint, text, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.renew_document_expiry(uuid, uuid, date, bigint, uuid) from public, anon, authenticated;
revoke all on function public.set_document_expiry_status(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.delete_document_expiry(uuid, uuid) from public, anon, authenticated;

grant execute on function public.create_document_expiry(uuid, text, text, text, date, date, bigint, text, uuid, integer[]) to authenticated;
grant execute on function public.renew_document_expiry(uuid, uuid, date, bigint, uuid) to authenticated;
grant execute on function public.set_document_expiry_status(uuid, uuid, text) to authenticated;
grant execute on function public.delete_document_expiry(uuid, uuid) to authenticated;

commit;
