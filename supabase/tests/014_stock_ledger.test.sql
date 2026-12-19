-- T18 stock ledger and sums. The sums are checked on fixtures/stock-ledger.json,
-- the same file app/src/modules/stock/sums.test.ts reads.
\set fixture `cat fixtures/stock-ledger.json`

begin;
select plan(49);

create temp table fx (j jsonb);
insert into fx values (:'fixture');

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

-- C1 > R1 > K1, K2, S1.  K1 and K2 come from the fixture.
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name)
select (value #>> '{}')::uuid, 'kitchen', 'a0000000-0000-0000-0000-000000000001', key
  from fx, jsonb_each(j -> 'places');
insert into public.place (id, type_key, parent_id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'school', 'a0000000-0000-0000-0000-000000000001', 'S1');

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_teacher', 'Teacher'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'), ('t_chef', 'stock.view'),
  ('t_teacher', 'daily.view'),
  ('t_manager', 'daily.view'), ('t_manager', 'daily.correct'), ('t_manager', 'stock.view'),
  ('t_manager', 'stock.adjust');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'chef2@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_teacher', 'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_manager', 'a0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000004', 't_chef',    'b0000000-0000-0000-0000-000000000002');

insert into public.app_setting (key, value) values ('correction_window_days', '3')
  on conflict (key) do update set value = excluded.value;

insert into public.uom (code, label) values ('kg', 'kg'), ('l', 'litre');
insert into public.item_category (id, key, label) values
  ('e2000000-0000-0000-0000-000000000001', 'dry_stock', 'Dry stock');
insert into public.item (id, category_id, name, uom_code)
select (value #>> '{}')::uuid, 'e2000000-0000-0000-0000-000000000001', key, 'kg'
  from fx, jsonb_each(j -> 'items');
insert into public.item (id, category_id, name, uom_code) values
  ('e1000000-0000-0000-0000-000000000009', 'e2000000-0000-0000-0000-000000000001', 'salt', 'kg');

insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, deleted_at)
select (m ->> 'id')::uuid,
       (fx.j -> 'places' ->> (m ->> 'place'))::uuid,
       (fx.j -> 'items' ->> (m ->> 'item'))::uuid,
       (m ->> 'movement_date')::date, m ->> 'kind', (m ->> 'qty')::numeric,
       case when (m ->> 'deleted')::boolean then now() end
  from fx, jsonb_array_elements(fx.j -> 'movements') m;

-- ------------------------------------------------------------- expected values from the fixture

create function pg_temp.place(p_name text) returns uuid
language sql as $$ select (j -> 'places' ->> p_name)::uuid from fx $$;
create function pg_temp.item(p_name text) returns uuid
language sql as $$ select (j -> 'items' ->> p_name)::uuid from fx $$;

create function pg_temp.exp_balance(p jsonb)
returns table (place_id uuid, item_id uuid, qty numeric)
language sql as $$
  select pg_temp.place(e ->> 'place'), pg_temp.item(e ->> 'item'), (e ->> 'qty')::numeric
    from jsonb_array_elements(p -> 'balance') e
$$;

create function pg_temp.exp_daily(p jsonb)
returns table (item_id uuid, day date, opening numeric, received numeric, consumed numeric,
               other numeric, closing numeric)
language sql as $$
  select pg_temp.item(e ->> 'item'), (e ->> 'day')::date, (e ->> 'opening')::numeric,
         (e ->> 'received')::numeric, (e ->> 'consumed')::numeric, (e ->> 'other')::numeric,
         (e ->> 'closing')::numeric
    from jsonb_array_elements(p -> 'daily' -> 'rows') e
$$;

create function pg_temp.got_daily(p jsonb)
returns setof record
language sql as $$
  select * from public.stock_daily(pg_temp.place(p -> 'daily' ->> 'place'),
                                   (p -> 'daily' ->> 'from')::date, (p -> 'daily' ->> 'to')::date)
$$;

create function pg_temp.exp_usage(p jsonb, p_case int)
returns table (place_id uuid, item_id uuid, period date, qty numeric)
language sql as $$
  select pg_temp.place(e ->> 'place'), pg_temp.item(e ->> 'item'), (e ->> 'period')::date,
         (e ->> 'qty')::numeric
    from jsonb_array_elements(p -> 'usage' -> p_case -> 'rows') e
