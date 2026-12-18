-- T18 stock ledger and sums (data model section 4: stock_movement and Derived)
--
-- One row per change in stock; no balance is stored anywhere. Balances,
-- daily openings and closings and usage are sums over the live rows.
-- Writing goes through sync_push with one write rule, also run by a trigger
-- for any other signed-in path:
--   consumption, receipt   the daily report's edit rules (daily.enter within
--                          the correction window, daily.correct any day, no
--                          future day, a reason once the day's report is
--                          submitted)
--   opening, adjustment,   stock.adjust at the place, no future day
--   wastage, transfer_in,
--   transfer_out
-- Refusal codes, besides those of the daily report:
--   not_stock_place        the place is not of a type that holds stock
--   report_mismatch        report_id names a report of another place or day

-- ------------------------------------------------------------- stock_movement

create table public.stock_movement (
  id            uuid primary key,
  place_id      uuid not null references public.place (id),
  item_id       uuid not null references public.item (id),
  movement_date date not null,
  kind          text not null check (kind in ('opening', 'receipt', 'consumption', 'adjustment',
                                              'wastage', 'transfer_in', 'transfer_out')),
  qty           numeric(14,3) not null,
  report_id     uuid references public.daily_report (id),
  vendor_id     uuid references public.vendor (id),
  -- The invoice table comes with the requisitions phase; its task adds the
  -- foreign key.
  invoice_id    uuid,
  unit_cost     numeric(14,2) check (unit_cost >= 0),
  note          text,
  constraint stock_movement_sign check (case
    when kind in ('opening', 'receipt', 'transfer_in') then qty >= 0
    when kind in ('consumption', 'wastage', 'transfer_out') then qty <= 0
    else true end),
  constraint stock_movement_receipt_only check (
    kind = 'receipt' or (vendor_id is null and invoice_id is null and unit_cost is null)),
  constraint stock_movement_report_kind check (
    report_id is null or kind in ('consumption', 'receipt'))
);

select public.add_sync_columns('public.stock_movement');
alter table public.stock_movement enable row level security;
revoke all on public.stock_movement from anon;
create index stock_movement_place_item_idx on public.stock_movement (place_id, item_id, movement_date);
create index stock_movement_item_idx on public.stock_movement (item_id);
create index stock_movement_report_idx on public.stock_movement (report_id);
create index stock_movement_date_idx on public.stock_movement (movement_date);

