-- Spaces v2 Slice 3: Google Drive File Locker (per-space owner storage).
-- Run ONCE in your Supabase SQL Editor AFTER 001_foundation.sql and 002_expenses.sql.
-- Entire migration is transactional. Does NOT modify earlier migrations.
begin;

-- ============================================================================
-- 1. Server-only encrypted Google Drive connections
--    Stored inside spaces_private schema so client APIs can NEVER read tokens.
-- ============================================================================
create table spaces_private.drive_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_email text not null default '',
  root_folder_id text,
  refresh_token_enc text not null,
  updated_at timestamptz not null default now()
);

revoke all on spaces_private.drive_connections from public, anon, authenticated;

-- ============================================================================
-- 2. File metadata table (actual bytes live in the space OWNER's Google Drive)
-- ============================================================================
create table public.files (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  drive_file_id text not null check (char_length(drive_file_id) between 1 and 200),
  drive_owner_id uuid not null references auth.users(id) on delete restrict,
  folder_id text,
  name text not null check (char_length(btrim(name)) between 1 and 140),
  mime_type text not null check (mime_type in (
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256 text check (sha256 is null or char_length(sha256) = 64),
  category text not null default 'Document' check (category in ('Document', 'Receipt', 'Contract', 'ID', 'Other')),
  expiry_date date,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (id, space_id)
);

create unique index files_idempotency_idx
  on public.files(space_id, idempotency_key)
  where idempotency_key is not null;

create index files_space_created_idx on public.files(space_id, created_at desc);

alter table public.files enable row level security;
revoke all on public.files from public, anon, authenticated;
grant select on public.files to authenticated;

create policy files_read on public.files for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- ============================================================================
-- 3. Narrow RPCs (NO client access to raw refresh tokens)
-- ============================================================================

-- Save caller's own encrypted Google Drive refresh token
create function public.save_own_drive_connection(
  p_account_email text,
  p_root_folder_id text,
  p_refresh_token_enc text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_refresh_token_enc is null or char_length(p_refresh_token_enc) < 20 then
    raise exception 'Invalid encrypted token payload' using errcode = '22023';
  end if;
  insert into spaces_private.drive_connections(user_id, account_email, root_folder_id, refresh_token_enc, updated_at)
  values (v_uid, btrim(coalesce(p_account_email, '')), p_root_folder_id, p_refresh_token_enc, now())
  on conflict (user_id) do update set
    account_email = excluded.account_email,
    root_folder_id = coalesce(excluded.root_folder_id, spaces_private.drive_connections.root_folder_id),
    refresh_token_enc = excluded.refresh_token_enc,
    updated_at = now();
end;
$$;

-- Disconnect caller's own Google Drive
create function public.disconnect_own_drive()
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  delete from spaces_private.drive_connections where user_id = v_uid;
end;
$$;

-- Non-secret status for the caller's own Drive connection
create function public.get_own_drive_status()
returns table(connected boolean, account_email text, root_folder_id text, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select true, d.account_email, d.root_folder_id, d.updated_at
  from spaces_private.drive_connections d
  where d.user_id = (select auth.uid());
$$;

-- Non-secret status for a space owner's Drive (NEVER exposes tokens)
create function public.get_space_drive_status(p_space_id uuid)
returns table(connected boolean, owner_is_caller boolean, account_email text, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select
    (d.user_id is not null),
    (s.owner_id = (select auth.uid())),
    case when s.owner_id = (select auth.uid()) then coalesce(d.account_email, '') else '' end,
    d.updated_at
  from public.spaces s
  left join spaces_private.drive_connections d on d.user_id = s.owner_id
  where s.id = p_space_id
    and s.id in (select spaces_private.visible_ids());
$$;

-- Server-only encrypted token lookup for the caller's own Drive (owner uploads/downloads)
create function public.get_own_drive_token_enc()
returns table(refresh_token_enc text, root_folder_id text, account_email text)
language sql stable security definer set search_path = ''
as $$
  select d.refresh_token_enc, d.root_folder_id, d.account_email
  from spaces_private.drive_connections d
  where d.user_id = (select auth.uid());
$$;

-- Register uploaded file metadata atomically
create function public.register_file(
  p_space_id uuid,
  p_drive_file_id text,
  p_folder_id text,
  p_name text,
  p_mime_type text,
  p_size_bytes bigint,
  p_sha256 text,
  p_category text,
  p_expiry_date date default null,
  p_idempotency_key text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_existing uuid;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.can_write(p_space_id, v_uid) then
    raise exception 'You do not have permission to upload files to this space' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select f.id into v_existing
    from public.files f
    where f.space_id = p_space_id and f.idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;

  select s.owner_id into v_owner from public.spaces s where s.id = p_space_id;
  if v_owner is null then raise exception 'Space not found' using errcode = '42501'; end if;

  insert into public.files(
    space_id, drive_file_id, drive_owner_id, folder_id, name,
    mime_type, size_bytes, sha256, category, expiry_date, uploaded_by, idempotency_key
  )
  values (
    p_space_id, btrim(p_drive_file_id), v_owner, p_folder_id, btrim(p_name),
    p_mime_type, p_size_bytes, p_sha256,
    case when p_category in ('Document','Receipt','Contract','ID','Other') then p_category else 'Document' end,
    p_expiry_date, v_uid, p_idempotency_key
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Delete file metadata (owner/admin or uploader)
create function public.delete_file_record(p_id uuid, p_space_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_uploaded_by uuid;
  v_drive_id text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  select f.uploaded_by, f.drive_file_id into v_uploaded_by, v_drive_id
  from public.files f
  where f.id = p_id and f.space_id = p_space_id;

  if not found then
    raise exception 'File not found or not permitted' using errcode = '42501';
  end if;

  if not (spaces_private.is_manager(p_space_id, v_uid) or (v_uploaded_by = v_uid and spaces_private.can_write(p_space_id, v_uid))) then
    raise exception 'You do not have permission to delete this file' using errcode = '42501';
  end if;

  delete from public.files where id = p_id and space_id = p_space_id;
  return v_drive_id;
end;
$$;

revoke all on function public.save_own_drive_connection(text, text, text) from public, anon, authenticated;
revoke all on function public.disconnect_own_drive() from public, anon, authenticated;
revoke all on function public.get_own_drive_status() from public, anon, authenticated;
revoke all on function public.get_space_drive_status(uuid) from public, anon, authenticated;
revoke all on function public.get_own_drive_token_enc() from public, anon, authenticated;
revoke all on function public.register_file(uuid, text, text, text, text, bigint, text, text, date, text) from public, anon, authenticated;
revoke all on function public.delete_file_record(uuid, uuid) from public, anon, authenticated;

grant execute on function public.save_own_drive_connection(text, text, text) to authenticated;
grant execute on function public.disconnect_own_drive() to authenticated;
grant execute on function public.get_own_drive_status() to authenticated;
grant execute on function public.get_space_drive_status(uuid) to authenticated;
grant execute on function public.get_own_drive_token_enc() to authenticated;
grant execute on function public.register_file(uuid, text, text, text, text, bigint, text, text, date, text) to authenticated;
grant execute on function public.delete_file_record(uuid, uuid) to authenticated;

commit;
