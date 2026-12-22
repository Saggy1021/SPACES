-- Spaces v2 Migration 022: Fix reminder trigger (none/edit/delete/full UUID),
-- add server-only srv_register_file with explicit actor revalidation.
-- Incremental migration: does NOT modify 001–021.
-- Run ONCE in Supabase SQL Editor AFTER 001–021.
begin;

-- ============================================================================
-- 1. Fix reminder trigger on public.notes
--    - reminder_offset = 'none' creates NO job
--    - Editing title or due_time re-activates/updates pending job (no dead cancelled job)
--    - Deleting a note cancels all pending jobs
--    - Uses FULL note UUID and stored timezone
-- ============================================================================
create or replace function spaces_private.on_note_schedule_reminder_job()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched timestamptz;
  v_offset integer;
  v_tz text;
  v_key text;
begin
  if new.kind in ('reminder', 'event')
     and new.due_date is not null
     and new.completed_at is null
     and new.reminder_offset <> 'none' then
    v_offset := case new.reminder_offset
      when '1d_before' then 1
      when '3d_before' then 3
      when '1w_before' then 7
      else 0
    end;
    v_tz := coalesce(nullif(btrim(new.timezone), ''), 'Asia/Kolkata');
    v_sched := ((new.due_date - v_offset)::text || ' ' || coalesce(new.due_time::text, '09:00:00'))::timestamp at time zone v_tz;
    v_key := 'note-' || new.id::text || '-' || to_char(new.due_date, 'YYYYMMDD') || '-d' || v_offset;

    -- Cancel only obsolete pending jobs whose key differs from the current schedule
    update public.notification_jobs
    set status = 'cancelled'
    where space_id = new.space_id
      and status = 'pending'
      and idempotency_key like ('note-' || new.id::text || '-%')
      and idempotency_key <> v_key;

    -- Upsert current pending job (re-activates if previously cancelled, never duplicates sent jobs)
    insert into public.notification_jobs(
      user_id, space_id, source_kind, channel, scheduled_for, status, idempotency_key
    ) values (
      new.created_by, new.space_id, new.kind, 'push', v_sched, 'pending', v_key
    )
    on conflict (idempotency_key) do update
      set status = 'pending',
          scheduled_for = excluded.scheduled_for,
          user_id = excluded.user_id
      where public.notification_jobs.status <> 'sent';
  else
    -- reminder_offset = 'none', completed, or undated: cancel all pending jobs for this note
    update public.notification_jobs
    set status = 'cancelled'
    where space_id = new.space_id
      and status = 'pending'
      and idempotency_key like ('note-' || new.id::text || '-%');
  end if;

  return new;
end;
$$;

create function spaces_private.on_note_delete_cancel_jobs()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.notification_jobs
  set status = 'cancelled'
  where space_id = old.space_id
    and status = 'pending'
    and idempotency_key like ('note-' || old.id::text || '-%');
  return old;
end;
$$;

drop trigger if exists notes_cancel_reminder_on_delete on public.notes;
create trigger notes_cancel_reminder_on_delete
  after delete on public.notes
  for each row execute function spaces_private.on_note_delete_cancel_jobs();

-- ============================================================================
-- 2. Server-only file registration RPC accepting explicit trusted actor ID
--    Revalidates actor write permissions without relying on auth.uid().
-- ============================================================================
create function public.srv_register_file(
  p_actor_id uuid,
  p_space_id uuid,
  p_drive_file_id text,
  p_folder_id text,
  p_name text,
  p_mime_type text,
  p_size_bytes bigint,
  p_sha256 text,
  p_category text,
  p_expiry_date date,
  p_idempotency_key text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_existing uuid;
  v_id uuid;
begin
  if p_actor_id is null then
    raise exception 'Actor identity required' using errcode = '42501';
  end if;
  if not spaces_private.can_write(p_space_id, p_actor_id) then
    raise exception 'Actor does not have write permission in this space' using errcode = '42501';
  end if;

  select owner_id into v_owner from public.spaces where id = p_space_id;
  if not found then raise exception 'Space not found' using errcode = '42501'; end if;

  if p_idempotency_key is not null then
    select id into v_existing
    from public.files
    where space_id = p_space_id and idempotency_key = p_idempotency_key;
    if found then return v_existing; end if;
  end if;

  insert into public.files(
    space_id, drive_file_id, drive_owner_id, folder_id, name, mime_type,
    size_bytes, sha256, category, expiry_date, uploaded_by, idempotency_key
  ) values (
    p_space_id, p_drive_file_id, v_owner, p_folder_id, btrim(p_name), p_mime_type,
    p_size_bytes, p_sha256, coalesce(nullif(btrim(p_category), ''), 'Document'),
    p_expiry_date, p_actor_id, p_idempotency_key
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.srv_register_file(uuid, uuid, text, text, text, text, bigint, text, text, date, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.srv_register_file(uuid, uuid, text, text, text, text, bigint, text, text, date, text) to service_role;
  end if;
end $$;

commit;
