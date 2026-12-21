-- Spaces v2 Slice 6: Role Management, Leave Room & Authorised People Graph RPC.
-- Reuses space_invitations, drive_folder_permissions, and space_members from 001 & 004.
-- Run ONCE in Supabase SQL Editor AFTER 001–006.
begin;

-- Change a member's role safely (owner controls admin/member/viewer;
-- admin can only toggle member <-> viewer and cannot touch owner or admins).
create function public.change_member_role(
  p_space_id uuid,
  p_user_id uuid,
  p_new_role text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_current_role text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_new_role not in ('admin', 'member', 'viewer') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;

  select owner_id into v_owner from public.spaces where id = p_space_id and kind = 'shared';
  if not found then raise exception 'Shared space not found' using errcode = '42501'; end if;
  if p_user_id = v_owner then raise exception 'Cannot change the owner role' using errcode = '42501'; end if;
  if p_user_id = v_uid then raise exception 'Cannot change your own role' using errcode = '42501'; end if;

  if not spaces_private.is_manager(p_space_id, v_uid) then
    raise exception 'Only owner or admin can change roles' using errcode = '42501';
  end if;

  select role into v_current_role
  from public.space_members
  where space_id = p_space_id and user_id = p_user_id and status = 'active';
  if not found then raise exception 'Active member not found' using errcode = '42501'; end if;

  -- Admins cannot appoint admins or demote admins
  if v_uid <> v_owner and (p_new_role = 'admin' or v_current_role = 'admin') then
    raise exception 'Only the space owner can manage admin roles' using errcode = '42501';
  end if;

  update public.space_members
  set role = p_new_role
  where space_id = p_space_id and user_id = p_user_id;
end;
$$;

-- Allow any active non-owner member to leave a shared space.
-- Preserves historical financial records; marks Drive permission revoke_pending.
create function public.leave_space(p_space_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_perm_id text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select owner_id into v_owner from public.spaces where id = p_space_id and kind = 'shared';
  if not found then raise exception 'Shared space not found' using errcode = '42501'; end if;
  if v_owner = v_uid then raise exception 'The space owner cannot leave their own space' using errcode = '42501'; end if;

  update public.space_members
  set status = 'removed'
  where space_id = p_space_id and user_id = v_uid and status = 'active';
  if not found then raise exception 'You are not an active member of this space' using errcode = '42501'; end if;

  update public.drive_folder_permissions
  set status = case when drive_permission_id is not null then 'revoke_pending' else 'revoked' end,
      updated_at = now()
  where space_id = p_space_id and user_id = v_uid
  returning drive_permission_id into v_perm_id;

  return v_perm_id;
end;
$$;

-- Authorised People & Connections graph: ONLY users sharing an active shared space
-- with the caller. NEVER exposes Personal Space or a global user directory.
create function public.list_connected_people()
returns table(
  user_id uuid,
  display_name text,
  space_id uuid,
  space_name text,
  member_role text
)
language sql stable security definer set search_path = ''
as $$
  with my_shared as (
    select s.id as space_id, s.name as space_name, s.owner_id
    from public.spaces s
    where s.kind = 'shared'
      and s.id in (select spaces_private.visible_ids())
  ),
  peers as (
    -- Owners of shared spaces I joined
    select ms.owner_id as uid, ms.space_id, ms.space_name, 'owner'::text as role
    from my_shared ms
    where ms.owner_id <> (select auth.uid())
    union all
    -- Active members of shared spaces I belong to
    select m.user_id as uid, ms.space_id, ms.space_name, m.role
    from my_shared ms
    join public.space_members m on m.space_id = ms.space_id
    where m.status = 'active'
      and m.user_id <> (select auth.uid())
  )
  select
    p.uid,
    coalesce(
      nullif(u.raw_user_meta_data->>'full_name', ''),
      nullif(u.raw_user_meta_data->>'name', ''),
      split_part(coalesce(u.email, ''), '@', 1),
      'Member'
    ),
    p.space_id,
    p.space_name,
    p.role
  from peers p
  left join auth.users u on u.id = p.uid;
$$;

revoke all on function public.change_member_role(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.leave_space(uuid) from public, anon, authenticated;
revoke all on function public.list_connected_people() from public, anon, authenticated;

grant execute on function public.change_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.leave_space(uuid) to authenticated;
grant execute on function public.list_connected_people() to authenticated;

commit;
