-- T06 app_setting (data model section 7)
-- Programme-wide settings, one row per key. Not a synced table: it is
-- configuration, loaded by supabase/seed/load-config.ts and edited by admins.

create table public.app_setting (
  key   text primary key,
  value jsonb not null
);

alter table public.app_setting enable row level security;
revoke all on public.app_setting from anon;

-- anyone with an assignment reads; admin.places writes (settings such as the
-- correction window shape how places are run)
create policy app_setting_read on public.app_setting
  for select to authenticated using (public.can(null, null));
create policy app_setting_insert on public.app_setting
  for insert to authenticated with check (public.can('admin.places', null));
create policy app_setting_update on public.app_setting
  for update to authenticated
  using (public.can('admin.places', null)) with check (public.can('admin.places', null));
create policy app_setting_delete on public.app_setting
  for delete to authenticated using (public.can('admin.places', null));
