-- T04 review fixes (roles, assignments, can() and row-level security)
--  1. Programme-wide tables (role, role_permission, place_type, app_setting,
--     new top-level places) need the permission at every top-level place, not
--     at any place.
--  2. An assignment may only grant a role whose permissions the granter holds
--     at that place.
--  3. A place cannot be moved to the top level by a region admin, and a place
--     with children cannot change type.
--  4. A profile is editable by an admin who reaches every one of the user's
--     assignments (or, for a user with none, a programme-wide admin).
--  5. user_assignment_places moves out of the API.
--  6. An assignment at a deleted place reaches nothing.
--  7. place.timezone must be a time zone Postgres knows.
--  8. A removed assignment can be given again.

-- ------------------------------------------------------ can_everywhere

-- True when the caller holds the permission at every live top-level place,
-- so at every place. For tables that hold programme-wide data.
create or replace function public.can_everywhere(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can(p_permission, null)
     and not exists (select 1 from public.place r
                      where r.parent_id is null and r.deleted_at is null
                        and not public.can(p_permission, r.id));
$$;

revoke all on function public.can_everywhere(text) from public, anon;
grant execute on function public.can_everywhere(text) to authenticated;

alter policy place_type_insert on public.place_type with check (public.can_everywhere('admin.places'));
alter policy place_type_update on public.place_type
  using (public.can_everywhere('admin.places')) with check (public.can_everywhere('admin.places'));
alter policy place_type_delete on public.place_type using (public.can_everywhere('admin.places'));

alter policy place_insert on public.place
  with check (case when parent_id is null then public.can_everywhere('admin.places')
                   else public.can('admin.places', parent_id) end);

alter policy role_insert on public.role with check (public.can_everywhere('admin.users'));
alter policy role_update on public.role
  using (public.can_everywhere('admin.users')) with check (public.can_everywhere('admin.users'));
alter policy role_delete on public.role using (public.can_everywhere('admin.users'));
alter policy role_permission_insert on public.role_permission with check (public.can_everywhere('admin.users'));
alter policy role_permission_delete on public.role_permission using (public.can_everywhere('admin.users'));

alter policy app_setting_insert on public.app_setting with check (public.can_everywhere('admin.places'));
alter policy app_setting_update on public.app_setting
  using (public.can_everywhere('admin.places')) with check (public.can_everywhere('admin.places'));
alter policy app_setting_delete on public.app_setting using (public.can_everywhere('admin.places'));

-- ----------------------------------------------------------- can_grant

-- True when the caller holds every permission of the role at the place.
create or replace function public.can_grant(p_role_key text, p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select not exists (select 1 from public.role_permission rp
                      where rp.role_key = p_role_key
                        and not public.can(rp.permission, p_place_id));
$$;

revoke all on function public.can_grant(text, uuid) from public, anon;
grant execute on function public.can_grant(text, uuid) to authenticated;

alter policy assignment_insert on public.assignment
  with check (public.can('admin.users', place_id) and public.can_grant(role_key, place_id));
alter policy assignment_update on public.assignment
  using (public.can('admin.users', place_id))
  with check (public.can('admin.users', place_id) and public.can_grant(role_key, place_id));

-- ---------------------------------------------------------- moving places

-- Moving to the top level needs admin.places everywhere; moving under a
-- parent needs it at the new parent.
create or replace function public.place_check_move_rights()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and new.parent_id is distinct from old.parent_id then
    if new.parent_id is null then
      if not public.can_everywhere('admin.places') then
        raise exception 'not allowed to make a place top-level'
          using errcode = 'insufficient_privilege';
      end if;
    elsif not public.can('admin.places', new.parent_id) then
      raise exception 'not allowed to move a place under %', new.parent_id
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;

-- A place with children keeps its type: its children's types were checked
-- against it.
create or replace function public.place_check_type_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.type_key <> old.type_key
     and exists (select 1 from public.place c where c.parent_id = new.id) then
    raise exception 'place % has children, so its type cannot change', new.id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger place_check_type_change
  before update of type_key on public.place
  for each row execute function public.place_check_type_change();

-- ----------------------------------------------------------- time zones

create or replace function public.place_check_timezone()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.timezone is not null then
    begin
      perform now() at time zone new.timezone;
    exception when invalid_parameter_value then
      raise exception 'unknown time zone %', new.timezone using errcode = 'invalid_parameter_value';
    end;
  end if;
  return new;
end;
$$;

create trigger place_check_timezone
  before insert or update of timezone on public.place
  for each row execute function public.place_check_timezone();

-- -------------------------------------------- profiles and the helper

create or replace function private.user_assignment_places(p_user_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.assignment where user_id = p_user_id and deleted_at is null;
$$;

revoke all on function private.user_assignment_places(uuid) from public, anon;
grant execute on function private.user_assignment_places(uuid) to authenticated;

alter policy profile_read on public.profile
  using (id = auth.uid()
         or exists (select 1 from private.user_assignment_places(id) p where public.can(null, p)));

alter policy profile_update on public.profile
  using (case when exists (select 1 from private.user_assignment_places(id))
              then not exists (select 1 from private.user_assignment_places(id) p
                                where not public.can('admin.users', p))
              else public.can_everywhere('admin.users') end)
  with check (case when exists (select 1 from private.user_assignment_places(id))
                   then not exists (select 1 from private.user_assignment_places(id) p
                                     where not public.can('admin.users', p))
                   else public.can_everywhere('admin.users') end);

drop function public.user_assignment_places(uuid);

-- ------------------------------------------------- can() and deleted places

-- As in 20261218000003, plus: the assignment's place must not be deleted.
create or replace function public.can(p_permission text, p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.assignment a
      join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
      join public.place ap on ap.id = a.place_id and ap.deleted_at is null
     where a.user_id = auth.uid()
       and a.deleted_at is null
       and (p_permission is null or exists (
             select 1 from public.role_permission rp
              where rp.role_key = a.role_key and rp.permission = p_permission))
       and (p_place_id is null
            or exists (
                 select 1 from public.place_closure c
                  where c.ancestor_id = a.place_id and c.descendant_id = p_place_id)
            or exists (
                 select 1
                   from public.place_link l
                   join public.place_closure c
                     on c.ancestor_id = l.to_place_id and c.descendant_id = p_place_id
                  where l.kind = 'supplies'
                    and l.from_place_id = a.place_id
                    and l.deleted_at is null
                    and l.valid_from <= public.place_today(l.to_place_id)
                    and (l.valid_to is null or l.valid_to >= public.place_today(l.to_place_id))))
  );
$$;

create or replace view public.my_permissions
with (security_invoker = true)
as
  select distinct rp.permission, a.place_id
    from public.assignment a
    join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
    join public.place ap on ap.id = a.place_id and ap.deleted_at is null
    join public.role_permission rp on rp.role_key = a.role_key
   where a.user_id = auth.uid()
     and a.deleted_at is null;

-- -------------------------------------------- re-assigning after removal

alter table public.assignment drop constraint assignment_user_id_role_key_place_id_key;
create unique index assignment_live_key on public.assignment (user_id, role_key, place_id)
  where deleted_at is null;
create index assignment_user_idx on public.assignment (user_id);
