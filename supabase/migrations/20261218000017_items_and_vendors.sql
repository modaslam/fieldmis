-- T17 items, units, vendors, prices (data model section 4)
--
-- uom is a key table like metric: not synced, written by the config loader.
-- The rest are synced and audited. Reading: any signed-in user for the
-- programme-wide lists (categories, items); for rows that belong to a place
-- (settings, prices, vendors) anyone with an assignment at the place, above it
-- or beneath it, since a chef reads the country's prices without being
-- assigned to the country. Writing: admin.items.

-- ------------------------------------------------------------- uom

create table public.uom (
  code  text primary key,
  label text not null
);

alter table public.uom enable row level security;
revoke all on public.uom from anon;

create policy uom_read on public.uom
  for select to authenticated using (public.can(null, null));
create policy uom_insert on public.uom
  for insert to authenticated with check (public.can_everywhere('admin.items'));
create policy uom_update on public.uom
  for update to authenticated
  using (public.can_everywhere('admin.items')) with check (public.can_everywhere('admin.items'));
create policy uom_delete on public.uom
  for delete to authenticated using (public.can_everywhere('admin.items'));

-- ------------------------------------------------------------- item_category

create table public.item_category (
  id    uuid primary key default gen_random_uuid(),
  key   text not null unique,
  label text not null,
  sort  int not null default 0
);

select public.add_sync_columns('public.item_category');
alter table public.item_category enable row level security;
revoke all on public.item_category from anon;

create policy item_category_read on public.item_category
  for select to authenticated using (public.can(null, null));
create policy item_category_insert on public.item_category
  for insert to authenticated with check (public.can_everywhere('admin.items'));
create policy item_category_update on public.item_category
  for update to authenticated
  using (public.can_everywhere('admin.items')) with check (public.can_everywhere('admin.items'));

-- ------------------------------------------------------------- item

create table public.item (
  id          uuid primary key,
  category_id uuid not null references public.item_category (id),
  name        text not null,
  uom_code    text not null references public.uom (code),
  active      boolean not null default true
);

select public.add_sync_columns('public.item');
alter table public.item enable row level security;
revoke all on public.item from anon;
create index item_category_idx on public.item (category_id);

create policy item_read on public.item
  for select to authenticated using (public.can(null, null));
create policy item_insert on public.item
  for insert to authenticated with check (public.can_everywhere('admin.items'));
create policy item_update on public.item
  for update to authenticated
  using (public.can_everywhere('admin.items')) with check (public.can_everywhere('admin.items'));

-- ------------------------------------------------------------- item_place_setting

create table public.item_place_setting (
  id                uuid primary key,
  item_id           uuid not null references public.item (id),
  place_id          uuid not null references public.place (id),
  reorder_level     numeric(14,3) check (reorder_level >= 0),
  high_usage_factor numeric check (high_usage_factor > 0)
);

select public.add_sync_columns('public.item_place_setting');
alter table public.item_place_setting enable row level security;
revoke all on public.item_place_setting from anon;
create unique index item_place_setting_live_key on public.item_place_setting (item_id, place_id)
  where deleted_at is null;
create index item_place_setting_place_idx on public.item_place_setting (place_id);

create policy item_place_setting_read on public.item_place_setting
  for select to authenticated
  using (public.can(null, place_id) or private.reaches_beneath(place_id));
create policy item_place_setting_insert on public.item_place_setting
  for insert to authenticated with check (public.can('admin.items', place_id));
create policy item_place_setting_update on public.item_place_setting
  for update to authenticated
  using (public.can('admin.items', place_id)) with check (public.can('admin.items', place_id));

-- ------------------------------------------------------------- item_price

create table public.item_price (
  id            uuid primary key,
  item_id       uuid not null references public.item (id),
  place_id      uuid not null references public.place (id),
  price         numeric(14,2) not null check (price >= 0),
  currency_code char(3) not null,
  valid_from    date not null,
  valid_to      date,
  check (valid_to is null or valid_to >= valid_from)
);

select public.add_sync_columns('public.item_price');
-- one price per item and place at a time
alter table public.item_price add constraint item_price_no_overlap exclude using gist (
  item_id with =,
  place_id with =,
  daterange(valid_from, valid_to, '[]') with &&
) where (deleted_at is null);
alter table public.item_price enable row level security;
revoke all on public.item_price from anon;
create index item_price_place_idx on public.item_price (place_id);

create policy item_price_read on public.item_price
  for select to authenticated
  using (public.can(null, place_id) or private.reaches_beneath(place_id));
create policy item_price_insert on public.item_price
  for insert to authenticated with check (public.can('admin.items', place_id));
create policy item_price_update on public.item_price
  for update to authenticated
  using (public.can('admin.items', place_id)) with check (public.can('admin.items', place_id));

-- ------------------------------------------------------------- vendor

create table public.vendor (
  id       uuid primary key,
  place_id uuid not null references public.place (id),
  name     text not null,
  email    text,
  phone    text,
  active   boolean not null default true
);

select public.add_sync_columns('public.vendor');
alter table public.vendor enable row level security;
revoke all on public.vendor from anon;
create index vendor_place_idx on public.vendor (place_id);

create policy vendor_read on public.vendor
  for select to authenticated
  using (public.can(null, place_id) or private.reaches_beneath(place_id));
create policy vendor_insert on public.vendor
  for insert to authenticated with check (public.can('admin.items', place_id));
create policy vendor_update on public.vendor
  for update to authenticated
  using (public.can('admin.items', place_id)) with check (public.can('admin.items', place_id));