$$;

create function pg_temp.got_usage(p jsonb, p_case int)
returns table (place_id uuid, item_id uuid, period date, qty numeric)
language sql as $$
  select * from public.stock_usage(
    (select array_agg(pg_temp.place(x)) from jsonb_array_elements_text(p -> 'usage' -> p_case -> 'places') x),
    (p -> 'usage' -> p_case ->> 'from')::date, (p -> 'usage' -> p_case ->> 'to')::date,
    p -> 'usage' -> p_case ->> 'grain')
$$;

create function pg_temp.got_balance()
returns table (place_id uuid, item_id uuid, qty numeric)
language sql as $$
  select b.place_id, b.item_id, b.qty::numeric from public.stock_balance b
   where b.place_id in (select (value #>> '{}')::uuid from fx, jsonb_each(fx.j -> 'places'))
$$;

-- ------------------------------------------------------------- registry and grants

select ok(exists (select 1 from public.sync_table where table_name = 'stock_movement'
                    and kind = 'transaction' and place_column = 'place_id'
                    and date_column = 'movement_date' and write_rule is not null),
  'stock_movement is a registered transaction table with a write rule');
select ok(not has_table_privilege('authenticated', 'public.stock_movement', 'insert'),
  'authenticated has no direct insert on stock_movement');
select ok(not has_table_privilege('anon', 'public.stock_balance', 'select'),
  'anon cannot read stock_balance');
select is(public.audit_read_permission('stock_movement'), 'stock.view',
  'stock_movement history is read with stock.view');

-- ------------------------------------------------------------- sums on the fixture

select set_eq('select * from pg_temp.got_balance()',
              'select * from pg_temp.exp_balance((select j -> ''expect'' from fx))',
  'stock_balance matches the fixture');
select set_eq($$select * from pg_temp.got_daily((select j -> 'expect' from fx))
                as (item_id uuid, day date, opening numeric, received numeric, consumed numeric,
                    other numeric, closing numeric)$$,
              $$select * from pg_temp.exp_daily((select j -> 'expect' from fx))$$,
  'stock_daily matches the fixture');
select set_eq($$select * from pg_temp.got_usage((select j -> 'expect' from fx), 0)$$,
              $$select * from pg_temp.exp_usage((select j -> 'expect' from fx), 0)$$,
  'stock_usage by week matches the fixture');
select set_eq($$select * from pg_temp.got_usage((select j -> 'expect' from fx), 1)$$,
              $$select * from pg_temp.exp_usage((select j -> 'expect' from fx), 1)$$,
  'stock_usage by month from mid-month matches the fixture');

select ok(exists (select 1 from public.stock_movement where deleted_at is not null),
  'the fixture has a soft-deleted movement');
select is((select qty from public.stock_balance
            where place_id = pg_temp.place('K1') and item_id = pg_temp.item('rice')),
          (select sum(qty) from public.stock_movement
            where place_id = pg_temp.place('K1') and item_id = pg_temp.item('rice') and deleted_at is null),
  'soft-deleted movements are ignored');

select is((select count(*) from (
             select opening, lag(closing) over (partition by item_id order by day) as prev
               from public.stock_daily(pg_temp.place('K1'), '2025-12-25', '2026-01-12')) x
            where prev is not null and opening <> prev),
          0::bigint,
  'opening for a day equals closing of the day before');
select is((select count(*) from public.stock_daily(pg_temp.place('K1'), '2025-12-25', '2026-01-12')),
          57::bigint, 'stock_daily has a row for every item with movements and every day');

select set_eq($$select * from public.stock_usage(array['a0000000-0000-0000-0000-000000000001'::uuid],
                                                  '2026-01-01', '2026-01-31', 'week')$$,
              $$select * from pg_temp.got_usage((select j -> 'expect' from fx), 0)$$,
  'stock_usage for a region takes the kitchens beneath it');
select throws_ok($$select * from public.stock_usage(array[pg_temp.place('K1')], '2026-01-01', '2026-01-31', 'fortnight')$$,
  '22023', null, 'stock_usage refuses an unknown grain');

-- ------------------------------------------------------------- a correction to an old movement

update public.stock_movement set qty = (select (j -> 'correction' ->> 'qty')::numeric from fx)
 where id = (select (j -> 'correction' ->> 'id')::uuid from fx);

select set_eq('select * from pg_temp.got_balance()',
              'select * from pg_temp.exp_balance((select j -> ''correction'' -> ''expect'' from fx))',
  'after the correction, stock_balance matches the fixture');
select set_eq($$select * from pg_temp.got_daily((select j -> 'correction' -> 'expect' from fx))
                as (item_id uuid, day date, opening numeric, received numeric, consumed numeric,
                    other numeric, closing numeric)$$,
              $$select * from pg_temp.exp_daily((select j -> 'correction' -> 'expect' from fx))$$,
  'after the correction, every later closing balance changes as the fixture says');
select set_eq($$select * from pg_temp.got_usage((select j -> 'correction' -> 'expect' from fx), 0)$$,
              $$select * from pg_temp.exp_usage((select j -> 'correction' -> 'expect' from fx), 0)$$,
  'after the correction, stock_usage by week matches the fixture');
select set_eq($$select * from pg_temp.got_usage((select j -> 'correction' -> 'expect' from fx), 1)$$,
              $$select * from pg_temp.exp_usage((select j -> 'correction' -> 'expect' from fx), 1)$$,
  'after the correction, stock_usage by month matches the fixture');

-- ------------------------------------------------------------- the item's unit

select throws_ok($$update public.item set uom_code = 'l' where id = pg_temp.item('rice')$$,
  '23514', null, 'the unit of an item with movements cannot change');
select lives_ok($$update public.item set uom_code = 'l' where id = 'e1000000-0000-0000-0000-000000000009'$$,
  'the unit of an item without movements can change');
select lives_ok($$update public.item set name = 'rice (long grain)' where id = pg_temp.item('rice')$$,
  'other columns of an item with movements can change');

-- ------------------------------------------------------------- writing through sync_push

-- K1's report yesterday, submitted an hour ago.
insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000001', pg_temp.place('K1'),
   public.place_today(pg_temp.place('K1')) - 1, 'submitted');
-- the alert checks (deferred triggers, T22) must run before the table can be altered
set constraints all immediate;
alter table public.daily_report disable trigger daily_report_stamp_submit;
update public.daily_report set submitted_at = now() - interval '1 hour'
 where id = '30000000-0000-0000-0000-000000000001';
alter table public.daily_report enable trigger daily_report_stamp_submit;

create function pg_temp.push(p_row jsonb, p_reason text default null, p_op text default 'upsert')
returns jsonb
language plpgsql as $$
declare
  v_base int;
begin
  select version into v_base from public.stock_movement where id = (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', 'stock_movement', 'op', p_op,
            'base_version', v_base, 'row', p_row, 'reason', p_reason))) -> 0)
         - 'mutation_id' - 'version';
