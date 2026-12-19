-- T36: a user reads the places above their own, never the ones beside them, and cannot change them
begin;
select plan(8);

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3);

insert into public.place (id, type_key, parent_id, name, timezone, currency_code, locale) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi', 'KES', 'en'),
  ('c0000000-0000-0000-0000-000000000002', 'country', null, 'C2', 'Pacific/Tahiti', 'XPF', 'fr');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2'),
  ('a0000000-0000-0000-0000-000000000003', 'region', 'c0000000-0000-0000-0000-000000000002', 'R3');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2'),
  ('b0000000-0000-0000-0000-000000000003', 'kitchen', 'a0000000-0000-0000-0000-000000000003', 'K3');

insert into public.role (key, label) values ('head_chef', 'Head chef');
insert into public.role_permission (role_key, permission) values ('head_chef', 'daily.view'), ('head_chef', 'daily.enter');

insert into auth.users (id, email) values ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid');
insert into public.profile (id, full_name) values ('10000000-0000-0000-0000-000000000001', 'chef');
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001');

select tests.test_login('10000000-0000-0000-0000-000000000001');

select is((select array_agg(name order by name) from public.place), array['C1', 'K1', 'R1'],
  'a chef at K1 reads K1 and the places above it, and no other place');
select is((select currency_code from public.place where name = 'C1'), 'KES', 'including the country''s currency');
select is((select locale from public.place where name = 'C1'), 'en', 'and its language');
select is((select timezone from public.place where name = 'C1'), 'Africa/Nairobi', 'and its time zone');
select is((select count(*)::int from public.place where name in ('R2', 'K2', 'C2', 'R3', 'K3')), 0,
  'places beside it, and another country, stay hidden');

reset role;
-- Changing a place goes through sync_push, which the server's can() judges.
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((public.sync_push(jsonb_build_array(jsonb_build_object(
    'mutation_id', gen_random_uuid(), 'table', 'place', 'op', 'upsert',
    'row', jsonb_build_object('id', 'c0000000-0000-0000-0000-000000000001', 'type_key', 'country', 'name', 'renamed')))) -> 0 ->> 'status'),
  'rejected', 'the chef cannot rename the country it can now read');
select is((public.sync_push(jsonb_build_array(jsonb_build_object(
    'mutation_id', gen_random_uuid(), 'table', 'place', 'op', 'upsert',
    'row', jsonb_build_object('id', 'd0000000-0000-0000-0000-000000000001', 'type_key', 'region',
                              'parent_id', 'c0000000-0000-0000-0000-000000000001', 'name', 'R9')))) -> 0 ->> 'status'),
  'rejected', 'nor add a place under it');
reset role;

-- a user with no assignment reads nothing
insert into auth.users (id, email) values ('10000000-0000-0000-0000-000000000002', 'nobody@test.invalid');
insert into public.profile (id, full_name) values ('10000000-0000-0000-0000-000000000002', 'nobody');
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.place), 0, 'a user with no assignment reads no place');
reset role;

select * from finish();
rollback;
