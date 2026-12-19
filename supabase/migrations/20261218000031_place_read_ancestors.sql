-- T36: a user reads the places above the ones they work at, not only those at
-- and beneath. The country sets time zone, currency and language for everything
-- beneath it (TR-7); a head chef at a kitchen must be able to read the country
-- row to know theirs, on the device with no connection. Item prices, vendors and
-- menus set at the country are already readable this way (private.reaches_beneath).
-- Reading a place does not allow changing it: the write policies are untouched.
-- Keeps the clause from migration 30 (an admin reads a place just created beneath
-- their own, before its closure rows exist).
alter policy place_read on public.place
  using (public.can(null, id)
         or private.reaches_beneath(id)
         or (parent_id is not null and public.can('admin.places', parent_id)));
