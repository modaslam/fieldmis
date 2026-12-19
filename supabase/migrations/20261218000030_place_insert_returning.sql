-- T34 places admin.
-- sync_push inserts a row with "returning version", which checks the read
-- policy on the new row. A new place has no place_closure rows until the
-- after-insert trigger has run, so can(null, id) was false and the insert was
-- refused as not_permitted, even for an admin at its parent. An admin who
-- holds admin.places at the parent may read the new place; every place
-- beneath an admin's own place was already readable once the closure exists,
-- so nothing more becomes visible afterwards.
alter policy place_read on public.place
  using (public.can(null, id)
         or (parent_id is not null and public.can('admin.places', parent_id)));
