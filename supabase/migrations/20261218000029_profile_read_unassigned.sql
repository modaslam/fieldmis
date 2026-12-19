-- T33 users and assignments.
-- A new user's profile is written before their first assignment, and an admin
-- edits a user who has none yet (profile_update already allows that). The read
-- rule hid such a profile even from an admin, so sync_push's insert (which
-- returns the row) was refused. An admin who holds admin.users everywhere may
-- now read a profile that has no live assignment; otherwise as in
-- 20261218000009_access_fixes.sql.
alter policy profile_read on public.profile
  using (id = auth.uid()
         or exists (select 1 from private.user_assignment_places(id) p where public.can(null, p))
         or (not exists (select 1 from private.user_assignment_places(id))
             and public.can_everywhere('admin.users')));
