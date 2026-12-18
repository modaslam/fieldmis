-- T04 roles, assignments and can() (data model section 2, architecture section 6)

-- ---------------------------------------------------------------- tables

create table public.profile (
  id        uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone     text,
  locale    text,
  active    boolean not null default true
);
select public.add_sync_columns('public.profile');

create table public.role (
  key   text primary key,
  label text not null
);

create table public.role_permission (
  role_key   text not null references public.role (key) on delete cascade,
  permission text not null check (permission in (
    'daily.view', 'daily.enter', 'daily.correct',
    'stock.view', 'stock.adjust',
    'req.create', 'req.approve', 'invoice.manage',
    'watch.view',
    'admin.users', 'admin.places', 'admin.items')),
  primary key (role_key, permission)
);

create table public.assignment (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references public.profile (id),
  role_key text not null references public.role (key),
  place_id uuid not null references public.place (id),
  unique (user_id, role_key, place_id)
);
select public.add_sync_columns('public.assignment');
create index assignment_place_idx on public.assignment (place_id);
create index assignment_role_idx on public.assignment (role_key);

alter table public.profile         enable row level security;
alter table public.role            enable row level security;
alter table public.role_permission enable row level security;
alter table public.assignment      enable row level security;

revoke all on public.profile, public.role, public.role_permission, public.assignment from anon;

-- ------------------------------------------------------------- can()

-- True when the signed-in user has a live assignment whose role includes the
-- permission and whose place is
--   (a) an ancestor-or-self of p_place_id, or
--   (b) the from side of a current supplies link whose to side is an
--       ancestor-or-self of p_place_id.
-- Two extensions used by the row-level security below:
--   p_permission null = any permission (the user is assigned there at all);
--   p_place_id   null = anywhere (the user holds the permission at some place),
--                       for tables that belong to no place.
-- Soft-deleted assignments, and inactive or deleted profiles, reach nothing.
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

revoke all on function public.can(text, uuid) from public, anon;
grant execute on function public.can(text, uuid) to authenticated;

