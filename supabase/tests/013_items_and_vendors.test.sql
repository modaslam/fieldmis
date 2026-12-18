begin;
select plan(41);

-- ------------------------------------------------------------- fixtures

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

-- C1 > R1 > K1, K2, S1 ;  C1 > R2 > K3
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2'),
  ('b0000000-0000-0000-0000-000000000003', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K3'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1');

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_teacher', 'Teacher'), ('t_admin', 'Admin'), ('t_regadmin', 'Regional admin');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'stock.view'),
  ('t_teacher', 'daily.view'),
  ('t_admin', 'admin.items'), ('t_admin', 'admin.users'),
  ('t_regadmin', 'admin.items');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'chef3@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'regadmin@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',     'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_teacher',  'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_admin',    'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000004', 't_chef',     'b0000000-0000-0000-0000-000000000003'),
  ('10000000-0000-0000-0000-000000000005', 't_regadmin', 'a0000000-0000-0000-0000-000000000001');

insert into public.uom (code, label) values ('t_kg', 'Kilogram'), ('t_bag', 'Bag');
insert into public.item_category (id, key, label, sort) values
  ('50000000-0000-0000-0000-000000000001', 't_veg', 'Veggies', 1);
insert into public.item (id, category_id, name, uom_code) values
  ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Tomato', 't_kg'),
  ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'Onion', 't_kg');

-- Tomato: reorder level at C1 10, R1 20, K1 30; high-usage factor only at C1.
insert into public.item_place_setting (id, item_id, place_id, reorder_level, high_usage_factor) values
  ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 10, 2),
  ('70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 20, null),
  ('70000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 30, null);
-- A deleted setting at K2 must not count.
insert into public.item_place_setting (id, item_id, place_id, reorder_level, deleted_at) values
  ('70000000-0000-0000-0000-000000000004', '60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 99, now());

-- Tomato prices: C1 100 to end of June, 120 from July; R1 overrides March with 110.
insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from, valid_to) values
  ('80000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 100, 'KES', '2026-01-01', '2026-06-30'),
  ('80000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 120, 'KES', '2026-07-01', null),
  ('80000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 110, 'KES', '2026-03-01', '2026-03-31');

insert into public.vendor (id, place_id, name) values
  ('90000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Country Greens'),
  ('90000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'South Grocer');
insert into public.vendor_category (id, vendor_id, category_id) values
  ('a1000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001');

create function pg_temp.push(p_table text, p_row jsonb)
returns text
language plpgsql as $$
declare
  v_base int;
begin
  execute format('select version from public.%I where id = $1', p_table)
     into v_base using (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', p_table, 'op', 'upsert',
            'base_version', v_base, 'row', p_row))) -> 0) ->> 'status';
end;
$$;

-- ------------------------------------------------------------- registry

select ok((select count(*) = 6 from public.sync_table
            where table_name in ('item_category', 'item', 'item_place_setting', 'item_price', 'vendor', 'vendor_category')
              and kind = 'reference'),
  'the six synced item tables are registered as reference tables');
select ok(not has_table_privilege('authenticated', 'public.item', 'insert')
          and not has_table_privilege('authenticated', 'public.vendor', 'update'),
  'authenticated has no direct write on the item tables');

-- ------------------------------------------------------------- nearest-ancestor settings

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');

select is(public.item_setting('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'reorder_level'),
  30::numeric, 'the place''s own setting wins');
select is(public.item_setting('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'reorder_level'),
  20::numeric, 'K2 takes the region''s setting; its own deleted one is ignored');
select is(public.item_setting('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', 'reorder_level'),
  10::numeric, 'K3 in another region takes the country''s setting');
select is(public.item_setting('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'high_usage_factor'),
  2::numeric, 'a null column at a nearer place falls through to the country''s value');
select is(public.item_setting('60000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'reorder_level'),
  null::numeric, 'an item with no settings has none');
select throws_ok($$ select public.item_setting('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'price') $$,
  'P0001', null, 'an unknown column is refused');

-- ------------------------------------------------------------- price by date

select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-02-01'),
  100::numeric, 'country price applies in February');
select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-03-15'),
  110::numeric, 'the region''s price beats the country''s in March');
select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', '2026-03-15'),
  100::numeric, 'a kitchen in another region keeps the country price in March');
select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-06-30'),
  100::numeric, 'the last day of a range is included');
select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-07-01'),
  120::numeric, 'the next price starts the next day');
select is(public.item_price_on('60000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2025-12-31'),
  null::numeric, 'no price before the first one');
select is(public.item_price_on('60000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', '2026-02-01'),
  null::numeric, 'no price for an item without one');

reset role;
select throws_ok($$ insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from, valid_to)
  values ('80000000-0000-0000-0000-000000000009', '60000000-0000-0000-0000-000000000001',
          'c0000000-0000-0000-0000-000000000001', 105, 'KES', '2026-06-01', '2026-07-31') $$,
  '23P01', null, 'overlapping prices for the same item and place are refused');

-- ------------------------------------------------------------- who reads

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*) from public.item), 2::bigint, 'chef reads items');
select is((select count(*) from public.item_category), 1::bigint, 'chef reads categories');
select is((select count(*) from public.uom), 2::bigint, 'chef reads units');
select is((select count(*) from public.item_price), 3::bigint, 'chef at K1 reads country and region prices');
select is((select count(*) from public.vendor), 1::bigint, 'chef at K1 reads the country''s vendor, not the other region''s');
select is((select count(*) from public.vendor_category), 1::bigint, 'chef reads the categories of the vendors they read');
select is((select count(*) from public.item_place_setting), 3::bigint, 'chef reads settings at their kitchen and above, not K2''s');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is((select count(*) from public.vendor), 2::bigint, 'chef at K3 reads the country''s and their own region''s vendors');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*) from public.item), 2::bigint, 'teacher reads items');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000006');
select is((select count(*) from public.item), 0::bigint, 'a user with no assignment reads no items');
select is((select count(*) from public.uom), 0::bigint, 'a user with no assignment reads no units');