end;
$$;

-- A movement of rice at a place, p_days from today there.
create function pg_temp.mv(p_id text, p_place uuid, p_kind text, p_qty numeric, p_days int,
                           p_extra jsonb default '{}')
returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'place_id', p_place, 'item_id', pg_temp.item('rice'),
           'kind', p_kind, 'qty', p_qty,
           'movement_date', public.place_today(p_place) + p_days) || p_extra
$$;

create function pg_temp.refused(p_detail text) returns jsonb
language sql as $$ select jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', p_detail) $$;

grant execute on all functions in schema pg_temp to authenticated;
grant select on fx to authenticated;

-- chef at K1: daily.enter and stock.view, no stock.adjust
select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000001', pg_temp.place('K1'), 'consumption', -1, 0)),
  '{"status": "applied"}'::jsonb, 'chef records consumption today');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000002', pg_temp.place('K1'), 'receipt', 5, -3)),
  '{"status": "applied"}'::jsonb, 'chef records a receipt 3 days ago');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000003', pg_temp.place('K1'), 'consumption', -1, -4)),
  pg_temp.refused('outside_correction_window'), 'chef is refused consumption 4 days ago');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000004', pg_temp.place('K1'), 'consumption', -1, 1)),
  pg_temp.refused('future_date'), 'chef is refused consumption tomorrow');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000005', pg_temp.place('K1'), 'opening', 10, 0)),
  pg_temp.refused('not_permitted'), 'chef is refused opening stock (no stock.adjust)');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000006', pg_temp.place('K1'), 'wastage', -1, 0)),
  pg_temp.refused('not_permitted'), 'chef is refused wastage (no stock.adjust)');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000007', pg_temp.place('K2'), 'consumption', -1, 0)),
  pg_temp.refused('not_permitted'), 'chef is refused consumption at another kitchen');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000008', pg_temp.place('K1'), 'consumption', 2, 0)) - 'code',
  '{"status": "rejected", "reason": "invalid", "detail": "check_failed"}'::jsonb,
  'a positive consumption is refused by the sign check');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000009', pg_temp.place('K1'), 'consumption', -1, -1)),
  pg_temp.refused('reason_required'), 'consumption on a submitted day without a reason is refused');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000009', pg_temp.place('K1'), 'consumption', -1, -1),
                       'Forgot the oil'),
  '{"status": "applied"}'::jsonb, 'consumption on a submitted day with a reason is applied');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000010', pg_temp.place('K1'), 'consumption', -1, 0,
                                  '{"report_id": "30000000-0000-0000-0000-000000000001"}')),
  pg_temp.refused('report_mismatch'), 'a movement linked to the report of another day is refused');
