-- Profile history follows the same rule as editing the profile.
-- Before, any admin.users holder anywhere read the audit rows of every
-- profile (phone numbers included), since those rows carry no place.

-- True when the caller may manage the user: admin.users at every place the
-- user is assigned to, or, for a user with no assignment, admin.users
-- everywhere.
create or replace function private.can_manage_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when exists (select 1 from private.user_assignment_places(p_user_id))
              then not exists (select 1 from private.user_assignment_places(p_user_id) p
                                where not public.can('admin.users', p))
              else public.can_everywhere('admin.users') end;
$$;

revoke all on function private.can_manage_user(uuid) from public, anon;
grant execute on function private.can_manage_user(uuid) to authenticated;

alter policy profile_update on public.profile
  using (private.can_manage_user(id))
  with check (private.can_manage_user(id));

-- Rows with a place: whoever reaches it. Profile rows: whoever manages that
-- user. Any other row with no place: programme-wide user admins.
alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then public.can(null, place_id)
              when table_name = 'profile' then private.can_manage_user(row_id)
              else public.can_everywhere('admin.users') end);