-- True when the caller may write some kind of movement at the place (the
-- write rule checks which kinds and which days).
create or replace function private.can_write_stock(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can('stock.adjust', p_place_id)
      or public.can('daily.enter', p_place_id)
      or public.can('daily.correct', p_place_id);
$$;

revoke all on function private.can_write_stock(uuid) from public, anon;
grant execute on function private.can_write_stock(uuid) to authenticated;

create policy stock_movement_read on public.stock_movement
  for select to authenticated using (public.can('stock.view', place_id));
create policy stock_movement_insert on public.stock_movement
  for insert to authenticated with check (private.can_write_stock(place_id));
create policy stock_movement_update on public.stock_movement
  for update to authenticated
  using (private.can_write_stock(place_id)) with check (private.can_write_stock(place_id));

-- ------------------------------------------------------------- the edit rules

-- Whether the caller may write a movement of this kind at this place and day:
-- null when yes, else the refusal code. Missing values: the table's
-- constraints answer.
create or replace function private.stock_day_refusal(p_kind text, p_place_id uuid, p_date date,
                                                     p_report_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  r public.daily_report;
  v text;
begin
  if p_place_id is null or p_date is null or p_kind is null then
    return null;
  end if;
  if not exists (select 1 from public.place p join public.place_type pt on pt.key = p.type_key
                  where p.id = p_place_id and pt.holds_stock) then
    return 'not_stock_place';
  end if;

  if p_kind in ('consumption', 'receipt') then
    v := private.daily_day_refusal(p_place_id, p_date);
    if v is not null then return v; end if;

    if p_report_id is not null then
      r := private.daily_report_of(p_report_id);
      if r.id is not null and (r.place_id <> p_place_id or r.report_date <> p_date) then
        return 'report_mismatch';
      end if;
    else
      select * into r from public.daily_report
       where place_id = p_place_id and report_date = p_date and deleted_at is null;
    end if;
    if r.id is not null and r.deleted_at is null
       and private.submitted_earlier(r.status, r.submitted_at) and not private.reason_given() then
      return 'reason_required';
    end if;
    return null;
  end if;

  if p_date > public.place_today(p_place_id) then
    return 'future_date';
  end if;
  if not public.can('stock.adjust', p_place_id) then
    return 'not_permitted';
  end if;
  return null;
end;
$$;

revoke all on function private.stock_day_refusal(text, uuid, date, uuid) from public, anon, authenticated;

-- Write rule for stock_movement (sync registry signature). The movement as it
-- was and as it will be must both be writable by the caller.
create or replace function public.stock_movement_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if p_old is not null then
    v := private.stock_day_refusal(p_old ->> 'kind', (p_old ->> 'place_id')::uuid,
                                   (p_old ->> 'movement_date')::date, (p_old ->> 'report_id')::uuid);
    if v is not null then return v; end if;
  end if;
  return private.stock_day_refusal(p_new ->> 'kind', (p_new ->> 'place_id')::uuid,
                                   (p_new ->> 'movement_date')::date, (p_new ->> 'report_id')::uuid);
end;
$$;

revoke all on function public.stock_movement_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.stock_movement_write_rule(text, jsonb, jsonb) to sync_writer;

-- The same rule as a trigger, for a signed-in writer on any path. Writers
-- with no user (migrations, loaders) are not checked.
create or replace function private.stock_enforce()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is null then
    return new;
  end if;
  v := public.stock_movement_write_rule('upsert',
         case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  if v is not null then
    raise exception 'stock_movement refused: %', v using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke all on function private.stock_enforce() from public, anon, authenticated;

create trigger stock_enforce
  before insert or update on public.stock_movement
  for each row execute function private.stock_enforce();

-- ------------------------------------------------------------- the item's unit

-- The unit of an item with any live movement cannot change: every quantity
-- already recorded is in that unit.
create or replace function private.item_uom_locked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.stock_movement
              where item_id = new.id and deleted_at is null) then
    raise exception 'item %: the unit cannot change once the item has stock movements', new.id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function private.item_uom_locked() from public, anon, authenticated;

create trigger item_uom_locked
  before update of uom_code on public.item
  for each row when (old.uom_code is distinct from new.uom_code)
  execute function private.item_uom_locked();

-- ------------------------------------------------------------- sums

-- The balance of each item at each place: the sum of the live movements.
create view public.stock_balance
with (security_invoker = true) as
select place_id, item_id, sum(qty)::numeric(14,3) as qty
  from public.stock_movement
 where deleted_at is null
 group by place_id, item_id;

revoke all on public.stock_balance from anon;
grant select on public.stock_balance to authenticated;

-- Per item and day at one place, every day from p_from to p_to, for the items
-- with a live movement there on or before p_to:
--   opening   sum of everything before the day
--   received  receipts that day
--   consumed  consumption that day, as a positive amount
--   other     every other kind that day, signed
--   closing   opening + received - consumed + other
-- So a day's opening is the day before's closing.
create or replace function public.stock_daily(p_place uuid, p_from date, p_to date)
returns table (item_id uuid, day date, opening numeric, received numeric, consumed numeric,
               other numeric, closing numeric)
language sql
stable
set search_path = public, pg_temp
as $$
  with m as (
    select sm.item_id, sm.movement_date, sm.kind, sm.qty
      from public.stock_movement sm
     where sm.place_id = p_place and sm.deleted_at is null and sm.movement_date <= p_to
  ),
  items as (select distinct m.item_id from m),
  days as (select d::date as day from generate_series(p_from, p_to, interval '1 day') d),
  grid as (
    select i.item_id, d.day,
           coalesce((select sum(m.qty) from m where m.item_id = i.item_id and m.movement_date < d.day), 0) as opening,
           coalesce((select sum(m.qty) from m where m.item_id = i.item_id and m.movement_date = d.day
                                                and m.kind = 'receipt'), 0) as received,
           coalesce((select -sum(m.qty) from m where m.item_id = i.item_id and m.movement_date = d.day
                                                 and m.kind = 'consumption'), 0) as consumed,
           coalesce((select sum(m.qty) from m where m.item_id = i.item_id and m.movement_date = d.day
                                                and m.kind not in ('receipt', 'consumption')), 0) as other
      from items i cross join days d
  )
  select g.item_id, g.day, g.opening, g.received, g.consumed, g.other,
         g.opening + g.received - g.consumed + g.other as closing
    from grid g
   order by g.item_id, g.day;
$$;

revoke all on function public.stock_daily(uuid, date, date) from public, anon;
grant execute on function public.stock_daily(uuid, date, date) to authenticated;

-- Consumption, as a positive amount, per item and place and period, for the
-- places at or beneath any of p_places, from p_from to p_to. p_grain is one of
-- day, week (starting Monday), month, quarter, year; a period is named by its
-- first day. Periods with no consumption are left out.
create or replace function public.stock_usage(p_places uuid[], p_from date, p_to date, p_grain text)
returns table (place_id uuid, item_id uuid, period date, qty numeric)
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if p_grain is null or p_grain not in ('day', 'week', 'month', 'quarter', 'year') then
    raise exception 'stock_usage: unknown grain %', p_grain using errcode = 'invalid_parameter_value';
  end if;
  return query
    select sm.place_id, sm.item_id, date_trunc(p_grain, sm.movement_date)::date as period,
           -sum(sm.qty) as qty
      from public.stock_movement sm
     where sm.deleted_at is null
       and sm.kind = 'consumption'
       and sm.movement_date between p_from and p_to
       and exists (select 1 from public.place_closure c
                    where c.descendant_id = sm.place_id and c.ancestor_id = any (p_places))
     group by sm.place_id, sm.item_id, date_trunc(p_grain, sm.movement_date)
     order by 1, 2, 3;
end;
$$;

revoke all on function public.stock_usage(uuid[], date, date, text) from public, anon;
grant execute on function public.stock_usage(uuid[], date, date, text) to authenticated;

-- ------------------------------------------------------------- audit and sync

select public.add_audit('public.stock_movement');

-- As in 20261218000017, plus stock_movement, read with stock.view at its place.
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
    when p_table = 'stock_movement' then 'stock.view'
    else 'unlisted' end;
$$;

select public.sync_register('public.stock_movement', 'transaction', 'place_id', null, 'movement_date',
                            'public.stock_movement_write_rule');
