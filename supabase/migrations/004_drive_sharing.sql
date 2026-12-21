-- Spaces v2 Slice 3B: Mandatory Drive Onboarding, Exact Folder Structure,
-- Folder-Level Named Sharing, Narrow Server-Side Token Broker, Minimal Invites & Revocation.
-- Run ONCE in Supabase SQL Editor AFTER 001, 002, and 003.
-- Entire migration is transactional. Does NOT overwrite earlier migrations.
begin;

-- ============================================================================
-- 1. Security hardening: revoke client access to encrypted token RPC
--    Drive credentials must NEVER be returned to browser/client JWT sessions.
-- ============================================================================
revoke execute on function public.get_own_drive_token_enc() from authenticated, anon, public;

-- ============================================================================
-- 2. Expand files MIME & category allowlists for Photos / Videos / Other Files
-- ============================================================================
alter table public.files drop constraint if exists files_mime_type_check;
alter table public.files add constraint files_mime_type_check check (mime_type in (
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
));

alter table public.files drop constraint if exists files_category_check;
alter table public.files add constraint files_category_check check (
  category in ('Receipt', 'Document', 'Photo', 'Video', 'Contract', 'ID', 'Other', 'Other Files')
);

-- ============================================================================
-- 3. Stable per-space Google Drive folder registry
-- ============================================================================
create table public.space_drive_folders (
  space_id uuid primary key references public.spaces(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete restrict,
  space_folder_id text not null check (char_length(space_folder_id) between 1 and 200),
  receipts_folder_id text,
  documents_folder_id text,
  photos_folder_id text,
  videos_folder_id text,
  other_folder_id text,
  provisioned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.space_drive_folders enable row level security;
revoke all on public.space_drive_folders from public, anon, authenticated;
grant select on public.space_drive_folders to authenticated;

create policy space_drive_folders_read on public.space_drive_folders
  for select to authenticated
  using (space_id in (select spaces_private.visible_ids()));

-- ============================================================================
-- 4. App-managed named Google Drive folder permissions (SHARED SPACES ONLY)
--    Composite FK (space_id, space_kind) physically blocks Personal Space sharing.
-- ============================================================================
create table public.drive_folder_permissions (
  space_id uuid not null,
  space_kind text not null default 'shared' check (space_kind = 'shared'),
  user_id uuid not null references auth.users(id) on delete restrict,
  email text not null check (char_length(btrim(email)) between 3 and 254),
  drive_permission_id text,
  status text not null default 'pending' check (status in ('pending', 'active', 'revoke_pending', 'revoked', 'failed')),
  last_error text not null default '' check (char_length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  primary key (space_id, user_id),
  foreign key (space_id, space_kind) references public.spaces(id, kind) on delete cascade
);

alter table public.drive_folder_permissions enable row level security;
revoke all on public.drive_folder_permissions from public, anon, authenticated;
grant select on public.drive_folder_permissions to authenticated;

-- Allow RLS policies on drive_folder_permissions and space_invitations to check manager role
grant execute on function spaces_private.is_manager(uuid, uuid) to authenticated;

create policy drive_perms_read on public.drive_folder_permissions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or spaces_private.is_manager(space_id, (select auth.uid()))
  );

-- ============================================================================
-- 5. Minimal secure single-use invitations (SHARED SPACES ONLY)
--    Stores SHA-256 token_hash only; raw token is never persisted in DB.
-- ============================================================================
create table public.space_invitations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  space_kind text not null default 'shared' check (space_kind = 'shared'),
  email text not null check (char_length(btrim(email)) between 3 and 254 and email = lower(btrim(email))),
  role text not null check (role in ('admin', 'member', 'viewer')),
  token_hash text not null unique check (char_length(token_hash) = 64),
  invited_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (space_id, space_kind) references public.spaces(id, kind) on delete cascade
);

create index space_invitations_space_idx on public.space_invitations(space_id, status);

alter table public.space_invitations enable row level security;
revoke all on public.space_invitations from public, anon, authenticated;
grant select on public.space_invitations to authenticated;

create policy space_invitations_read on public.space_invitations
  for select to authenticated
  using (spaces_private.is_manager(space_id, (select auth.uid())));

-- ============================================================================
-- 6. RPCs for folders, invitations, membership removal & permission tracking
-- ============================================================================

create function public.save_space_drive_folders(
  p_space_id uuid,
  p_space_folder_id text,
  p_receipts_folder_id text,
  p_documents_folder_id text,
  p_photos_folder_id text,
  p_videos_folder_id text,
  p_other_folder_id text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select owner_id into v_owner from public.spaces where id = p_space_id;
  if v_owner is null or v_owner <> v_uid then
    raise exception 'Only the space owner can register Drive folders' using errcode = '42501';
  end if;

  insert into public.space_drive_folders(
    space_id, owner_id, space_folder_id,
    receipts_folder_id, documents_folder_id, photos_folder_id, videos_folder_id, other_folder_id,
    provisioned_at, updated_at
  )
  values (
    p_space_id, v_owner, btrim(p_space_folder_id),
    p_receipts_folder_id, p_documents_folder_id, p_photos_folder_id, p_videos_folder_id, p_other_folder_id,
    now(), now()
  )
  on conflict (space_id) do update set
    space_folder_id = excluded.space_folder_id,
    receipts_folder_id = coalesce(excluded.receipts_folder_id, public.space_drive_folders.receipts_folder_id),
    documents_folder_id = coalesce(excluded.documents_folder_id, public.space_drive_folders.documents_folder_id),
    photos_folder_id = coalesce(excluded.photos_folder_id, public.space_drive_folders.photos_folder_id),
    videos_folder_id = coalesce(excluded.videos_folder_id, public.space_drive_folders.videos_folder_id),
    other_folder_id = coalesce(excluded.other_folder_id, public.space_drive_folders.other_folder_id),
    updated_at = now();
end;
$$;

create function public.create_space_invitation(
  p_space_id uuid,
  p_email text,
  p_role text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_owner uuid;
  v_clean_email text := lower(btrim(p_email));
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  select kind, owner_id into v_kind, v_owner from public.spaces where id = p_space_id;
  if not found or v_kind <> 'shared' then
    raise exception 'Invitations are only allowed for shared spaces' using errcode = '42501';
  end if;

  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only owner or admin can invite members' using errcode = '42501';
  end if;

  -- Admins cannot appoint other admins
  if p_role = 'admin' and v_owner <> v_uid then
    raise exception 'Only the space owner can invite an admin' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'member', 'viewer') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;

  if v_clean_email = '' or position('@' in v_clean_email) < 2 then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;

  if p_expires_at <= now() then
    raise exception 'Invitation expiry must be in the future' using errcode = '22023';
  end if;

  insert into public.space_invitations(space_id, space_kind, email, role, token_hash, invited_by, expires_at)
  values (p_space_id, 'shared', v_clean_email, p_role, p_token_hash, v_uid, p_expires_at)
  returning id into v_id;

  return v_id;
end;
$$;

create function public.revoke_space_invitation(p_invite_id uuid, p_space_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only owner or admin can revoke invitations' using errcode = '42501';
  end if;
  update public.space_invitations
  set status = 'revoked'
  where id = p_invite_id and space_id = p_space_id and status = 'pending';
end;
$$;

create function public.inspect_space_invitation(p_token_hash text)
returns table(
  invite_id uuid,
  space_id uuid,
  space_name text,
  role text,
  status text,
  expires_at timestamptz,
  recipient_matches boolean
)
language sql stable security definer set search_path = ''
as $$
  select
    i.id,
    i.space_id,
    s.name,
    i.role,
    i.status,
    i.expires_at,
    lower(coalesce((select u.email from auth.users u where u.id = (select auth.uid())), '')) = i.email
  from public.space_invitations i
  join public.spaces s on s.id = i.space_id
  where i.token_hash = p_token_hash
    and s.kind = 'shared';
$$;

create function public.accept_space_invitation(p_token_hash text)
returns table(space_id uuid, role text, recipient_email text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_inv public.space_invitations%rowtype;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  select lower(btrim(coalesce(u.email, ''))) into v_email
  from auth.users u where u.id = v_uid;

  select * into v_inv
  from public.space_invitations i
  where i.token_hash = p_token_hash
  for update;

  if not found or v_inv.space_kind <> 'shared' then
    raise exception 'Invitation not found' using errcode = '42501';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Invitation is no longer active' using errcode = '22023';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'Invitation has expired' using errcode = '22023';
  end if;
  if v_email = '' or v_email <> v_inv.email then
    raise exception 'This invitation is bound to a different Google account' using errcode = '42501';
  end if;

  insert into public.space_members(space_id, space_kind, user_id, role, status, joined_at)
  values (v_inv.space_id, 'shared', v_uid, v_inv.role, 'active', now())
  on conflict (space_id, user_id) do update set
    role = excluded.role,
    status = 'active',
    joined_at = now();

  update public.space_invitations
  set status = 'accepted', accepted_by = v_uid
  where id = v_inv.id;

  insert into public.drive_folder_permissions(space_id, space_kind, user_id, email, status, updated_at)
  values (v_inv.space_id, 'shared', v_uid, v_email, 'pending', now())
  on conflict (space_id, user_id) do update set
    email = excluded.email,
    status = 'pending',
    last_error = '',
    updated_at = now();

  return query select v_inv.space_id, v_inv.role, v_email;
end;
$$;

create function public.decline_space_invitation(p_token_hash text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select lower(btrim(coalesce(u.email, ''))) into v_email from auth.users u where u.id = v_uid;
  update public.space_invitations
  set status = 'declined'
  where token_hash = p_token_hash and status = 'pending' and email = v_email;
end;
$$;

create function public.remove_space_member(p_space_id uuid, p_user_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_target_role text;
  v_perm_id text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select owner_id into v_owner from public.spaces where id = p_space_id and kind = 'shared';
  if not found then raise exception 'Shared space not found' using errcode = '42501'; end if;
  if p_user_id = v_owner then raise exception 'Cannot remove the space owner' using errcode = '42501'; end if;

  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only owner or admin can remove members' using errcode = '42501';
  end if;

  select role into v_target_role from public.space_members where space_id = p_space_id and user_id = p_user_id;
  if not found then raise exception 'Member not found' using errcode = '42501'; end if;
  if v_target_role = 'admin' and v_owner <> v_uid then
    raise exception 'Only the space owner can remove an admin' using errcode = '42501';
  end if;

  -- Immediately revoke Spaces access
  update public.space_members set status = 'removed'
  where space_id = p_space_id and user_id = p_user_id;

  -- Mark corresponding Drive permission for revocation tracking & retry
  update public.drive_folder_permissions
  set status = case when drive_permission_id is not null then 'revoke_pending' else 'revoked' end,
      updated_at = now()
  where space_id = p_space_id and user_id = p_user_id
  returning drive_permission_id into v_perm_id;

  return v_perm_id;
end;
$$;

-- Owner/broker updates Drive permission tracking state
create function public.record_drive_permission_state(
  p_space_id uuid,
  p_user_id uuid,
  p_drive_permission_id text,
  p_status text,
  p_last_error text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'revoke_pending', 'revoked', 'failed') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.drive_folder_permissions
  set drive_permission_id = coalesce(p_drive_permission_id, drive_permission_id),
      status = p_status,
      last_error = left(coalesce(p_last_error, ''), 300),
      updated_at = now()
  where space_id = p_space_id and user_id = p_user_id;
end;
$$;

revoke all on function public.save_space_drive_folders(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_space_invitation(uuid, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_space_invitation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.inspect_space_invitation(text) from public, anon, authenticated;
revoke all on function public.accept_space_invitation(text) from public, anon, authenticated;
revoke all on function public.decline_space_invitation(text) from public, anon, authenticated;
revoke all on function public.remove_space_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.record_drive_permission_state(uuid, uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.save_space_drive_folders(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.create_space_invitation(uuid, text, text, text, timestamptz) to authenticated;
grant execute on function public.revoke_space_invitation(uuid, uuid) to authenticated;
grant execute on function public.inspect_space_invitation(text) to authenticated;
grant execute on function public.accept_space_invitation(text) to authenticated;
grant execute on function public.decline_space_invitation(text) to authenticated;
grant execute on function public.remove_space_member(uuid, uuid) to authenticated;
grant execute on function public.record_drive_permission_state(uuid, uuid, text, text, text) to authenticated;

-- ============================================================================
-- 7. Service-role-ONLY broker helper for server-side owner token lookup.
--    Revoked from public, anon, and authenticated!
-- ============================================================================
create function spaces_private.broker_get_drive_token(p_owner_id uuid)
returns table(refresh_token_enc text, root_folder_id text, account_email text)
language sql stable security definer set search_path = ''
as $$
  select d.refresh_token_enc, d.root_folder_id, d.account_email
  from spaces_private.drive_connections d
  where d.user_id = p_owner_id;
$$;

revoke all on function spaces_private.broker_get_drive_token(uuid) from public, anon, authenticated;

commit;