-- Places a user is assigned to (live assignments), seen past row-level security.
-- Used by the profile policies so an admin's view is not limited by what they can read.
create or replace function public.user_assignment_places(p_user_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.assignment where user_id = p_user_id and deleted_at is null;
$$;

revoke all on function public.user_assignment_places(uuid) from public, anon;
grant execute on function public.user_assignment_places(uuid) to authenticated;

-- place_setting reads ancestors the caller may not reach (a chef's country holds
-- the time zone), so it must look past row-level security. It returns only
-- settings (time zone, currency, locale, working days), never other place data.
alter function public.place_setting(uuid, text) security definer;

-- ------------------------------------------------------ my_permissions

-- (permission, place_id) for each of the caller's live assignments.
-- Security invoker: row-level security on assignment and role_permission applies.
create view public.my_permissions
with (security_invoker = true)
as
  select distinct rp.permission, a.place_id
    from public.assignment a
    join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
    join public.role_permission rp on rp.role_key = a.role_key
   where a.user_id = auth.uid()
     and a.deleted_at is null;

revoke all on public.my_permissions from anon;
grant select on public.my_permissions to authenticated;

-- ---------------------------------------------- row-level security: places

create policy place_type_read on public.place_type
  for select to authenticated using (public.can(null, null));
create policy place_type_insert on public.place_type
  for insert to authenticated with check (public.can('admin.places', null));
create policy place_type_update on public.place_type
  for update to authenticated
  using (public.can('admin.places', null)) with check (public.can('admin.places', null));
create policy place_type_delete on public.place_type
  for delete to authenticated using (public.can('admin.places', null));

create policy place_read on public.place
  for select to authenticated using (public.can(null, id));
-- a new place: admin at its parent (or anywhere, for a new top-level place)
create policy place_insert on public.place
  for insert to authenticated
  with check (case when parent_id is null then public.can('admin.places', null)
                   else public.can('admin.places', parent_id) end);
create policy place_update on public.place
  for update to authenticated
  using (public.can('admin.places', id)) with check (public.can('admin.places', id));
-- no delete policy: places are soft-deleted

-- Moving a place needs admin.places at the new parent too. The update policy
-- above cannot see that, since the closure still shows the old parent when it runs.
create or replace function public.place_check_move_rights()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and new.parent_id is distinct from old.parent_id
     and not public.can('admin.places', new.parent_id) then
    raise exception 'not allowed to move a place under %', new.parent_id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger place_check_move_rights
  before update of parent_id on public.place
  for each row execute function public.place_check_move_rights();

create policy place_closure_read on public.place_closure
  for select to authenticated using (public.can(null, descendant_id));

create policy place_link_read on public.place_link
  for select to authenticated
  using (public.can(null, from_place_id) or public.can(null, to_place_id));
create policy place_link_insert on public.place_link
  for insert to authenticated
  with check (public.can('admin.places', from_place_id) and public.can('admin.places', to_place_id));
create policy place_link_update on public.place_link
  for update to authenticated
  using (public.can('admin.places', from_place_id) and public.can('admin.places', to_place_id))
  with check (public.can('admin.places', from_place_id) and public.can('admin.places', to_place_id));

create policy place_target_read on public.place_target
  for select to authenticated using (public.can(null, place_id));
create policy place_target_insert on public.place_target
  for insert to authenticated with check (public.can('admin.places', place_id));
create policy place_target_update on public.place_target
  for update to authenticated
  using (public.can('admin.places', place_id)) with check (public.can('admin.places', place_id));

create policy calendar_exception_read on public.calendar_exception
  for select to authenticated using (public.can(null, place_id));
create policy calendar_exception_insert on public.calendar_exception
  for insert to authenticated with check (public.can('admin.places', place_id));
create policy calendar_exception_update on public.calendar_exception
  for update to authenticated
  using (public.can('admin.places', place_id)) with check (public.can('admin.places', place_id));

-- ---------------------------------------------- row-level security: people

create policy role_read on public.role
  for select to authenticated using (public.can(null, null));
create policy role_insert on public.role
  for insert to authenticated with check (public.can('admin.users', null));
create policy role_update on public.role
  for update to authenticated
  using (public.can('admin.users', null)) with check (public.can('admin.users', null));
create policy role_delete on public.role
  for delete to authenticated using (public.can('admin.users', null));

create policy role_permission_read on public.role_permission
  for select to authenticated using (public.can(null, null));
create policy role_permission_insert on public.role_permission
  for insert to authenticated with check (public.can('admin.users', null));
create policy role_permission_delete on public.role_permission
  for delete to authenticated using (public.can('admin.users', null));

-- own profile always; others when one of their assignments is at a place the caller reaches
create policy profile_read on public.profile
  for select to authenticated
  using (id = auth.uid()
         or exists (select 1 from public.user_assignment_places(id) p where public.can(null, p)));
create policy profile_insert on public.profile
  for insert to authenticated with check (public.can('admin.users', null));
-- an admin edits a user with no assignment yet, or one assigned within the admin's reach
create policy profile_update on public.profile
  for update to authenticated
  using (public.can('admin.users', null)
         and (not exists (select 1 from public.user_assignment_places(id))
              or exists (select 1 from public.user_assignment_places(id) p
                          where public.can('admin.users', p))))
  with check (public.can('admin.users', null));

create policy assignment_read on public.assignment
  for select to authenticated
  using (user_id = auth.uid() or public.can(null, place_id));
create policy assignment_insert on public.assignment
  for insert to authenticated with check (public.can('admin.users', place_id));
create policy assignment_update on public.assignment
  for update to authenticated
  using (public.can('admin.users', place_id)) with check (public.can('admin.users', place_id));

-- --------------------------------------------------------- test helper

-- Not exposed through the API (schema not in the exposed list, no grants).
-- Usage in pgTAP: select tests.test_login('<uuid>'); ... reset role;
create schema if not exists tests;
revoke all on schema tests from public, anon, authenticated;

create or replace function tests.test_login(p_user_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

revoke all on function tests.test_login(uuid) from public, anon, authenticated;
