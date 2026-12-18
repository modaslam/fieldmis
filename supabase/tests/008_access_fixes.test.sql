begin;
select plan(25);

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

-- ------------------------------------- 1. programme-wide tables: roots only

select tests.test_login_writer('10000000-0000-0000-0000-000000000006');
select throws_ok($$ insert into public.role_permission (role_key, permission) values ('teacher', 'admin.users') $$,
  '42501', null, 'region admin cannot add a permission to a role');
delete from public.role_permission where role_key = 'head_chef' and permission = 'daily.enter';
update public.role set label = 'Chef' where key = 'head_chef';
update public.place_type set label = 'Depot' where key = 'kitchen';
select throws_ok($$ insert into public.role (key, label) values ('x', 'X') $$, '42501', null,
  'region admin cannot add a role');
select throws_ok($$ insert into public.place (type_key, parent_id, name) values ('country', null, 'C9') $$,
  '42501', null, 'region admin cannot add a top-level place');
reset role;
select ok(exists (select 1 from public.role_permission where role_key = 'head_chef' and permission = 'daily.enter'),
  'region admin cannot remove a permission from a role');
select is((select label from public.role where key = 'head_chef'), 'Head chef', 'region admin cannot rename a role');
select is((select label from public.place_type where key = 'kitchen'), 'Kitchen', 'region admin cannot edit place types');

select tests.test_login('10000000-0000-0000-0000-000000000005');
select lives_ok($$ insert into public.role_permission (role_key, permission) values ('head_chef', 'watch.view') $$,
  'admin at the root changes role permissions');
reset role;

-- --------------------------------- 2. no granting more than you hold

select tests.test_login_writer('10000000-0000-0000-0000-000000000008');
select throws_ok($$ insert into public.assignment (user_id, role_key, place_id)
                    values ('10000000-0000-0000-0000-000000000008', 'admin', 'd0000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'school admin cannot grant themselves admin');
select lives_ok($$ insert into public.assignment (user_id, role_key, place_id)
                   values ('10000000-0000-0000-0000-000000000009', 'teacher', 'd0000000-0000-0000-0000-000000000001') $$,
  'school admin grants teacher, whose permissions they hold');
select throws_ok($$ update public.assignment set role_key = 'admin'
                     where user_id = '10000000-0000-0000-0000-000000000009' $$,
  '42501', null, 'school admin cannot raise an assignment to admin');
reset role;

-- ------------------------------------------- 3. no detaching a region

select tests.test_login_writer('10000000-0000-0000-0000-000000000006');
select throws_ok($$ update public.place set type_key = 'country', parent_id = null
                     where id = 'a0000000-0000-0000-0000-000000000001' $$,
  null, null, 'region admin cannot make R1 top-level');
reset role;
select is((select parent_id from public.place where id = 'a0000000-0000-0000-0000-000000000001'),
  'c0000000-0000-0000-0000-000000000001'::uuid, 'R1 still under C1');

select tests.test_login_writer('10000000-0000-0000-0000-000000000005');
select throws_ok($$ update public.place set type_key = 'kitchen' where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a place with children cannot change type');
reset role;

-- ------------------------------- 4. profiles: every assignment in reach

select tests.test_login_writer('10000000-0000-0000-0000-000000000006');
update public.profile set active = false where id = '10000000-0000-0000-0000-000000000005';
update public.profile set full_name = 'Teacher One' where id = '10000000-0000-0000-0000-000000000002';
reset role;
select ok((select active from public.profile where id = '10000000-0000-0000-0000-000000000005'),
  'region admin cannot deactivate the country admin, who also works in R1');
select is((select full_name from public.profile where id = '10000000-0000-0000-0000-000000000002'), 'Teacher One',
  'region admin edits a teacher whose assignments are all in R1');

-- ----------------------------------- 5. helper not callable through the API

select hasnt_function('public', 'user_assignment_places', 'user_assignment_places is out of the API schema');
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.profile
            where id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002')), 2,
  'chef still reads own profile and the teacher''s at S1');
reset role;

-- ------------------------------------------- 6. deleted places reach nothing

update public.place set deleted_at = now() where id = 'b0000000-0000-0000-0000-000000000001';
select tests.test_login('10000000-0000-0000-0000-000000000001');
select ok(not public.can('daily.view', 'b0000000-0000-0000-0000-000000000001'), 'chef of a deleted kitchen loses it');
select ok(not public.can('daily.view', 'd0000000-0000-0000-0000-000000000001'), 'and the schools it supplied');
select is((select count(*)::int from public.my_permissions), 0, 'and my_permissions is empty');
reset role;
update public.place set deleted_at = null where id = 'b0000000-0000-0000-0000-000000000001';

-- ------------------------------------------------- 7. valid time zones only

select throws_ok($$ update public.place set timezone = 'Africa/Nairob' where id = 'c0000000-0000-0000-0000-000000000001' $$,
  '22023', null, 'an unknown time zone is refused');
select lives_ok($$ update public.place set timezone = 'Africa/Kampala' where id = 'c0000000-0000-0000-0000-000000000001' $$,
  'a known time zone is accepted');

-- ---------------------------------------- 8. re-assigning after a removal

update public.assignment set deleted_at = now()
 where user_id = '10000000-0000-0000-0000-000000000002' and role_key = 'teacher';
select lives_ok($$ insert into public.assignment (user_id, role_key, place_id)
                   values ('10000000-0000-0000-0000-000000000002', 'teacher', 'd0000000-0000-0000-0000-000000000001') $$,
  'a removed assignment can be given again');
select throws_ok($$ insert into public.assignment (user_id, role_key, place_id)
                    values ('10000000-0000-0000-0000-000000000002', 'teacher', 'd0000000-0000-0000-0000-000000000001') $$,
  '23505', null, 'two live copies are still refused');

select tests.test_login('10000000-0000-0000-0000-000000000002');
select ok(public.can('daily.view', 'd0000000-0000-0000-0000-000000000001'), 'the re-given assignment reaches S1');
reset role;

select * from finish();
rollback;
