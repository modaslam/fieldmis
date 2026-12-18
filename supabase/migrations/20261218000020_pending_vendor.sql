-- T19 pending vendors
--
-- The day's screen lets a chef type a vendor that is not in the list. The new
-- vendor is stored as `active = false`, which here means "awaiting admin
-- review" (data model section 4). A chef may insert such a vendor and nothing
-- else: no email or phone, never active, and no update afterwards, so only
-- someone with `admin.items` can approve it (set active) or edit it.
--
-- A vendor sits at a level above the places that hold stock (20261218000019),
-- so the chef holds no permission at its place: the check is that the caller
-- holds `daily.enter` at some place beneath it, the same reach as reading it.
--
-- `active = false` does not tell a pending vendor from a retired one. The
-- review task (T36) can tell them apart by created_by, or reject by soft delete.

-- True when the caller holds the permission at a place at or beneath the one
-- given (the mirror of can(), which looks upwards).
create or replace function private.can_beneath(p_permission text, p_place_id uuid)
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
      join public.place_closure c on c.descendant_id = a.place_id and c.ancestor_id = p_place_id
      join public.role_permission rp on rp.role_key = a.role_key and rp.permission = p_permission
     where a.user_id = auth.uid()
       and a.deleted_at is null);
$$;

revoke all on function private.can_beneath(text, uuid) from public, anon;
grant execute on function private.can_beneath(text, uuid) to authenticated;

create policy vendor_insert_pending on public.vendor
  for insert to authenticated
  with check (active = false
              and email is null
              and phone is null
              and private.can_beneath('daily.enter', place_id));
