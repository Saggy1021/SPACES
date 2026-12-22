-- Spaces v2 Slice 14: Optional Personal Space Lock (6-digit PIN / Password)
-- Server-verified hashed credentials, persistent rate-limiting cooldowns,
-- and short-lived unlock sessions.
-- Incremental migration: does NOT modify 001–019.
-- Run ONCE in Supabase SQL Editor AFTER 001–019.
begin;

create table spaces_private.personal_lock_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  lock_method text not null default 'pin6' check (lock_method in ('pin6', 'password')),
  secret_hash text,
  timeout_minutes integer not null default 5 check (timeout_minutes in (0, 1, 5, 15, 30)),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table spaces_private.personal_unlock_sessions (
  token_hash text primary key check (char_length(token_hash) = 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index unlock_sessions_user_idx on spaces_private.personal_unlock_sessions(user_id, expires_at);

revoke all on spaces_private.personal_lock_settings from public, anon, authenticated;
revoke all on spaces_private.personal_unlock_sessions from public, anon, authenticated;

-- Non-secret status for the signed-in user's own lock configuration
create function public.get_own_lock_status()
returns table(
  enabled boolean,
  lock_method text,
  timeout_minutes integer,
  failed_attempts integer,
  locked_until timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select s.enabled, s.lock_method, s.timeout_minutes, s.failed_attempts, s.locked_until
  from spaces_private.personal_lock_settings s
  where s.user_id = (select auth.uid());
$$;

-- Server-only RPCs (revoked from clients; called via trusted Next.js server actions)
create function public.srv_get_lock_secret(p_user_id uuid)
returns table(
  enabled boolean,
  lock_method text,
  secret_hash text,
  timeout_minutes integer,
  failed_attempts integer,
  locked_until timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select s.enabled, s.lock_method, s.secret_hash, s.timeout_minutes, s.failed_attempts, s.locked_until
  from spaces_private.personal_lock_settings s
  where s.user_id = p_user_id;
$$;

create function public.srv_save_lock_settings(
  p_user_id uuid,
  p_enabled boolean,
  p_lock_method text,
  p_secret_hash text,
  p_timeout_minutes integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into spaces_private.personal_lock_settings(
    user_id, enabled, lock_method, secret_hash, timeout_minutes, failed_attempts, locked_until, updated_at
  ) values (
    p_user_id, p_enabled, p_lock_method, p_secret_hash, p_timeout_minutes, 0, null, now()
  )
  on conflict (user_id) do update set
    enabled = excluded.enabled,
    lock_method = excluded.lock_method,
    secret_hash = coalesce(excluded.secret_hash, spaces_private.personal_lock_settings.secret_hash),
    timeout_minutes = excluded.timeout_minutes,
    failed_attempts = 0,
    locked_until = null,
    updated_at = now();
end;
$$;

create function public.srv_record_lock_failure(p_user_id uuid)
returns table(failed_attempts integer, locked_until timestamptz)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_attempts integer;
  v_until timestamptz;
begin
  update spaces_private.personal_lock_settings
  set failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else locked_until end,
      updated_at = now()
  where user_id = p_user_id
  returning personal_lock_settings.failed_attempts, personal_lock_settings.locked_until
  into v_attempts, v_until;

  return query select v_attempts, v_until;
end;
$$;

create function public.srv_create_unlock_session(
  p_user_id uuid,
  p_token_hash text,
  p_ttl_seconds integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update spaces_private.personal_lock_settings
  set failed_attempts = 0, locked_until = null, updated_at = now()
  where user_id = p_user_id;

  insert into spaces_private.personal_unlock_sessions(token_hash, user_id, expires_at)
  values (p_token_hash, p_user_id, now() + make_interval(secs => greatest(60, p_ttl_seconds)));
end;
$$;

create function public.srv_verify_unlock_session(
  p_user_id uuid,
  p_token_hash text
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from spaces_private.personal_unlock_sessions
    where user_id = p_user_id and token_hash = p_token_hash and expires_at > now()
  );
$$;

create function public.srv_clear_unlock_sessions(p_user_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from spaces_private.personal_unlock_sessions where user_id = p_user_id;
$$;

revoke all on function public.get_own_lock_status() from public, anon, authenticated;
grant execute on function public.get_own_lock_status() to authenticated;

revoke all on function public.srv_get_lock_secret(uuid) from public, anon, authenticated;
revoke all on function public.srv_save_lock_settings(uuid, boolean, text, text, integer) from public, anon, authenticated;
revoke all on function public.srv_record_lock_failure(uuid) from public, anon, authenticated;
revoke all on function public.srv_create_unlock_session(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.srv_verify_unlock_session(uuid, text) from public, anon, authenticated;
revoke all on function public.srv_clear_unlock_sessions(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.srv_get_lock_secret(uuid) to service_role;
    grant execute on function public.srv_save_lock_settings(uuid, boolean, text, text, integer) to service_role;
    grant execute on function public.srv_record_lock_failure(uuid) to service_role;
    grant execute on function public.srv_create_unlock_session(uuid, text, integer) to service_role;
    grant execute on function public.srv_verify_unlock_session(uuid, text) to service_role;
    grant execute on function public.srv_clear_unlock_sessions(uuid) to service_role;
  end if;
end $$;

commit;
