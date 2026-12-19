begin;
select plan(53);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

-- C1 > R1 > K1, S1 (S1a), S3       K1 supplies S1 (current) and S3 (expired)
-- C1 > R2 > K2, S2 (S2a)           K2 supplies S2 (current)
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region',  'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('d0000000-0000-0000-0000-000000000003', 'school',  'a0000000-0000-0000-0000-000000000001', 'S3'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2'),
  ('d0000000-0000-0000-0000-000000000002', 'school',  'a0000000-0000-0000-0000-000000000002', 'S2');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a'),
  ('e0000000-0000-0000-0000-000000000002', 'class', 'd0000000-0000-0000-0000-000000000002', 'S2a');

insert into public.place_link (kind, from_place_id, to_place_id, valid_from, valid_to) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', current_date - 10, null),
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003', current_date - 30, current_date - 2),
  ('supplies', 'b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', current_date - 10, null);

insert into public.place_target (place_id, target_key, value, valid_from) values
  ('d0000000-0000-0000-0000-000000000001', 'enrolment', 300, current_date - 100),
  ('d0000000-0000-0000-0000-000000000002', 'enrolment', 200, current_date - 100);

insert into public.calendar_exception (place_id, day, kind) values
  ('a0000000-0000-0000-0000-000000000001', current_date + 5, 'closed'),
  ('a0000000-0000-0000-0000-000000000002', current_date + 5, 'closed');

insert into public.role (key, label) values
  ('head_chef', 'Head chef'), ('teacher', 'Teacher'), ('manager', 'Programme manager'), ('admin', 'Admin');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter'), ('head_chef', 'stock.view'), ('head_chef', 'req.create'),
  ('teacher', 'daily.view'),
  ('manager', 'daily.view'), ('manager', 'daily.correct'), ('manager', 'stock.view'),
  ('manager', 'stock.adjust'), ('manager', 'watch.view');
insert into public.role_permission (role_key, permission)
select 'admin', p from unnest(array['daily.view','daily.enter','daily.correct','stock.view','stock.adjust',
  'req.create','req.approve','invoice.manage','watch.view','admin.users','admin.places','admin.items']) p;

-- users: chef@K1, teacher@S1, manager@R1, nobody (no assignment), admin@C1, radmin (admin@R1), gone (deleted assignment)
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'nobody@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'radmin@test.invalid'),
  ('10000000-0000-0000-0000-000000000007', 'gone@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';

insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher',   'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 'manager',   'a0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 'admin',     'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', 'admin',     'a0000000-0000-0000-0000-000000000001');
insert into public.assignment (user_id, role_key, place_id, deleted_at) values
  ('10000000-0000-0000-0000-000000000007', 'head_chef', 'b0000000-0000-0000-0000-000000000001', now());

-- --------------------------------------------------------------- chef@K1

select tests.test_login_writer('10000000-0000-0000-0000-000000000001');
select ok(public.can('daily.view', 'b0000000-0000-0000-0000-000000000001'), 'chef reaches K1');
select ok(public.can('daily.view', 'd0000000-0000-0000-0000-000000000001'), 'chef reaches school S1 that K1 supplies');
select ok(public.can('daily.view', 'e0000000-0000-0000-0000-000000000001'), 'chef reaches class S1a of S1');
select ok(not public.can('daily.view', 'b0000000-0000-0000-0000-000000000002'), 'chef does not reach K2');
select ok(not public.can('daily.view', 'd0000000-0000-0000-0000-000000000002'), 'chef does not reach S2 that K2 supplies');
select ok(not public.can('daily.view', 'e0000000-0000-0000-0000-000000000002'), 'chef does not reach class S2a');
select ok(not public.can('daily.view', 'd0000000-0000-0000-0000-000000000003'), 'expired supplies link stops reaching S3');
select ok(not public.can('daily.view', 'a0000000-0000-0000-0000-000000000001'), 'chef does not reach region R1 above K1');
select ok(not public.can('admin.places', 'b0000000-0000-0000-0000-000000000001'), 'chef lacks admin.places at K1');
select is((select count(*)::int from public.place), 5, 'chef reads K1, S1, S1a and the places above K1: R1, C1');
select is((select count(*)::int from public.place_link), 2, 'chef reads the two links from K1');
select is((select count(*)::int from public.place_target), 1, 'chef reads S1 enrolment only');
select is((select count(*)::int from public.calendar_exception), 0, 'chef reads no region calendar');
select is((select count(*)::int from public.my_permissions), 4, 'my_permissions: chef has 4 rows');
select ok(exists (select 1 from public.my_permissions
                   where permission = 'daily.enter' and place_id = 'b0000000-0000-0000-0000-000000000001'),
  'my_permissions lists daily.enter at K1');
select is(public.place_setting('d0000000-0000-0000-0000-000000000001', 'timezone'), 'Africa/Nairobi',
  'chef gets inherited time zone for S1 though the country is out of reach');
select throws_ok(
  $$insert into public.place (type_key, parent_id, name)
    values ('class', 'd0000000-0000-0000-0000-000000000001', 'new')$$,
  '42501', null, 'chef cannot add a place');
select throws_ok(
  $$insert into public.assignment (user_id, role_key, place_id)
    values ('10000000-0000-0000-0000-000000000004', 'teacher', 'd0000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'chef cannot add an assignment');
update public.place set name = 'hacked' where id = 'b0000000-0000-0000-0000-000000000001';
reset role;
select is((select name from public.place where id = 'b0000000-0000-0000-0000-000000000001'), 'K1',
  'chef cannot rename K1');

-- ----------------------------------------------------------- teacher@S1

select tests.test_login('10000000-0000-0000-0000-000000000002');
select ok(public.can('daily.view', 'd0000000-0000-0000-0000-000000000001'), 'teacher reaches S1');
select ok(public.can('daily.view', 'e0000000-0000-0000-0000-000000000001'), 'teacher reaches class S1a');
select ok(not public.can('daily.view', 'b0000000-0000-0000-0000-000000000001'), 'teacher does not reach kitchen K1');
select ok(not public.can('daily.view', 'd0000000-0000-0000-0000-000000000003'), 'teacher does not reach S3');
select ok(not public.can('daily.view', 'a0000000-0000-0000-0000-000000000001'), 'teacher does not reach region R1');
select ok(not public.can('daily.enter', 'd0000000-0000-0000-0000-000000000001'), 'teacher lacks daily.enter');
select is((select count(*)::int from public.place), 4, 'teacher reads S1 and S1a and the places above S1: R1, C1');
select is((select count(*)::int from public.assignment), 1, 'teacher reads own assignment only');
select is((select count(*)::int from public.profile), 1, 'teacher reads own profile only');
reset role;

-- ---------------------------------------------------------- manager@R1

select tests.test_login('10000000-0000-0000-0000-000000000003');
select ok(public.can('daily.correct', 'a0000000-0000-0000-0000-000000000001'), 'manager reaches R1');
select ok(public.can('daily.correct', 'e0000000-0000-0000-0000-000000000001'), 'manager reaches class S1a under R1');
select ok(public.can('daily.correct', 'd0000000-0000-0000-0000-000000000003'), 'manager reaches S3 under R1');
select ok(not public.can('daily.correct', 'b0000000-0000-0000-0000-000000000002'), 'manager does not reach K2 in R2');
select ok(not public.can('daily.correct', 'e0000000-0000-0000-0000-000000000002'), 'manager does not reach S2a in R2');
select ok(not public.can('daily.correct', 'c0000000-0000-0000-0000-000000000001'), 'manager does not reach the country');
select is((select count(*)::int from public.place), 6, 'manager reads R1, K1, S1, S1a, S3 and the country above R1');
select is((select count(*)::int from public.calendar_exception), 1, 'manager reads R1 calendar only');
reset role;

-- ------------------------------------------------------------- nobody

select tests.test_login('10000000-0000-0000-0000-000000000004');
select is(
  (select count(*)::int from public.place) + (select count(*)::int from public.place_type)
  + (select count(*)::int from public.place_closure) + (select count(*)::int from public.place_link)
  + (select count(*)::int from public.place_target) + (select count(*)::int from public.calendar_exception)
  + (select count(*)::int from public.role) + (select count(*)::int from public.role_permission)
  + (select count(*)::int from public.assignment) + (select count(*)::int from public.my_permissions),
  0, 'user with no assignment reads nothing');
select is((select count(*)::int from public.profile), 1, 'user with no assignment still reads own profile');
reset role;

-- --------------------------------------------- deleted assignment (gone)

select tests.test_login('10000000-0000-0000-0000-000000000007');
select ok(not public.can('daily.view', 'b0000000-0000-0000-0000-000000000001'), 'deleted assignment reaches nothing');
select is((select count(*)::int from public.place), 0, 'deleted assignment reads no places');
reset role;

-- ------------------------------------------------------- admin@C1 writes

select tests.test_login_writer('10000000-0000-0000-0000-000000000005');
select lives_ok(
  $$insert into public.place (id, type_key, parent_id, name)
    values ('e0000000-0000-0000-0000-000000000009', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1b')$$,
  'admin adds a class');
select lives_ok(
  $$insert into public.assignment (user_id, role_key, place_id)
    values ('10000000-0000-0000-0000-000000000004', 'teacher', 'd0000000-0000-0000-0000-000000000002')$$,
  'admin assigns nobody as teacher at S2');
select is((select count(*)::int from public.place), 11, 'admin reads every place');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000004');
select ok(public.can('daily.view', 'e0000000-0000-0000-0000-000000000002'), 'new assignment takes effect');
reset role;

-- ---------------------------------------------- radmin (admin at R1 only)

select tests.test_login_writer('10000000-0000-0000-0000-000000000006');
select throws_ok(
  $$update public.place set parent_id = 'a0000000-0000-0000-0000-000000000002'
     where id = 'b0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'region admin cannot move K1 into another region');
select throws_ok(
  $$insert into public.place_link (from_place_id, to_place_id, valid_from)
    values ('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002', current_date + 400)$$,
  '42501', null, 'region admin cannot link K1 to a school in another region');
select throws_ok(
  $$insert into public.assignment (user_id, role_key, place_id)
    values ('10000000-0000-0000-0000-000000000004', 'teacher', 'd0000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'region admin cannot assign in another region');
select lives_ok(
  $$update public.place set name = 'K1 renamed' where id = 'b0000000-0000-0000-0000-000000000001'$$,
  'region admin renames K1');
reset role;
select is((select name from public.place where id = 'b0000000-0000-0000-0000-000000000001'), 'K1 renamed',
  'rename stuck');

-- ------------------------------------------------------------------ anon

set local role anon;
select throws_ok('select 1 from public.place', '42501', null, 'anon cannot read place');
select throws_ok('select 1 from public.profile', '42501', null, 'anon cannot read profile');
select throws_ok('select 1 from public.assignment', '42501', null, 'anon cannot read assignment');
select throws_ok('select 1 from public.my_permissions', '42501', null, 'anon cannot read my_permissions');
reset role;

select * from finish();
rollback;
