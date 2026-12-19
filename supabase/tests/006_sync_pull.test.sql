begin;
select plan(31);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

-- C1 > R1 > K1, S1 (S1a)     K1 supplies S1
-- C1 > R2 > K2, S2           K2 supplies S2
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region',  'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2'),
  ('d0000000-0000-0000-0000-000000000002', 'school',  'a0000000-0000-0000-0000-000000000002', 'S2');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a');

insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', current_date - 10),
  ('supplies', 'b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', current_date - 10);

-- one live and one soft-deleted exception at K1, one at K2
insert into public.calendar_exception (id, place_id, day, kind, deleted_at) values
  ('f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', current_date + 5, 'closed', null),
  ('f0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', current_date + 6, 'closed', now()),
  ('f0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', current_date + 5, 'closed', null);

insert into public.role (key, label) values ('head_chef', 'Head chef'), ('teacher', 'Teacher');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter'), ('teacher', 'daily.view');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'teacher',   'd0000000-0000-0000-0000-000000000001');

-- A scratch transaction table, to prove the 60-day window.
create table public.scratch_tx (
  id       uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.place (id),
  day      date not null
);
select public.add_sync_columns('public.scratch_tx');
alter table public.scratch_tx enable row level security;
create policy scratch_tx_read on public.scratch_tx for select to authenticated using (public.can(null, place_id));
grant select on public.scratch_tx to authenticated;
select public.sync_register('public.scratch_tx', 'transaction', 'place_id', null, 'day');
insert into public.scratch_tx (place_id, day) values
  ('b0000000-0000-0000-0000-000000000001', current_date - 10),
  ('b0000000-0000-0000-0000-000000000001', current_date - 100),
  ('b0000000-0000-0000-0000-000000000002', current_date - 10);

-- Every fixture row was written in this transaction, so all share one
-- updated_at (now()). Move them an hour back, so a later write is newer.
-- Paging below still has to cope with the shared timestamp.
do $$
declare t text;
begin
  foreach t in array array['place', 'place_link', 'calendar_exception', 'profile', 'assignment', 'scratch_tx'] loop
    execute format('alter table public.%I disable trigger touch_row', t);
    execute format($u$update public.%I set updated_at = now() - interval '1 hour'$u$, t);
    execute format('alter table public.%I enable trigger touch_row', t);
  end loop;
end $$;

create temp table pulls (name text primary key, result jsonb);
grant all on pulls to authenticated;

create function pg_temp.ids(p jsonb, p_table text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(r ->> 'id' order by r ->> 'id'), '{}')
    from jsonb_array_elements(p -> 'tables' -> p_table -> 'rows') r;
$$;

-- --------------------------------------------------------------- reach

select tests.test_login('10000000-0000-0000-0000-000000000001');
insert into pulls values ('chef1', public.sync_pull('{}'));
reset role;

select is(pg_temp.ids((select result from pulls where name = 'chef1'), 'place'),
  array['a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
        'c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
        'e0000000-0000-0000-0000-000000000001'],
  'chef pulls K1, S1 and S1a, and R1 and C1 above K1, and no other place');
select is(cardinality(pg_temp.ids((select result from pulls where name = 'chef1'), 'place_link')), 1,
  'chef pulls only the K1 link');
select is(pg_temp.ids((select result from pulls where name = 'chef1'), 'calendar_exception'),
  array['f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002'],
  'chef pulls K1 exceptions, including the soft-deleted one, not K2''s');
select ok(exists (select 1 from jsonb_array_elements(
                (select result from pulls where name = 'chef1') -> 'tables' -> 'calendar_exception' -> 'rows') r
              where r ->> 'id' = 'f0000000-0000-0000-0000-000000000002' and r ->> 'deleted_at' is not null),
  'the soft-deleted row carries its deleted_at');
select is(cardinality(pg_temp.ids((select result from pulls where name = 'chef1'), 'assignment')), 2,
  'chef pulls own assignment and the teacher''s at S1, which K1 supplies');
select is(cardinality(pg_temp.ids((select result from pulls where name = 'chef1'), 'scratch_tx')), 1,
  'transaction table: only the K1 row from the last 60 days');
select is((select result from pulls where name = 'chef1') -> 'more', 'false'::jsonb, 'nothing more to pull');

select tests.test_login('10000000-0000-0000-0000-000000000002');
insert into pulls values ('teacher', public.sync_pull('{}'));
reset role;
select is(pg_temp.ids((select result from pulls where name = 'teacher'), 'place'),
  array['a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
        'd0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001'],
  'teacher pulls S1 and S1a, and R1 and C1 above S1, and no other place');
select is(cardinality(pg_temp.ids((select result from pulls where name = 'teacher'), 'calendar_exception')), 0,
  'teacher pulls no kitchen exceptions');

select tests.test_login('10000000-0000-0000-0000-000000000004');
insert into pulls values ('nobody', public.sync_pull('{}'));
reset role;
select is((select result from pulls where name = 'nobody') -> 'tables', '{}'::jsonb,
  'a user with no assignment pulls nothing');

-- ------------------------------------------------------------- cursors

-- cursors from the first pull
create temp table cur as
select jsonb_object_agg(k, v -> 'cursor') c
  from jsonb_each((select result from pulls where name = 'chef1') -> 'tables') e(k, v);
grant all on cur to authenticated;

