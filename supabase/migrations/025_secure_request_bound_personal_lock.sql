-- Spaces v2 Migration 025: Request-bound Personal Space unlock proof
-- across BOTH read RLS policies and write permission helpers (can_write / is_manager).
-- Incremental migration: does NOT modify 001–024.
-- Run ONCE in Supabase SQL Editor AFTER 001–024.
begin;

-- ============================================================================
-- 1. Extend unlock sessions with auth_session_id binding & revocation state
--    Invalidate legacy unbound unlock rows (preserves PIN/password hashes).
-- ============================================================================
alter table spaces_private.personal_unlock_sessions
  add column if not exists auth_session_id text,
  add column if not exists revoked_at timestamptz;

delete from spaces_private.personal_unlock_sessions where auth_session_id is null;

-- ============================================================================
-- 2. Request-bound unlock proof verification (reads x-spaces-unlock header)
--    Fails closed when header is missing, malformed, expired, revoked, or mismatched.
-- ============================================================================
create or replace function spaces_private.is_personal_unlocked(p_space_id uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_enabled boolean;
  v_headers_raw text;
  v_token text;
  v_token_hash text;
begin
  -- Shared rooms are unaffected by Personal Space lock
  select kind into v_kind from public.spaces where id = p_space_id;
  if not found or v_kind = 'shared' then
    return true;
  end if;

  if v_uid is null then
    return false;
  end if;

  -- Lock disabled or never configured -> unlocked
  select enabled into v_enabled
  from spaces_private.personal_lock_settings
  where user_id = v_uid;
  if not found or not coalesce(v_enabled, false) then
    return true;
  end if;

  -- Read request-scoped proof forwarded by the trusted server client
  v_headers_raw := current_setting('request.headers', true);
  if v_headers_raw is null or v_headers_raw = '' then
    return false;
  end if;

  begin
    v_token := v_headers_raw::jsonb ->> 'x-spaces-unlock';
  exception when others then
    return false;
  end;

  if v_token is null or char_length(v_token) < 32 then
    return false;
  end if;

  v_token_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');

  return exists (
    select 1 from spaces_private.personal_unlock_sessions u
    where u.user_id = v_uid
      and u.token_hash = v_token_hash
      and u.revoked_at is null
      and u.expires_at > now()
  );
end;
$$;

-- ============================================================================
-- 3. Enforce Personal Space lock inside write helpers (can_write / is_manager)
--    Blocks ALL authenticated Personal Space mutations while locked.
-- ============================================================================
create or replace function spaces_private.can_write(p_space_id uuid, p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space_id and (
      (s.owner_id = p_uid and (s.kind = 'shared' or spaces_private.is_personal_unlocked(s.id)))
      or (s.kind = 'shared' and exists (
        select 1 from public.space_members m
        where m.space_id = s.id and m.user_id = p_uid
          and m.status = 'active' and m.role in ('admin', 'member')
      ))
    )
  );
$$;

create or replace function spaces_private.is_manager(p_space_id uuid, p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space_id and (
      (s.owner_id = p_uid and (s.kind = 'shared' or spaces_private.is_personal_unlocked(s.id)))
      or (s.kind = 'shared' and exists (
        select 1 from public.space_members m
        where m.space_id = s.id and m.user_id = p_uid
          and m.status = 'active' and m.role = 'admin'
      ))
    )
  );
$$;

-- Update server-only create/verify RPCs to support auth_session_id & revoked_at
create or replace function public.srv_clear_unlock_sessions(p_user_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update spaces_private.personal_unlock_sessions
  set revoked_at = now()
  where user_id = p_user_id and revoked_at is null;
$$;

commit;
