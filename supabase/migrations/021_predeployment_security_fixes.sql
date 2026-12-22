-- Spaces v2 Pre-Deployment Security & Reliability Fixes (Migration 021).
-- Incremental migration: does NOT modify 001–020.
-- Run ONCE in Supabase SQL Editor AFTER 001–020.
begin;

-- ============================================================================
-- 1. Lock down public.register_file to trusted server role ONLY
--    Prevents authenticated clients from registering arbitrary unverified Drive IDs.
-- ============================================================================
revoke all on function public.register_file(uuid, text, text, text, text, bigint, text, text, date, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.register_file(uuid, text, text, text, text, bigint, text, text, date, text) to service_role;
  end if;
end $$;

-- ============================================================================
-- 2. Narrow server-only RPC for Drive token lookup (avoids exposing spaces_private)
-- ============================================================================
create function public.srv_get_drive_token_enc(p_user_id uuid)
returns table(account_email text, root_folder_id text, refresh_token_enc text)
language sql stable security definer set search_path = ''
as $$
  select d.account_email, d.root_folder_id, d.refresh_token_enc
  from spaces_private.drive_connections d
  where d.user_id = p_user_id;
$$;

revoke all on function public.srv_get_drive_token_enc(uuid) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.srv_get_drive_token_enc(uuid) to service_role;
  end if;
end $$;

-- ============================================================================
-- 3. Automatic reminder notification_jobs scheduling trigger on public.notes
-- ============================================================================
create function spaces_private.on_note_schedule_reminder_job()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched timestamptz;
  v_offset integer;
begin
  -- Cancel any previously pending push jobs for this note
  update public.notification_jobs
  set status = 'cancelled'
  where space_id = new.space_id
    and status = 'pending'
    and idempotency_key like ('note-' || left(new.id::text, 8) || '-%');

  -- Only schedule for active dated reminders or events
  if new.kind in ('reminder', 'event') and new.due_date is not null and new.completed_at is null then
    v_offset := case new.reminder_offset
      when '1d_before' then 1
      when '3d_before' then 3
      when '1w_before' then 7
      else 0
    end;
    v_sched := ((new.due_date - v_offset)::text || ' ' || coalesce(new.due_time::text, '09:00:00') || '+05:30')::timestamptz;
    insert into public.notification_jobs(
      user_id, space_id, source_kind, channel, scheduled_for, status, idempotency_key
    ) values (
      new.created_by,
      new.space_id,
      new.kind,
      'push',
      v_sched,
      'pending',
      'note-' || left(new.id::text, 8) || '-' || to_char(new.due_date, 'YYYYMMDD') || '-d' || v_offset
    )
    on conflict (idempotency_key) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists notes_auto_schedule_reminder on public.notes;
create trigger notes_auto_schedule_reminder
  after insert or update of title, kind, due_date, due_time, reminder_offset, completed_at on public.notes
  for each row execute function spaces_private.on_note_schedule_reminder_job();

commit;
