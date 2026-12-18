-- T17 review fixes: place levels for prices, vendors and settings; history of
-- place-wide lists read from beneath; and the write and read checks the T17
-- tests left out.
begin;
select plan(27);

-- ------------------------------------------------------------- fixtures

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

-- C1 > R1 > K1, S1 ;  C1 > R2 > K3
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000003', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K3'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1');

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_admin', 'Admin'), ('t_regadmin', 'Regional admin');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'stock.view'),
  ('t_admin', 'admin.items'),
  ('t_regadmin', 'admin.items');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'regadmin@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',     'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_admin',    'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 't_regadmin', 'a0000000-0000-0000-0000-000000000001');

insert into public.uom (code, label) values ('t_kg', 'Kilogram');
insert into public.item_category (id, key, label, sort) values
  ('50000000-0000-0000-0000-000000000001', 't_veg', 'Veggies', 1);
insert into public.item (id, category_id, name, uom_code) values
  ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Tomato', 't_kg'),
  ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'Onion', 't_kg');

insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from) values
  ('80000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 100, 'KES', '2026-01-01'),
  ('80000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 90, 'KES', '2026-01-01');
insert into public.vendor (id, place_id, name) values
  ('90000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Country Greens'),
  ('90000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'South Grocer');
insert into public.vendor_category (id, vendor_id, category_id) values
  ('a1000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001');

-- One upsert through sync_push; the result without mutation id and version.
create function pg_temp.push(p_table text, p_row jsonb)
returns jsonb
language plpgsql as $$
declare
  v_base int;
begin
  execute format('select version from public.%I where id = $1', p_table)
     into v_base using (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', p_table, 'op', 'upsert',
            'base_version', v_base, 'row', p_row))) -> 0) - 'mutation_id' - 'version' - 'code';
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

create function pg_temp.price(p_id text, p_place text) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'item_id', '60000000-0000-0000-0000-000000000001',
           'place_id', p_place, 'price', 50, 'currency_code', 'KES', 'valid_from', '2027-01-01')
$$;

-- ------------------------------------------------------------- 1. place levels (any writer)

select throws_ok($$insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from)
                   values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                           'b0000000-0000-0000-0000-000000000001', 1, 'KES', '2027-01-01')$$,
  '23514', null, 'a price at a place that holds stock is refused');
select throws_ok($$insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from)
                   values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                           'd0000000-0000-0000-0000-000000000001', 1, 'KES', '2027-01-01')$$,
  '23514', null, 'a price at a counted place is refused');
select lives_ok($$insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from)
                  values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                          'a0000000-0000-0000-0000-000000000001', 1, 'KES', '2027-01-01')$$,
  'a price at a region is accepted');
select throws_ok($$insert into public.vendor (id, place_id, name)
                   values (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000001', 'Kitchen shop')$$,
  '23514', null, 'a vendor at a place that holds stock is refused');
select throws_ok($$update public.vendor set place_id = 'd0000000-0000-0000-0000-000000000001'
                    where id = '90000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'moving a vendor to a counted place is refused');
select throws_ok($$insert into public.item_place_setting (id, item_id, place_id, reorder_level)
                   values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                           'd0000000-0000-0000-0000-000000000001', 5)$$,
  '23514', null, 'a setting at a counted place is refused');
select lives_ok($$insert into public.item_place_setting (id, item_id, place_id, reorder_level)
                  values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                          'b0000000-0000-0000-0000-000000000001', 5)$$,
  'a setting at a place that holds stock is accepted');
select lives_ok($$insert into public.item_place_setting (id, item_id, place_id, reorder_level)
                  values (gen_random_uuid(), '60000000-0000-0000-0000-000000000001',
                          'c0000000-0000-0000-0000-000000000001', 5)$$,
  'a setting at the country is accepted');

-- ------------------------------------------------------------- 3. truncate

select ok(not has_table_privilege('authenticated', 'public.uom', 'truncate'),
  'authenticated cannot truncate uom');
select ok(not has_table_privilege('authenticated', 'public.metric', 'truncate'),
  'authenticated cannot truncate metric');

-- ------------------------------------------------------------- writes through sync_push

