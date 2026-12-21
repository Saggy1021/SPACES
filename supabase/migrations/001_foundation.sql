-- Spaces v2 Slice 1. Run once in a fresh Supabase project's SQL Editor
-- as the project database owner. Entire migration is transactional.
begin;

create schema spaces_private;
revoke all on schema spaces_private from public, anon, authenticated;
grant usage on schema spaces_private to authenticated;

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  kind text not null check (kind in ('personal', 'shared')),
  name text not null check (char_length(btrim(name)) between 1 and 40 and name = btrim(name)),
  icon text not null check (char_length(icon) between 1 and 32),
  color text not null check (color in ('#2f6f6a','#b5532f','#5b4fb3','#c08a1a','#2b6cb0','#a63d6e','#4b7a2c','#5a6472')),
  currency text not null default 'INR' check (currency in ('INR','USD','EUR','GBP','AED','SGD','AUD','CAD')),
  budget_minor bigint not null default 0 check (budget_minor between 0 and 999999999999),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, kind),
  check (kind <> 'personal' or (name = 'Personal Space' and icon = '🔒'))
);
create unique index spaces_one_personal_per_owner on public.spaces(owner_id) where kind = 'personal';
create index spaces_owner_idx on public.spaces(owner_id);

-- Owners are implicit, in spaces.owner_id. This relation contains only
-- invited, non-owner roles. Shared-only FK prevents attaching a membership
-- to a Personal Space, even through privileged future invitation code.
create table public.space_members (
  space_id uuid not null,
  space_kind text not null default 'shared' check (space_kind = 'shared'),
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('admin', 'member', 'viewer')),
  status text not null default 'active' check (status in ('active','removed')),
  joined_at timestamptz not null default now(),
  primary key(space_id,user_id),
  foreign key (space_id,space_kind) references public.spaces(id,kind) on delete cascade
);
create index space_members_user_idx on public.space_members(user_id, status, space_id);

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
-- Clients have read access only. RPCs below are the entire mutation surface.
revoke all on public.spaces, public.space_members from public, anon, authenticated;
grant select on public.spaces, public.space_members to authenticated;

create function spaces_private.visible_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select s.id from public.spaces s
  where s.owner_id = (select auth.uid())
  or (s.kind = 'shared' and exists (
    select 1 from public.space_members m
    where m.space_id = s.id and m.user_id = (select auth.uid()) and m.status = 'active'
  ));
$$;
revoke all on function spaces_private.visible_ids() from public, anon, authenticated;
grant execute on function spaces_private.visible_ids() to authenticated;

create policy spaces_read on public.spaces for select to authenticated
using (id in (select spaces_private.visible_ids()));
create policy members_read on public.space_members for select to authenticated
using (space_id in (select spaces_private.visible_ids()));

-- Race safe: a unique index and ON CONFLICT prevent duplicate personal spaces.
-- User identity comes solely from the verified Supabase JWT.
create function public.ensure_personal_space()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); result uuid;
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into public.spaces(owner_id,kind,name,icon,color)
  values(uid,'personal','Personal Space','🔒','#2f6f6a')
  on conflict (owner_id) where kind = 'personal' do nothing;
  select s.id into result from public.spaces s where s.owner_id = uid and s.kind = 'personal';
  return result;
end;
$$;

create function public.create_space(p_name text,p_icon text,p_color text,p_currency text,p_budget_minor bigint)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); result uuid;
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into public.spaces(owner_id,kind,name,icon,color,currency,budget_minor)
  values(uid,'shared',btrim(p_name),btrim(p_icon),p_color,p_currency,p_budget_minor)
  returning id into result;
  return result;
end;
$$;

create function public.update_space(p_id uuid,p_name text,p_icon text,p_color text,p_currency text,p_budget_minor bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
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

revoke all on function public.ensure_personal_space() from public, anon, authenticated;
revoke all on function public.create_space(text,text,text,text,bigint) from public, anon, authenticated;
revoke all on function public.update_space(uuid,text,text,text,text,bigint) from public, anon, authenticated;
grant execute on function public.ensure_personal_space() to authenticated;
grant execute on function public.create_space(text,text,text,text,bigint) to authenticated;
grant execute on function public.update_space(uuid,text,text,text,text,bigint) to authenticated;

commit;

-- No direct INSERT/UPDATE/DELETE, invitations or membership-grant RPC yet.
-- Future migrations must add validated invitation acceptance, immutable
-- financial records/constraints, and authenticated Drive operations.