reset role;
set local role anon;
select throws_ok($$ select count(*) from public.item $$, '42501', null, 'anon cannot read items');
reset role;

-- ------------------------------------------------------------- who writes

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.push('item', '{"id": "60000000-0000-0000-0000-000000000003",
    "category_id": "50000000-0000-0000-0000-000000000001", "name": "Cabbage", "uom_code": "t_kg"}'),
  'rejected', 'chef cannot add an item');
select is(pg_temp.push('item', '{"id": "60000000-0000-0000-0000-000000000001", "name": "Renamed"}'),
  'rejected', 'chef cannot rename an item');
select is(pg_temp.push('item_price', '{"id": "80000000-0000-0000-0000-000000000008",
    "item_id": "60000000-0000-0000-0000-000000000001", "place_id": "b0000000-0000-0000-0000-000000000001",
    "price": 1, "currency_code": "KES", "valid_from": "2027-01-01"}'),
  'rejected', 'chef cannot add a price');
select is(pg_temp.push('vendor', '{"id": "90000000-0000-0000-0000-000000000008",
    "place_id": "b0000000-0000-0000-0000-000000000001", "name": "Mine"}'),
  'rejected', 'chef cannot add a vendor');
select throws_ok($$ insert into public.uom (code, label) values ('t_x', 'X') $$,
  '42501', null, 'chef cannot add a unit');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is(pg_temp.push('item', '{"id": "60000000-0000-0000-0000-000000000003",
    "category_id": "50000000-0000-0000-0000-000000000001", "name": "Cabbage", "uom_code": "t_kg"}'),
  'applied', 'admin adds an item');
select is(pg_temp.push('vendor', '{"id": "90000000-0000-0000-0000-000000000008",
    "place_id": "c0000000-0000-0000-0000-000000000001", "name": "New vendor"}'),
  'applied', 'admin adds a vendor');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000005');
select is(pg_temp.push('item_price', '{"id": "80000000-0000-0000-0000-000000000008",
    "item_id": "60000000-0000-0000-0000-000000000001", "place_id": "a0000000-0000-0000-0000-000000000001",
    "price": 111, "currency_code": "KES", "valid_from": "2027-01-01"}'),
  'applied', 'a regional admin sets a price at their region');
select is(pg_temp.push('item_price', '{"id": "80000000-0000-0000-0000-000000000007",
    "item_id": "60000000-0000-0000-0000-000000000001", "place_id": "a0000000-0000-0000-0000-000000000002",
    "price": 111, "currency_code": "KES", "valid_from": "2027-01-01"}'),
  'rejected', 'a regional admin cannot set a price in another region');
select is(pg_temp.push('item', '{"id": "60000000-0000-0000-0000-000000000001", "name": "Renamed"}'),
  'rejected', 'a regional admin cannot change programme-wide items');

-- ------------------------------------------------------------- audit

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select ok(exists (select 1 from public.audit_log where table_name = 'item' and row_id = '60000000-0000-0000-0000-000000000003'),
  'admin reads the history of an item');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select ok(not exists (select 1 from public.audit_log where table_name in ('item', 'item_category')),
  'chef does not read item history');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000005');
select ok(exists (select 1 from public.audit_log where table_name = 'item_price' and row_id = '80000000-0000-0000-0000-000000000008'),
  'a regional admin reads the history of a price at their region');

select * from finish();
rollback;
