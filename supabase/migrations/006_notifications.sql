-- Spaces v2 Slice 5: Push Subscriptions, Notification Preferences,
-- Scheduled Jobs, Delivery Audit & In-App Notifications Centre.
-- Run ONCE in Supabase SQL Editor AFTER 001–005.
-- Entire migration is transactional. Does NOT overwrite earlier migrations.
begin;

-- ============================================================================
-- 1. User notification preferences
-- ============================================================================
create table public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default false,
  email_enabled boolean not null default false,
  in_app_enabled boolean not null default true,
  document_expiry_alerts boolean not null default true,
  upcoming_event_alerts boolean not null default true,
  summary_frequency text not null default 'none' check (summary_frequency in ('none', 'daily', 'weekly')),
  quiet_hours_start text not null default '22:00' check (quiet_hours_start ~ '^\d{2}:\d{2}$'),
  quiet_hours_end text not null default '07:00' check (quiet_hours_end ~ '^\d{2}:\d{2}$'),
  default_offset text not null default 'on_day' check (default_offset in ('on_day', '1d_before', '3d_before', '1w_before')),
  hide_sensitive_content boolean not null default true,
  timezone text not null default 'Asia/Kolkata',
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from public, anon, authenticated;
grant select on public.notification_preferences to authenticated;

create policy notif_prefs_read on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));

-- ============================================================================
-- 2. Device Web Push subscriptions (one row per browser/device endpoint)
-- ============================================================================
create table spaces_private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  device_label text not null default 'Browser device',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

revoke all on spaces_private.push_subscriptions from public, anon, authenticated;

-- ============================================================================
-- 3. Scheduled notification jobs & delivery audit (server-only claiming)
-- ============================================================================
create table public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid references public.spaces(id) on delete cascade,
  source_kind text not null check (source_kind in ('reminder', 'event', 'expiry', 'summary', 'test', 'system')),
  source_id uuid,
  channel text not null check (channel in ('push', 'email', 'in_app')),
  scheduled_for timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'sent', 'failed', 'cancelled', 'skipped')),
  attempts int not null default 0,
  last_error text not null default '',
  idempotency_key text not null unique,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index notification_jobs_due_idx on public.notification_jobs(status, scheduled_for) where status = 'pending';

alter table public.notification_jobs enable row level security;
revoke all on public.notification_jobs from public, anon, authenticated;
grant select on public.notification_jobs to authenticated;

create policy notif_jobs_read_own on public.notification_jobs
  for select to authenticated using (user_id = (select auth.uid()));

-- ============================================================================
-- 4. In-app Notifications Centre (read/unread separate from delivery status)
-- ============================================================================
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid references public.spaces(id) on delete cascade,
  kind text not null check (kind in ('reminder', 'event', 'expiry', 'expense', 'invite', 'system')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 300),
  link_path text not null default '/notifications',
  read_at timestamptz,
  dismissed_at timestamptz,
  snoozed_until timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_unread_idx on public.notifications(user_id, created_at desc) where dismissed_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;

create policy notifications_read_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

-- ============================================================================
-- 5. Narrow RPCs
-- ============================================================================
create function public.save_notification_preferences(
  p_push_enabled boolean,
  p_email_enabled boolean,
  p_in_app_enabled boolean,
  p_document_expiry_alerts boolean,
  p_upcoming_event_alerts boolean,
  p_summary_frequency text,
  p_quiet_hours_start text,
  p_quiet_hours_end text,
  p_default_offset text,
  p_hide_sensitive_content boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into public.notification_preferences(
    user_id, push_enabled, email_enabled, in_app_enabled,
    document_expiry_alerts, upcoming_event_alerts, summary_frequency,
    quiet_hours_start, quiet_hours_end, default_offset, hide_sensitive_content, updated_at
  )
  values (
    v_uid, p_push_enabled, p_email_enabled, p_in_app_enabled,
    p_document_expiry_alerts, p_upcoming_event_alerts, p_summary_frequency,
    p_quiet_hours_start, p_quiet_hours_end, p_default_offset, p_hide_sensitive_content, now()
  )
  on conflict (user_id) do update set
    push_enabled = excluded.push_enabled,
    email_enabled = excluded.email_enabled,
    in_app_enabled = excluded.in_app_enabled,
    document_expiry_alerts = excluded.document_expiry_alerts,
    upcoming_event_alerts = excluded.upcoming_event_alerts,
    summary_frequency = excluded.summary_frequency,
    quiet_hours_start = excluded.quiet_hours_start,
    quiet_hours_end = excluded.quiet_hours_end,
    default_offset = excluded.default_offset,
    hide_sensitive_content = excluded.hide_sensitive_content,
    updated_at = now();
end;
$$;

create function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth_secret text,
  p_device_label text default 'Browser device'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into spaces_private.push_subscriptions(user_id, endpoint, p256dh, auth_secret, device_label, active, updated_at)
  values (v_uid, p_endpoint, p_p256dh, p_auth_secret, left(coalesce(p_device_label,'Browser device'), 80), true, now())
  on conflict (endpoint) do update set
    user_id = v_uid,
    p256dh = excluded.p256dh,
    auth_secret = excluded.auth_secret,
    device_label = excluded.device_label,
    active = true,
    updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

create function public.mark_notification_read(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  update public.notifications set read_at = coalesce(read_at, now())
  where id = p_id and user_id = v_uid;
end;
$$;

create function public.mark_all_notifications_read()
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  update public.notifications set read_at = now()
  where user_id = v_uid and read_at is null and dismissed_at is null;
end;
$$;

create function public.dismiss_notification(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  update public.notifications set dismissed_at = now()
  where id = p_id and user_id = v_uid;
end;
$$;

revoke all on function public.save_notification_preferences(boolean, boolean, boolean, boolean, boolean, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon, authenticated;
revoke all on function public.mark_notification_read(uuid) from public, anon, authenticated;
revoke all on function public.mark_all_notifications_read() from public, anon, authenticated;
revoke all on function public.dismiss_notification(uuid) from public, anon, authenticated;

grant execute on function public.save_notification_preferences(boolean, boolean, boolean, boolean, boolean, text, text, text, text, boolean) to authenticated;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.dismiss_notification(uuid) to authenticated;

commit;
