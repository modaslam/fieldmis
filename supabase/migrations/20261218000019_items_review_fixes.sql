-- T17 review fixes
--  1. The place of a price, a vendor or an item setting is checked against
--     the data model: prices and vendors belong to a level above the places
--     that hold stock (country or region in the feeding programme); a setting
--     to a place that holds stock or a level above one. The levels are read
--     from place_type, not named here.
--  2. The history of settings, prices, vendors and their categories (and of
--     menu options, which work the same way) is readable by those who read
--     the rows themselves: assigned at the place or anywhere beneath it. Before,
--     a chef read the country's price but not its history.
--  3. authenticated no longer holds truncate on the key tables uom and metric:
--     truncate passes row-level security.

-- ------------------------------------------------------------- 1. place levels

-- How far above a stock-holding level a place type is: 0 when the type holds
-- stock, 1 for the level above, and so on; null when it is not at or above
-- any stock-holding level.
create or replace function private.levels_above_stock(p_type_key text)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive up (key, parent_key, depth) as (
    select key, parent_type_key, 0 from public.place_type where holds_stock
    union
    select pt.key, pt.parent_type_key, up.depth + 1
      from public.place_type pt join up on pt.key = up.parent_key
     where up.depth < 20
  )
  select min(depth) filter (where key = p_type_key) from up;
$$;

revoke all on function private.levels_above_stock(text) from public, anon, authenticated;

create or replace function private.item_place_level()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_depth int;
begin
  select private.levels_above_stock(p.type_key) into v_depth
    from public.place p where p.id = new.place_id;
  -- An unknown place: the foreign key answers.
  if not found then
    return new;
  end if;
  if tg_table_name = 'item_place_setting' then
    if v_depth is null then
      raise exception 'item_place_setting: the place neither holds stock nor is above a place that does'
        using errcode = 'check_violation';
    end if;
  elsif v_depth is null or v_depth < 1 then
    raise exception '%: the place must be a level above the places that hold stock', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function private.item_place_level() from public, anon, authenticated;

create trigger item_place_level
  before insert or update of place_id on public.item_place_setting
  for each row execute function private.item_place_level();
create trigger item_place_level
  before insert or update of place_id on public.item_price
  for each row execute function private.item_place_level();
create trigger item_place_level
  before insert or update of place_id on public.vendor
  for each row execute function private.item_place_level();

-- ------------------------------------------------------------- 2. history of place-wide lists

-- As in 20261218000017, plus: the history of a row that anyone reaching the
-- place may read is readable also from beneath the place, as the row is.
alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then
                public.can(public.audit_read_permission(table_name), place_id)
                or (table_name in ('menu_option', 'item_place_setting', 'item_price', 'vendor', 'vendor_category')
                    and private.reaches_beneath(place_id))
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              when table_name in ('item_category', 'item') then public.can_everywhere('admin.items')
              else public.can_everywhere('admin.users') end);

-- ------------------------------------------------------------- 3. truncate

revoke truncate on public.uom from authenticated;
revoke truncate on public.metric from authenticated;