select is(pg_temp.push(jsonb_build_object('id', '70000000-0000-0000-0000-000000000001'), null, 'delete'),
  '{"status": "applied"}'::jsonb, 'chef deletes today''s consumption');

select is((select count(*) from public.stock_movement where place_id = pg_temp.place('K2')), 0::bigint,
  'chef reads no movements of another kitchen');
select is((select count(*) from public.stock_balance where place_id = pg_temp.place('K2')), 0::bigint,
  'chef reads no balances of another kitchen');
select ok((select count(*) from public.stock_movement where place_id = pg_temp.place('K1')) > 0,
  'chef reads the own kitchen''s movements');
select ok(exists (select 1 from public.audit_log where table_name = 'stock_movement'
                    and row_id = '70000000-0000-0000-0000-000000000009' and reason = 'Forgot the oil'),
  'the reason is in the audit log, readable by the chef');
select ok(exists (select 1 from public.stock_daily(pg_temp.place('K1'), public.place_today(pg_temp.place('K1')) - 1,
                                                   public.place_today(pg_temp.place('K1')))),
  'chef runs stock_daily for the own kitchen');
reset role;

-- chef at K2 reads nothing of K1
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is((select count(*) from public.stock_movement where place_id = pg_temp.place('K1')), 0::bigint,
  'another kitchen''s chef reads no movements of K1');
select is((select count(*) from public.stock_daily(pg_temp.place('K1'), '2026-01-01', '2026-01-05')), 0::bigint,
  'another kitchen''s chef gets nothing from stock_daily for K1');
select is((select count(*) from public.audit_log where table_name = 'stock_movement'
            and place_id = pg_temp.place('K1')), 0::bigint,
  'another kitchen''s chef reads no stock history of K1');
reset role;

-- teacher at S1: daily.view only
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*) from public.stock_movement), 0::bigint, 'teacher reads no stock movements');
select is((select count(*) from public.stock_balance), 0::bigint, 'teacher reads no balances');
reset role;

-- manager at R1: daily.correct, stock.view, stock.adjust
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000011', pg_temp.place('K2'), 'opening', 10, -30)),
  '{"status": "applied"}'::jsonb, 'manager records opening stock 30 days ago');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000012', pg_temp.place('K2'), 'adjustment', -0.5, 0)),
  '{"status": "applied"}'::jsonb, 'manager records an adjustment');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000013', pg_temp.place('K2'), 'consumption', -1, -30)),
  '{"status": "applied"}'::jsonb, 'manager corrects consumption 30 days ago');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000014', pg_temp.place('K2'), 'adjustment', 1, 1)),
  pg_temp.refused('future_date'), 'manager is refused an adjustment tomorrow');
select is(pg_temp.push(pg_temp.mv('70000000-0000-0000-0000-000000000015',
                                  'd0000000-0000-0000-0000-000000000001', 'adjustment', 1, 0)),
  pg_temp.refused('not_stock_place'), 'stock at a place that holds none is refused');
select ok((select count(*) from public.stock_movement where place_id in (pg_temp.place('K1'), pg_temp.place('K2'))) > 0,
  'manager reads the region''s movements');
reset role;

select * from finish();
rollback;