select tests.test_login('10000000-0000-0000-0000-000000000003');
select is(pg_temp.push('item_price', pg_temp.price('80000000-0000-0000-0000-000000000009',
                                                   'b0000000-0000-0000-0000-000000000001')),
  '{"status": "rejected", "reason": "invalid", "detail": "check_failed"}'::jsonb,
  'admin pushing a price at a kitchen gets check_failed');
select is(pg_temp.push('item_category', '{"id": "50000000-0000-0000-0000-000000000002", "key": "t_fuel", "label": "Fuel"}'),
  '{"status": "applied"}'::jsonb, 'admin adds an item category');
select is(pg_temp.push('vendor_category', '{"id": "a1000000-0000-0000-0000-000000000002",
                         "vendor_id": "90000000-0000-0000-0000-000000000002",
                         "category_id": "50000000-0000-0000-0000-000000000001"}'),
  '{"status": "applied"}'::jsonb, 'admin links a vendor to a category');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.push('item_category', '{"id": "50000000-0000-0000-0000-000000000003", "key": "t_x", "label": "X"}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'chef cannot add an item category');
select is(pg_temp.push('item_place_setting', '{"id": "70000000-0000-0000-0000-000000000009",
                         "item_id": "60000000-0000-0000-0000-000000000001",
                         "place_id": "b0000000-0000-0000-0000-000000000001", "reorder_level": 1}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'chef cannot set a reorder level');
select is(pg_temp.push('vendor_category', '{"id": "a1000000-0000-0000-0000-000000000003",
                         "vendor_id": "90000000-0000-0000-0000-000000000001",
                         "category_id": "50000000-0000-0000-0000-000000000002"}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'chef cannot link a vendor to a category');
select is(pg_temp.push('item_price', pg_temp.price('80000000-0000-0000-0000-000000000008',
                                                   'a0000000-0000-0000-0000-000000000001')),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'chef cannot add a price');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000005');
select is(pg_temp.push('item_place_setting', '{"id": "70000000-0000-0000-0000-000000000010",
                         "item_id": "60000000-0000-0000-0000-000000000002",
                         "place_id": "b0000000-0000-0000-0000-000000000001", "high_usage_factor": 2}'),
  '{"status": "applied"}'::jsonb, 'regional admin sets a value at a kitchen in the region');
select is(pg_temp.push('item_place_setting', '{"id": "70000000-0000-0000-0000-000000000011",
                         "item_id": "60000000-0000-0000-0000-000000000002",
                         "place_id": "b0000000-0000-0000-0000-000000000003", "high_usage_factor": 2}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'regional admin cannot set a value in another region');
select is(pg_temp.push('vendor_category', '{"id": "a1000000-0000-0000-0000-000000000004",
                         "vendor_id": "90000000-0000-0000-0000-000000000002",
                         "category_id": "50000000-0000-0000-0000-000000000002"}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb,
  'regional admin cannot link a vendor of another region');
reset role;

-- ------------------------------------------------------------- reading prices and their history

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*) from public.item_price where id = '80000000-0000-0000-0000-000000000001'), 1::bigint,
  'chef reads the country''s price');
select is((select count(*) from public.item_price where id = '80000000-0000-0000-0000-000000000002'), 0::bigint,
  'chef does not read another region''s price');
select ok(exists (select 1 from public.audit_log where table_name = 'item_price'
                    and row_id = '80000000-0000-0000-0000-000000000001'),
  'chef reads the history of the country''s price');
select ok(not exists (select 1 from public.audit_log where table_name = 'item_price'
                        and row_id = '80000000-0000-0000-0000-000000000002'),
  'chef does not read the history of another region''s price');
select ok(not exists (select 1 from public.audit_log where table_name = 'vendor_category'
                        and row_id = 'a1000000-0000-0000-0000-000000000002'),
  'chef does not read the history of another region''s vendor category');
reset role;

select is((select place_id from public.audit_log where table_name = 'vendor_category'
            and row_id = 'a1000000-0000-0000-0000-000000000001' and action = 'insert'),
  'c0000000-0000-0000-0000-000000000001'::uuid, 'a vendor category''s history is at its vendor''s place');
select is((select place_id from public.audit_log where table_name = 'vendor_category'
            and row_id = 'a1000000-0000-0000-0000-000000000002' and action = 'insert'),
  'a0000000-0000-0000-0000-000000000002'::uuid, 'a vendor category pushed by sync is at its vendor''s place');

select * from finish();
rollback;
