begin;
select plan(7);

insert into public.place_type (key, label) values ('country', 'Country');
insert into public.place (id, type_key, name) values
  ('c0000000-0000-0000-0000-000000000001', 'country', 'C1');
insert into public.role (key, label) values ('admin', 'Admin'), ('teacher', 'Teacher');
insert into public.role_permission (role_key, permission) values
  ('admin', 'admin.places'), ('teacher', 'daily.view');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'admin',   'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher', 'c0000000-0000-0000-0000-000000000001');
insert into public.app_setting (key, value) values ('correction_window_days', '3');

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.app_setting), 1, 'admin reads settings');
update public.app_setting set value = '5' where key = 'correction_window_days';
select is((select value from public.app_setting where key = 'correction_window_days'), '5'::jsonb,
  'admin updates a setting');
insert into public.app_setting (key, value) values ('languages', '["en"]');
select is((select count(*)::int from public.app_setting), 2, 'admin inserts a setting');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.app_setting), 2, 'teacher reads settings');
select throws_ok(
  $$insert into public.app_setting (key, value) values ('x', '1')$$,
  '42501', null, 'teacher cannot insert');
update public.app_setting set value = '9' where key = 'correction_window_days';
reset role;
select is((select value from public.app_setting where key = 'correction_window_days'), '5'::jsonb,
  'teacher update changes nothing');

select tests.test_login('10000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.app_setting), 0, 'user with no assignment reads nothing');
reset role;

select * from finish();
rollback;