select tests.test_login('10000000-0000-0000-0000-000000000001');
insert into pulls values ('chef2', public.sync_pull((select c from cur)));
reset role;
select is((select sum(jsonb_array_length(v -> 'rows'))::int
             from jsonb_each((select result from pulls where name = 'chef2') -> 'tables') e(k, v)), 0,
  'pulling again with the cursors returns nothing');
select is((select result from pulls where name = 'chef2') -> 'tables' -> 'place' -> 'cursor',
          (select c -> 'place' from cur),
  'an empty pull keeps the cursor');

-- a change on the server after the cursor
update public.place set name = 'S1 renamed' where id = 'd0000000-0000-0000-0000-000000000001';
update public.place set name = 'K2 renamed' where id = 'b0000000-0000-0000-0000-000000000002';

select tests.test_login('10000000-0000-0000-0000-000000000001');
insert into pulls values ('chef3', public.sync_pull((select c from cur)));
reset role;
select is(pg_temp.ids((select result from pulls where name = 'chef3'), 'place'),
  array['d0000000-0000-0000-0000-000000000001'],
  'after the cursor only the changed row comes, and not the changed row out of reach');
select is((select result from pulls where name = 'chef3') -> 'tables' -> 'place' -> 'rows' -> 0 ->> 'name',
  'S1 renamed', 'the changed row carries the new value');
select is(pg_temp.ids((select result from pulls where name = 'chef3'), 'place_link'), '{}'::text[],
  'unchanged tables return nothing');

-- -------------------------------------------------------------- the cap
-- Chef reads R1, K1, C1 and S1a (all an hour back, same updated_at, so by id) and S1 (now).
-- With a cap of 1 it takes five calls.

select tests.test_login('10000000-0000-0000-0000-000000000001');
insert into pulls values ('cap1', public.sync_pull('{}', 1));
insert into pulls values ('cap2', public.sync_pull(
  jsonb_build_object('place', (select result from pulls where name = 'cap1') -> 'tables' -> 'place' -> 'cursor'), 1));
insert into pulls values ('cap3', public.sync_pull(
  jsonb_build_object('place', (select result from pulls where name = 'cap2') -> 'tables' -> 'place' -> 'cursor'), 1));
insert into pulls values ('cap4', public.sync_pull(
  jsonb_build_object('place', (select result from pulls where name = 'cap3') -> 'tables' -> 'place' -> 'cursor'), 1));
insert into pulls values ('cap5', public.sync_pull(
  jsonb_build_object('place', (select result from pulls where name = 'cap4') -> 'tables' -> 'place' -> 'cursor'), 1));
reset role;

select is(pg_temp.ids((select result from pulls where name = 'cap1'), 'place'),
  array['a0000000-0000-0000-0000-000000000001'], 'a call returns at most the cap per table');
select is((select result from pulls where name = 'cap1') -> 'tables' -> 'place' -> 'more', 'true'::jsonb,
  'the table says there is more');
select is((select result from pulls where name = 'cap1') -> 'more', 'true'::jsonb, 'the call says there is more');
select is(pg_temp.ids((select result from pulls where name = 'cap2'), 'place'),
  array['b0000000-0000-0000-0000-000000000001'],
  'the next page has the row sharing the previous row''s updated_at');
select is(pg_temp.ids((select result from pulls where name = 'cap3'), 'place'),
  array['c0000000-0000-0000-0000-000000000001'], 'the third page has the next row of the same time');
select is(pg_temp.ids((select result from pulls where name = 'cap4'), 'place'),
  array['e0000000-0000-0000-0000-000000000001'], 'the fourth page has the last of the same time');
select is(pg_temp.ids((select result from pulls where name = 'cap5'), 'place'),
  array['d0000000-0000-0000-0000-000000000001'], 'the fifth page has the newer row');
select is((select result from pulls where name = 'cap5') -> 'tables' -> 'place' -> 'more', 'false'::jsonb,
  'and the place table is done');
select is(
  (select count(distinct id)::int from (
     select unnest(pg_temp.ids((select result from pulls where name = n), 'place')) id
       from unnest(array['cap1', 'cap2', 'cap3', 'cap4', 'cap5']) n) x),
  5, 'the pages together hold each readable place once');

-- -------------------------------------------------------------- horizon

-- a row stamped after the call begins waits for the next call
alter table public.place disable trigger touch_row;
update public.place set updated_at = clock_timestamp() + interval '1 hour'
 where id = 'e0000000-0000-0000-0000-000000000001';
alter table public.place enable trigger touch_row;
select tests.test_login('10000000-0000-0000-0000-000000000001');
insert into pulls values ('future', public.sync_pull('{}'));
reset role;
select is(pg_temp.ids((select result from pulls where name = 'future'), 'place'),
  array['a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
        'c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001'],
  'a row stamped after the call began is held back');
select hasnt_function('public', 'sync_horizon', 'the horizon helper is not in the API schema');

-- ------------------------------------------------------------- refusals

select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.sync_pull('{}') $$, '42501', null, 'not signed in: refused');

select tests.test_login('10000000-0000-0000-0000-000000000001');
select throws_ok($$ select public.sync_pull('{}', 0) $$, '22023', null, 'a cap below 1 is refused');
select ok((select count(*) from public.sync_table) >= 7, 'chef reads the registry');
select throws_ok($$ insert into public.sync_table (table_name, kind) values ('x', 'reference') $$,
  '42501', null, 'chef cannot write the registry');
reset role;

set local role anon;
select throws_ok($$ select public.sync_pull('{}') $$, '42501', null, 'anon cannot call sync_pull');
reset role;

select * from finish();
rollback;
