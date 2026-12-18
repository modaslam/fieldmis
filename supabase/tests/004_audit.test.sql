begin;
select plan(28);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres. Each write below also writes audit rows; the checks
-- filter by row id so they do not depend on fixture noise.

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1');

insert into public.role (key, label) values
  ('head_chef', 'Head chef'), ('teacher', 'Teacher'), ('admin', 'Admin');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter'),
  ('teacher', 'daily.view'),
  ('admin', 'daily.view'), ('admin', 'admin.users'), ('admin', 'admin.places');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'admin@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';

insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher',   'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 'admin',     'c0000000-0000-0000-0000-000000000001');

-- ------------------------------------------------- insert, update, delete
-- Writes made as the admin (claims set, role left as postgres so row-level
-- security does not get in the way of the fixture).

select set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-0000-0000-000000000005', 'role', 'authenticated')::text, true);

insert into public.place (id, type_key, parent_id, name)
values ('b0000000-0000-0000-0000-0000000000f1', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K9');

select is((select count(*)::int from public.audit_log
            where table_name = 'place' and row_id = 'b0000000-0000-0000-0000-0000000000f1'),
  1, 'insert writes one audit row');
select results_eq(
  $$select action, old_row is null, new_row ->> 'name', actor_id, place_id
      from public.audit_log where row_id = 'b0000000-0000-0000-0000-0000000000f1'$$,
  $$values ('insert'::text, true, 'K9'::text, '10000000-0000-0000-0000-000000000005'::uuid,
            'b0000000-0000-0000-0000-0000000000f1'::uuid)$$,
  'insert row: action, no old, new name, actor, place');

update public.place set name = 'K9b' where id = 'b0000000-0000-0000-0000-0000000000f1';
select is((select count(*)::int from public.audit_log
            where row_id = 'b0000000-0000-0000-0000-0000000000f1'),
  2, 'update writes one more audit row');
select results_eq(
  $$select action, old_row ->> 'name', new_row ->> 'name', (old_row ->> 'version')::int, (new_row ->> 'version')::int
      from public.audit_log where row_id = 'b0000000-0000-0000-0000-0000000000f1' and action = 'update'$$,
  $$values ('update'::text, 'K9'::text, 'K9b'::text, 1, 2)$$,
  'update row: old and new name and version');

update public.place set deleted_at = now() where id = 'b0000000-0000-0000-0000-0000000000f1';
select is((select count(*)::int from public.audit_log
            where row_id = 'b0000000-0000-0000-0000-0000000000f1'),
  3, 'soft delete writes one more audit row');
select results_eq(
  $$select action, old_row ->> 'deleted_at' is null, new_row ->> 'deleted_at' is not null
      from public.audit_log where row_id = 'b0000000-0000-0000-0000-0000000000f1' and action = 'delete'$$,
  $$values ('delete'::text, true, true)$$,
  'soft delete row: action delete, deleted_at null then set');

-- hard delete (a row that has no children)
insert into public.calendar_exception (id, place_id, day, kind)
values ('f0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', current_date + 9, 'closed');
delete from public.calendar_exception where id = 'f0000000-0000-0000-0000-000000000001';
select results_eq(
  $$select action, old_row is not null, new_row is null, place_id
      from public.audit_log where row_id = 'f0000000-0000-0000-0000-000000000001' and action = 'delete'$$,
  $$values ('delete'::text, true, true, 'a0000000-0000-0000-0000-000000000001'::uuid)$$,
  'hard delete row: old kept, no new, place from place_id');

-- ----------------------------------------------------------- reason, mutation
select is((select reason from public.audit_log
            where row_id = 'b0000000-0000-0000-0000-0000000000f1' and action = 'update'),
  null, 'reason is null when nothing set it');

select set_config('app.reason', 'fixed a typo', true);
select set_config('app.mutation_id', '90000000-0000-0000-0000-000000000001', true);
update public.place set name = 'K9c' where id = 'b0000000-0000-0000-0000-0000000000f1';
select results_eq(
  $$select reason, mutation_id from public.audit_log
     where row_id = 'b0000000-0000-0000-0000-0000000000f1' and new_row ->> 'name' = 'K9c'$$,
  $$values ('fixed a typo'::text, '90000000-0000-0000-0000-000000000001'::uuid)$$,
  'reason and mutation id are captured when set');
select set_config('app.reason', '', true);
select set_config('app.mutation_id', '', true);

-- --------------------------------------------------------- place lookup
select is(public.audit_place_id('place', '{"id":"b0000000-0000-0000-0000-000000000001"}'),
  'b0000000-0000-0000-0000-000000000001'::uuid, 'lookup: place uses its own id');
select is(public.audit_place_id('place_link',
    '{"from_place_id":"b0000000-0000-0000-0000-000000000001","to_place_id":"d0000000-0000-0000-0000-000000000001"}'),
  'b0000000-0000-0000-0000-000000000001'::uuid, 'lookup: place_link uses the kitchen side');
select is(public.audit_place_id('assignment', '{"place_id":"d0000000-0000-0000-0000-000000000001"}'),
  'd0000000-0000-0000-0000-000000000001'::uuid, 'lookup: other tables use place_id');
select is(public.audit_place_id('profile', '{"id":"10000000-0000-0000-0000-000000000001"}'),
  null, 'lookup: profile has no place');

-- every table marked A so far has the trigger
select is((select count(*)::int from pg_trigger
            where tgname = 'audit_row' and not tgisinternal
              and tgrelid::regclass::text in ('place', 'place_link', 'place_target',
                    'calendar_exception', 'profile', 'assignment')),
  6, 'audit trigger is on all six audited tables');

-- fixture rows: an assignment audit row and a profile audit row exist
select ok(exists (select 1 from public.audit_log where table_name = 'assignment'
                    and place_id = 'b0000000-0000-0000-0000-000000000001'),
  'assignment inserts are audited with their place');
select ok(exists (select 1 from public.audit_log where table_name = 'profile' and place_id is null),
  'profile inserts are audited with no place');

-- --------------------------------------------------------- insert-only
select throws_ok($$update public.audit_log set reason = 'x'$$, '42501', null,
  'even the owner cannot update audit rows');
select throws_ok($$delete from public.audit_log$$, '42501', null,
  'even the owner cannot delete audit rows');
select throws_ok($$truncate public.audit_log$$, '42501', null,
  'even the owner cannot truncate audit rows');

-- ------------------------------------------------------------- chef@K1
select tests.test_login('10000000-0000-0000-0000-000000000001');
select ok((select count(*) from public.audit_log where place_id = 'b0000000-0000-0000-0000-000000000001') > 0,
  'chef reads audit rows of K1');
select is((select count(*)::int from public.audit_log where place_id = 'b0000000-0000-0000-0000-000000000002'),
  0, 'chef does not read audit rows of K2');
select is((select count(*)::int from public.audit_log
            where place_id is null and row_id is distinct from '10000000-0000-0000-0000-000000000001'),
  0, 'chef reads no audit rows with no place except their own profile''s');
select throws_ok($$update public.audit_log set reason = 'x'$$, '42501', null,
  'chef cannot update audit rows');
select throws_ok($$delete from public.audit_log$$, '42501', null,
  'chef cannot delete audit rows');
select throws_ok(
  $$insert into public.audit_log (table_name, action) values ('place', 'insert')$$,
  '42501', null, 'chef cannot insert audit rows');
reset role;

-- ----------------------------------------------------------- teacher@S1
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.audit_log where place_id = 'b0000000-0000-0000-0000-000000000001'),
  0, 'teacher does not read audit rows of kitchen K1');
reset role;

-- ----------------------------------------------------------- admin@C1
select tests.test_login('10000000-0000-0000-0000-000000000005');
select ok((select count(*) from public.audit_log where place_id is null) > 0,
  'admin with admin.users reads rows with no place');
reset role;

-- --------------------------------------------------------------- anon
set local role anon;
select throws_ok($$select count(*) from public.audit_log$$, '42501', null, 'anon cannot read audit rows');
reset role;

select * from finish();
rollback;