-- ------------------------------------------------------------- vendor_category

-- The model gives this table no id; sync needs one.
create table public.vendor_category (
  id          uuid primary key,
  vendor_id   uuid not null references public.vendor (id),
  category_id uuid not null references public.item_category (id)
);

select public.add_sync_columns('public.vendor_category');
alter table public.vendor_category enable row level security;
revoke all on public.vendor_category from anon;
create unique index vendor_category_live_key on public.vendor_category (vendor_id, category_id)
  where deleted_at is null;
create index vendor_category_category_idx on public.vendor_category (category_id);

-- The vendor's place, read past row-level security (for audit and the
-- registry, which have only the row).
create or replace function private.vendor_place(p_vendor_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.vendor where id = p_vendor_id;
$$;

revoke all on function private.vendor_place(uuid) from public, anon;
grant execute on function private.vendor_place(uuid) to authenticated;

create or replace function private.vendor_category_place(p_row jsonb)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.vendor where id = (p_row ->> 'vendor_id')::uuid;
$$;

revoke all on function private.vendor_category_place(jsonb) from public, anon;
grant execute on function private.vendor_category_place(jsonb) to authenticated;

create policy vendor_category_read on public.vendor_category
  for select to authenticated
  using (exists (select 1 from public.vendor v where v.id = vendor_id));
create policy vendor_category_insert on public.vendor_category
  for insert to authenticated
  with check (public.can('admin.items', private.vendor_place(vendor_id)));
create policy vendor_category_update on public.vendor_category
  for update to authenticated
  using (public.can('admin.items', private.vendor_place(vendor_id)))
  with check (public.can('admin.items', private.vendor_place(vendor_id)));

-- ------------------------------------------------------------- settings and prices

-- The setting of an item at a place: the nearest place at or above it that has
-- a non-null value for the column. Null when none does. Security invoker: the
-- caller sees the settings row-level security lets them see.
create or replace function public.item_setting(p_item_id uuid, p_place_id uuid, p_column text)
returns numeric
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v numeric;
begin
  if p_column not in ('reorder_level', 'high_usage_factor') then
    raise exception 'item_setting: unknown column %', p_column;
  end if;
  execute format(
    'select s.%1$I
       from public.item_place_setting s
       join public.place_closure c on c.ancestor_id = s.place_id and c.descendant_id = $2
      where s.item_id = $1 and s.deleted_at is null and s.%1$I is not null
      order by c.depth
      limit 1', p_column)
    into v using p_item_id, p_place_id;
  return v;
end;
$$;

revoke all on function public.item_setting(uuid, uuid, text) from public, anon;
grant execute on function public.item_setting(uuid, uuid, text) to authenticated;

-- The price of an item at a place on a day: the nearest place at or above it
-- with a price valid that day. Null when there is none.
create or replace function public.item_price_on(p_item_id uuid, p_place_id uuid, p_day date)
returns numeric
language sql
stable
set search_path = public, pg_temp
as $$
  select p.price
    from public.item_price p
    join public.place_closure c on c.ancestor_id = p.place_id and c.descendant_id = p_place_id
   where p.item_id = p_item_id
     and p.deleted_at is null
     and p.valid_from <= p_day
     and (p.valid_to is null or p.valid_to >= p_day)
   order by c.depth
   limit 1;
$$;

revoke all on function public.item_price_on(uuid, uuid, date) from public, anon;
grant execute on function public.item_price_on(uuid, uuid, date) to authenticated;

-- ------------------------------------------------------------- audit

-- As in 20261218000004, plus vendor_category, which belongs to its vendor's place.
create or replace function public.audit_place_id(p_table text, p_row jsonb)
returns uuid
language sql
stable
set search_path = public, pg_temp
as $$
  select case p_table
    when 'place'           then (p_row ->> 'id')::uuid
    when 'place_link'      then (p_row ->> 'from_place_id')::uuid  -- the kitchen side
    when 'vendor_category' then private.vendor_category_place(p_row)
    when 'profile'         then null
    else (p_row ->> 'place_id')::uuid
  end;
$$;

select public.add_audit('public.item_category');
select public.add_audit('public.item');
select public.add_audit('public.item_place_setting');
select public.add_audit('public.item_price');
select public.add_audit('public.vendor');
select public.add_audit('public.vendor_category');

-- As in 20261218000015, plus the item tables. Settings, prices and vendors are
-- read by anyone reaching the place. Categories and items belong to no place:
-- the policy below lets those who manage items read their history.
create or replace function public.audit_read_permission(p_table text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_table in ('place', 'place_link', 'place_target', 'calendar_exception', 'assignment', 'profile') then null
    when p_table = 'menu_option' then null
    when p_table in ('item_place_setting', 'item_price', 'vendor', 'vendor_category') then null
    when p_table in ('daily_report', 'count_line') then 'daily.view'
    else 'unlisted' end;
$$;

alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then public.can(public.audit_read_permission(table_name), place_id)
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              when table_name in ('item_category', 'item') then public.can_everywhere('admin.items')
              else public.can_everywhere('admin.users') end);

-- ------------------------------------------------------------- sync

select public.sync_register('public.item_category', 'reference');
select public.sync_register('public.item', 'reference');
select public.sync_register('public.item_place_setting', 'reference', 'place_id');
select public.sync_register('public.item_price', 'reference', 'place_id');
select public.sync_register('public.vendor', 'reference', 'place_id');
select public.sync_register('public.vendor_category', 'reference', null, 'private.vendor_category_place');
