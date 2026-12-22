-- Incremental security hardening. Apply after 026; old lock hashes are retained.
begin;

alter table spaces_private.personal_lock_settings add column lock_version bigint not null default 1;
update spaces_private.personal_unlock_sessions set revoked_at = now() where revoked_at is null;

-- Bind the unlock to the verified Supabase login session, not just the user.
create function spaces_private.request_auth_session_id()
returns uuid language plpgsql stable set search_path = '' as $$
begin
  return (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid;
exception when others then return null;
end;
$$;

create function spaces_private.has_bound_unlock(p_user uuid, p_session uuid, p_hash text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from spaces_private.personal_unlock_sessions u
    join auth.sessions a on a.id = p_session and a.user_id = p_user
    where u.user_id = p_user and u.auth_session_id = p_session::text
      and u.token_hash = p_hash and u.revoked_at is null and u.expires_at > now()
  );
$$;

create or replace function spaces_private.is_personal_unlocked(p_space_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_kind text;
  v_token text;
begin
  select owner_id, kind into v_owner, v_kind from public.spaces where id = p_space_id;
  if not found then return false; end if;
  if v_kind = 'shared' then return true; end if;
  if auth.uid() is distinct from v_owner then return false; end if;
  if not exists (select 1 from spaces_private.personal_lock_settings where user_id = v_owner and enabled)
    then return true; end if;
  begin
    v_token := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-spaces-unlock';
  exception when others then return false;
  end;
  if v_token is null or v_token !~ '^[a-f0-9]{64}$' then return false; end if;
  return spaces_private.has_bound_unlock(v_owner, spaces_private.request_auth_session_id(),
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'));
end;
$$;

-- A single authenticated check used by both page guards and Drive route preflight.
create function public.check_space_access(p_space_id uuid, p_write boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and p_space_id in (select spaces_private.visible_ids())
    and spaces_private.is_personal_unlocked(p_space_id)
    and (not p_write or spaces_private.can_write(p_space_id, auth.uid()));
$$;

-- Reserve attempts before expensive credential verification. All credential
-- entry points use the same counter; concurrent requests cannot bypass it.
create function public.srv_reserve_lock_attempt(p_user_id uuid)
returns table(enabled boolean, lock_method text, secret_hash text, timeout_minutes integer,
  lock_version bigint, allowed boolean)
language plpgsql security definer set search_path = '' as $$
declare r spaces_private.personal_lock_settings%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select * into r from spaces_private.personal_lock_settings l where l.user_id = p_user_id for update;
  if not found then return query select false, 'pin6'::text, null::text, 5, 0::bigint, true; return; end if;
  if not r.enabled then
    return query select r.enabled, r.lock_method, r.secret_hash, r.timeout_minutes, r.lock_version, true; return;
  end if;
  if r.locked_until > now() then
    return query select r.enabled, r.lock_method, null::text, r.timeout_minutes, r.lock_version, false; return;
  end if;
  if r.locked_until is not null then r.failed_attempts := 0; end if;
  update spaces_private.personal_lock_settings l
    set failed_attempts = r.failed_attempts + 1,
        locked_until = case when r.failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end
    where l.user_id = p_user_id;
  return query select r.enabled, r.lock_method, r.secret_hash, r.timeout_minutes, r.lock_version, true;
end;
$$;

create function public.srv_save_bound_lock_settings(p_user_id uuid, p_expected_version bigint,
  p_enabled boolean, p_lock_method text, p_secret_hash text, p_timeout_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare r spaces_private.personal_lock_settings%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select * into r from spaces_private.personal_lock_settings where user_id = p_user_id for update;
  if coalesce(r.lock_version, 0) <> p_expected_version then
    raise exception 'Lock settings changed; retry' using errcode = '40001';
  end if;
  if p_enabled and (coalesce(p_secret_hash, r.secret_hash) is null or
      (p_lock_method is distinct from r.lock_method and p_secret_hash is null)) then
    raise exception 'New credential required' using errcode = '22023';
  end if;
  perform public.srv_save_lock_settings(p_user_id,p_enabled,p_lock_method,p_secret_hash,p_timeout_minutes);
  update spaces_private.personal_lock_settings set lock_version = p_expected_version + 1 where user_id = p_user_id;
  perform public.srv_clear_unlock_sessions(p_user_id);
end;
$$;

create function public.srv_create_bound_unlock_session(p_user_id uuid, p_auth_session_id uuid,
  p_token_hash text, p_expected_version bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare r spaces_private.personal_lock_settings%rowtype; v_ttl integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select * into r from spaces_private.personal_lock_settings where user_id = p_user_id for update;
  if not found or not r.enabled or r.lock_version <> p_expected_version
    or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
    or not exists(select 1 from auth.sessions where id = p_auth_session_id and user_id = p_user_id)
  then raise exception 'Invalid or stale unlock request' using errcode = '42501'; end if;
  v_ttl := greatest(60, r.timeout_minutes * 60);
  update spaces_private.personal_lock_settings set failed_attempts = 0, locked_until = null
    where user_id = p_user_id;
  insert into spaces_private.personal_unlock_sessions(token_hash,user_id,auth_session_id,expires_at)
    values(p_token_hash,p_user_id,p_auth_session_id::text,now() + make_interval(secs => v_ttl));
  return v_ttl;
end;
$$;

-- Lock Now invalidates also any credential verification already in flight.
create or replace function public.srv_clear_unlock_sessions(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  update spaces_private.personal_lock_settings set lock_version = lock_version + 1 where user_id = p_user_id;
  update spaces_private.personal_unlock_sessions set revoked_at = now()
    where user_id = p_user_id and revoked_at is null;
end;
$$;

-- Old unbound endpoints cannot be called by application roles.
revoke all on function public.srv_create_unlock_session(uuid,text,integer),
  public.srv_verify_unlock_session(uuid,text), public.srv_save_lock_settings(uuid,boolean,text,text,integer),
  public.srv_record_lock_failure(uuid), public.srv_get_lock_secret(uuid)
  from public, anon, authenticated, service_role;
revoke all on function spaces_private.request_auth_session_id(), spaces_private.has_bound_unlock(uuid,uuid,text)
  from public, anon, authenticated, service_role;
revoke all on function public.check_space_access(uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.check_space_access(uuid,boolean) to authenticated;
revoke all on function public.srv_reserve_lock_attempt(uuid), public.srv_save_bound_lock_settings(uuid,bigint,boolean,text,text,integer),
  public.srv_create_bound_unlock_session(uuid,uuid,text,bigint) from public, anon, authenticated, service_role;
grant execute on function public.srv_reserve_lock_attempt(uuid), public.srv_save_bound_lock_settings(uuid,bigint,boolean,text,text,integer),
  public.srv_create_bound_unlock_session(uuid,uuid,text,bigint) to service_role;

-- Also gate metadata which can reveal private file locations or notifications.
drop policy space_drive_folders_read on public.space_drive_folders;
create policy space_drive_folders_read on public.space_drive_folders for select to authenticated
  using (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id));
drop policy notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (user_id = auth.uid() and (space_id is null or
    (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id))));
drop policy notif_jobs_read_own on public.notification_jobs;
create policy notif_jobs_read_own on public.notification_jobs for select to authenticated
  using (user_id = auth.uid() and (space_id is null or
    (space_id in (select spaces_private.visible_ids()) and spaces_private.is_personal_unlocked(space_id))));

create or replace function public.transfer_expense(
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
  if not public.check_space_access(p_source_space_id, false) then
    raise exception 'Source space locked or not permitted' using errcode = '42501';
  end if;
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

create or replace function public.transfer_note(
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
  if not public.check_space_access(p_source_space_id, false) then
    raise exception 'Source space locked or not permitted' using errcode = '42501';
  end if;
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

-- Service-role broker has no user JWT. Re-check explicit actor, verified login
-- session and hashed unlock proof at registration, including expiry/revocation.
create function public.srv_register_verified_file(
  p_actor_id uuid, p_auth_session_id uuid, p_unlock_hash text,
  p_space_id uuid, p_drive_file_id text, p_folder_id text, p_name text,
  p_mime_type text, p_size_bytes bigint, p_sha256 text, p_category text,
  p_expiry_date date, p_idempotency_key text, p_source_file_id uuid default null, p_move boolean default false
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_kind text; v_id uuid; v_file text; v_source record;
begin
  if not exists(select 1 from auth.sessions where id = p_auth_session_id and user_id = p_actor_id)
    then raise exception 'Invalid login session' using errcode = '42501'; end if;
  select owner_id,kind into v_owner,v_kind from public.spaces where id = p_space_id;
  if not found then raise exception 'Space unavailable' using errcode = '42501'; end if;
  if v_kind = 'personal' and (
    v_owner is distinct from p_actor_id or
    (exists(select 1 from spaces_private.personal_lock_settings where user_id = v_owner and enabled)
      and not spaces_private.has_bound_unlock(p_actor_id,p_auth_session_id,p_unlock_hash))
  ) then raise exception 'Personal Space locked' using errcode = '42501'; end if;
  if p_source_file_id is not null then
    select f.uploaded_by, s.id as space_id, s.owner_id, s.kind into v_source
      from public.files f join public.spaces s on s.id = f.space_id where f.id = p_source_file_id;
    if not found or not (
      v_source.owner_id = p_actor_id or
      (v_source.kind = 'shared' and exists(select 1 from public.space_members
        where space_id = v_source.space_id and user_id = p_actor_id and status = 'active'
          and (not p_move or role = 'admin' or (role = 'member' and v_source.uploaded_by = p_actor_id))))
    ) then raise exception 'Source unavailable or transfer not permitted' using errcode = '42501'; end if;
    if v_source.kind = 'personal' and exists(select 1 from spaces_private.personal_lock_settings where user_id = v_source.owner_id and enabled)
      and not spaces_private.has_bound_unlock(p_actor_id,p_auth_session_id,p_unlock_hash)
    then raise exception 'Source Personal Space locked' using errcode = '42501'; end if;
  end if;
  -- The existing function checks shared membership, constraints and idempotency.
  v_id := public.srv_register_file(p_actor_id,p_space_id,p_drive_file_id,p_folder_id,p_name,
    p_mime_type,p_size_bytes,p_sha256,p_category,p_expiry_date,p_idempotency_key);
  select drive_file_id into v_file from public.files
    where id = v_id and uploaded_by = p_actor_id and sha256 is not distinct from p_sha256
      and size_bytes = p_size_bytes and name = btrim(p_name) and mime_type = p_mime_type;
  if not found then raise exception 'Idempotency key already used for different file' using errcode = '22023'; end if;
  -- Return the actual registered Drive id, so callers can remove retry duplicates.
  return v_file;
end;
$$;
revoke all on function public.srv_register_file(uuid,uuid,text,text,text,text,bigint,text,text,date,text)
  from public, anon, authenticated, service_role;
revoke all on function public.srv_register_verified_file(uuid,uuid,text,uuid,text,text,text,text,bigint,text,text,date,text,uuid,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.srv_register_verified_file(uuid,uuid,text,uuid,text,text,text,text,bigint,text,text,date,text,uuid,boolean)
  to service_role;

create or replace function public.evaluate_budget_alerts(
  p_space_id uuid,
  p_month_key text
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_start date;
  v_end date;
  v_owner uuid;
  v_kind text;
  v_row record;
  v_pct integer;
  v_thresh integer;
  v_inserted integer := 0;
  v_rowcount integer;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_month_key !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid month key' using errcode = '22023';
  end if;
  if not public.check_space_access(p_space_id, true) then
    raise exception 'Space not accessible' using errcode = '42501';
  end if;

  select owner_id, kind into v_owner, v_kind from public.spaces where id = p_space_id;
  v_start := (p_month_key || '-01')::date;
  v_end := (v_start + interval '1 month')::date;

  for v_row in
    with effective_budgets as (
      select distinct on (category) category, limit_minor
      from public.category_budgets
      where space_id = p_space_id and month_key in ('default', p_month_key) and limit_minor > 0
      order by category, (case when month_key = p_month_key then 0 else 1 end)
    ),
    actual_spend as (
      select category, coalesce(sum(amount_minor), 0)::bigint as spent_minor
      from public.expenses
      where space_id = p_space_id
        and kind <> 'settlement'
        and spent_on >= v_start and spent_on < v_end
      group by category
    )
    select b.category, b.limit_minor, coalesce(a.spent_minor, 0)::bigint as spent_minor
    from effective_budgets b
    left join actual_spend a on a.category = b.category
  loop
    v_pct := floor((v_row.spent_minor::numeric * 100) / v_row.limit_minor::numeric)::int;
    foreach v_thresh in array array[80, 100] loop
      if v_pct >= v_thresh then
        insert into public.budget_alert_events(space_id, category, month_key, threshold_pct)
        values (p_space_id, v_row.category, p_month_key, v_thresh)
        on conflict (space_id, category, month_key, threshold_pct) do nothing;
        get diagnostics v_rowcount = row_count;
        if v_rowcount > 0 then
          insert into public.notifications(user_id, space_id, kind, title, body, link_path)
          values (
            v_owner,
            p_space_id,
            'system',
            case when v_thresh = 100 then 'Budget limit reached' else 'Budget approaching limit' end,
            case
              when v_kind = 'personal' then 'A private space budget reached ' || v_thresh || '%.'
              else v_row.category || ' reached ' || v_thresh || '% for ' || p_month_key || '.'
            end,
            '/spaces/' || p_space_id::text || '/budgets?month=' || p_month_key
          );
          v_inserted := v_inserted + 1;
        end if;
      end if;
    end loop;
  end loop;

  return v_inserted;
end;
$$;

create or replace function public.srv_record_drive_permission(
  p_space_id uuid,
  p_user_id uuid,
  p_drive_permission_id text,
  p_status text,
  p_last_error text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text;
begin
  if p_status not in ('pending', 'active', 'revoke_pending', 'revoked', 'failed') then
    raise exception 'Invalid permission status' using errcode = '22023';
  end if;

  -- Serialize with member removal before recording any newly granted permission.
  if p_status = 'active' then
    perform 1 from public.space_members where space_id = p_space_id and user_id = p_user_id and status = 'active' for update;
    if not found or p_drive_permission_id is null or btrim(p_drive_permission_id) = '' then
      raise exception 'No active membership or missing Drive permission' using errcode = '42501';
    end if;
  end if;
  select coalesce(email, '') into v_email from auth.users where id = p_user_id;

  insert into public.drive_folder_permissions(
    space_id, space_kind, user_id, email, drive_permission_id, status, last_error, updated_at
  ) values (
    p_space_id, 'shared', p_user_id, coalesce(nullif(v_email, ''), 'unknown@local'),
    p_drive_permission_id, p_status, left(coalesce(p_last_error, ''), 300), now()
  )
  on conflict (space_id, user_id) do update set
    drive_permission_id = coalesce(excluded.drive_permission_id, public.drive_folder_permissions.drive_permission_id),
    status = excluded.status,
    last_error = excluded.last_error,
    updated_at = now();
end;
$$;

create or replace function public.update_space(p_id uuid,p_name text,p_icon text,p_color text,p_currency text,p_budget_minor bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not spaces_private.is_personal_unlocked(p_id) then raise exception 'Personal Space locked' using errcode = '42501'; end if;
  -- The permission filter and update are one statement. No parameter ever
  -- changes owner_id, kind, membership, or the reserved Personal name/icon.
  update public.spaces s set
    name = case when s.kind = 'personal' then s.name else btrim(p_name) end,
    icon = case when s.kind = 'personal' then s.icon else btrim(p_icon) end,
    color = p_color, currency = p_currency, budget_minor = p_budget_minor,
    updated_at = now()
  where s.id = p_id and (s.owner_id = uid or (s.kind = 'shared' and exists (
    select 1 from public.space_members m where m.space_id = s.id
    and m.user_id = uid and m.status = 'active' and m.role = 'admin'
  )));
  if not found then raise exception 'Space not found or not permitted' using errcode = '42501'; end if;
end;
$$;

create or replace function public.save_space_drive_folders(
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
  if not spaces_private.is_personal_unlocked(p_space_id) then raise exception 'Personal Space locked' using errcode = '42501'; end if;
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

revoke all on function public.get_own_drive_token_enc() from public, anon, authenticated;

-- Non-secret deadline for the current validated Personal Space view.
create function public.get_personal_unlock_deadline(p_space_id uuid)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare v_token text; v_deadline timestamptz;
begin
  if not exists(select 1 from public.spaces where id = p_space_id and kind = 'personal' and owner_id = auth.uid())
    or not spaces_private.is_personal_unlocked(p_space_id)
  then raise exception 'Personal Space locked or unavailable' using errcode = '42501'; end if;
  if not exists(select 1 from spaces_private.personal_lock_settings where user_id = auth.uid() and enabled)
    then return null; end if;
  v_token := nullif(current_setting('request.headers',true),'')::jsonb ->> 'x-spaces-unlock';
  select expires_at into v_deadline from spaces_private.personal_unlock_sessions
    where user_id = auth.uid() and auth_session_id = spaces_private.request_auth_session_id()::text
      and token_hash = encode(sha256(convert_to(v_token,'UTF8')),'hex') and revoked_at is null and expires_at > now();
  if v_deadline is null then raise exception 'Personal Space locked' using errcode = '42501'; end if;
  return v_deadline;
end;
$$;
revoke all on function public.get_personal_unlock_deadline(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_personal_unlock_deadline(uuid) to authenticated;

commit;
