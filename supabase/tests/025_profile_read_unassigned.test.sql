-- T33: a profile with no assignment yet is readable by an admin who holds admin.users everywhere, and by no one else
begin;
select plan(8);

-- ------------------------------------------------------------- fixtures
-- C1 > R1 > K1, S1 (S1a)     K1 supplies S1
-- C1 > R2 > K2, S2

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a');
insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', current_date - 10);

insert into public.role (key, label) values
  ('head_chef', 'Head chef'), ('teacher', 'Teacher'), ('admin', 'Admin'), ('school_admin', 'School admin');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter'), ('teacher', 'daily.view'),
  ('school_admin', 'admin.users'), ('school_admin', 'daily.view');
insert into public.role_permission (role_key, permission)
select 'admin', p from unnest(array['daily.view','daily.enter','daily.correct','stock.view','stock.adjust',
  'req.create','req.approve','invoice.manage','watch.view','admin.users','admin.places','admin.items']) p;

-- chef@K1, teacher@S1, admin@C1 (also teacher@S1), radmin = admin@R1, sadmin = school_admin@S1, spare (none)
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'radmin@test.invalid'),
  ('10000000-0000-0000-0000-000000000008', 'sadmin@test.invalid'),
  ('10000000-0000-0000-0000-000000000009', 'spare@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher',      'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 'admin',        'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 'teacher',      'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', 'admin',        'a0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000008', 'school_admin', 'd0000000-0000-0000-0000-000000000001');


-- ------------------------------------------------------------- reads

select tests.test_login('10000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.profile where id = '10000000-0000-0000-0000-000000000009'), 1,
  'root admin reads a profile with no assignment');
select lives_ok($$ select (public.sync_push(jsonb_build_array(jsonb_build_object(
  'mutation_id', gen_random_uuid(), 'table', 'profile', 'op', 'upsert',
  'row', jsonb_build_object('id', '10000000-0000-0000-0000-000000000009', 'full_name', 'Spare One'))))) $$,
  'root admin can save it through sync_push');
reset role;
select is((select full_name from public.profile where id = '10000000-0000-0000-0000-000000000009'), 'Spare One',
  'and the change landed');

select tests.test_login('10000000-0000-0000-0000-000000000006');
select is((select count(*)::int from public.profile where id = '10000000-0000-0000-0000-000000000009'), 0,
  'a region admin does not read it (cannot administer it either)');
select is((select count(*)::int from public.profile where id = '10000000-0000-0000-0000-000000000001'), 1,
  'but still reads users assigned inside the region');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000008');
select is((select count(*)::int from public.profile where id = '10000000-0000-0000-0000-000000000009'), 0,
  'a school admin does not read it');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.profile where id = '10000000-0000-0000-0000-000000000009'), 0,
  'a chef does not read it');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000009');
select is((select count(*)::int from public.profile), 1, 'the user with no assignment reads only themself');
reset role;

select * from finish();
rollback;
