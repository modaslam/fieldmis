begin;
select plan(8);

-- C1 > R1 > S1        C1 > R2 > S2
insert into public.place_type (key, label, parent_type_key, sort) values
  ('country', 'Country', null, 1), ('region', 'Region', 'country', 2), ('school', 'School', 'region', 3);
insert into public.place (id, type_key, parent_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'school', 'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('d0000000-0000-0000-0000-000000000002', 'school', 'a0000000-0000-0000-0000-000000000002', 'S2');

insert into public.role (key, label) values ('teacher', 'Teacher'), ('admin', 'Admin');
insert into public.role_permission (role_key, permission) values ('teacher', 'daily.view');
insert into public.role_permission (role_key, permission)
select 'admin', p from unnest(array['daily.view','daily.enter','daily.correct','stock.view','stock.adjust',
  'req.create','req.approve','invoice.manage','watch.view','admin.users','admin.places','admin.items']) p;

-- t1 teaches at S1, t2 at S2, both at S1 and S2; radmin = admin@R1, admin = admin@C1; spare has no assignment
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 't1@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 't2@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'both@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'radmin@test.invalid'),
  ('10000000-0000-0000-0000-000000000009', 'spare@test.invalid');
-- each profile insert writes one audit row with no place
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'teacher', 'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher', 'd0000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000003', 'teacher', 'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 'teacher', 'd0000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000005', 'admin',   'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', 'admin',   'a0000000-0000-0000-0000-000000000001');

create function pg_temp.profile_audit(p_user uuid) returns int language sql stable as $$
  select count(*)::int from public.audit_log where table_name = 'profile' and row_id = p_user;
$$;
grant execute on function pg_temp.profile_audit(uuid) to authenticated;

select tests.test_login('10000000-0000-0000-0000-000000000006');
select is(pg_temp.profile_audit('10000000-0000-0000-0000-000000000001'), 1,
  'region admin reads profile history of a user assigned only in R1');
select is(pg_temp.profile_audit('10000000-0000-0000-0000-000000000002'), 0,
  'region admin does not read profile history of a user in R2');
select is(pg_temp.profile_audit('10000000-0000-0000-0000-000000000003'), 0,
  'region admin does not read profile history of a user also assigned in R2');
select is(pg_temp.profile_audit('10000000-0000-0000-0000-000000000009'), 0,
  'region admin does not read profile history of a user with no assignment');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.audit_log where table_name = 'profile'), 6,
  'country admin reads every profile history');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.audit_log where table_name = 'profile'), 1,
  'a teacher reads only their own profile history');
select is(pg_temp.profile_audit('10000000-0000-0000-0000-000000000001'), 1, 'that row is their own');
reset role;

-- editing follows the same rule as reading the history
select tests.test_login_writer('10000000-0000-0000-0000-000000000006');
update public.profile set full_name = 'edited'
 where id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003');
reset role;
select is((select array_agg(split_part(email, '@', 1) order by email) from auth.users u
             join public.profile p on p.id = u.id where p.full_name = 'edited'),
  array['t1'], 'region admin edits t1 but not a user also assigned in R2');

select * from finish();
rollback;
