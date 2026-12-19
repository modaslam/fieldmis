begin;
select plan(15);

-- ------------------------------------------------------------- fixtures

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

-- C1 > R1 > K1, S1, S3       K1 supplies S1; S3 not supplied yet
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('d0000000-0000-0000-0000-000000000003', 'school',  'a0000000-0000-0000-0000-000000000001', 'S3');

insert into public.place_link (id, kind, from_place_id, to_place_id, valid_from) values
  ('f1000000-0000-0000-0000-000000000001', 'supplies',
   'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', current_date - 10);
insert into public.calendar_exception (id, place_id, day, kind, deleted_at) values
  ('f0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', current_date + 6, 'closed', now());

insert into public.role (key, label) values ('head_chef', 'Head chef');
insert into public.role_permission (role_key, permission) values ('head_chef', 'daily.view');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001');

create table public.scratch_tx (
  id       uuid primary key,
  place_id uuid not null references public.place (id),
  day      date not null
);
select public.add_sync_columns('public.scratch_tx');
alter table public.scratch_tx enable row level security;
create policy scratch_tx_read on public.scratch_tx for select to authenticated using (public.can(null, place_id));
grant select on public.scratch_tx to authenticated;
select public.sync_register('public.scratch_tx', 'transaction', 'place_id', null, 'day');
insert into public.scratch_tx (id, place_id, day) values
  ('f2000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', current_date - 10),
  ('f2000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', current_date - 100);

create function pg_temp.keys(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg(k::uuid order by k), '{}') from jsonb_object_keys(j) k;
$$;
grant execute on function pg_temp.keys(jsonb) to authenticated;

-- ------------------------------------------------------------- sync_ids

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.keys(public.sync_ids('place')),
  array['a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
        'c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001']::uuid[],
  'chef may keep K1 and S1, and R1 and C1 above K1');
select is(pg_temp.keys(public.sync_ids('calendar_exception')), array['f0000000-0000-0000-0000-000000000002']::uuid[],
  'soft-deleted rows are listed');
select is(pg_temp.keys(public.sync_ids('scratch_tx')), array['f2000000-0000-0000-0000-000000000001']::uuid[],
  'transaction table: only the last 60 days');
select is(public.sync_ids('place') -> 'b0000000-0000-0000-0000-000000000001', '1'::jsonb,
  'each id comes with its version');
select throws_ok($$ select public.sync_ids('audit_log') $$, '22023', null, 'an unregistered table is refused');
reset role;

-- reach changes: K1 stops supplying S1 and starts supplying S3
update public.place_link set valid_to = current_date - 1 where id = 'f1000000-0000-0000-0000-000000000001';
insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003', current_date);

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.keys(public.sync_ids('place')),
  array['a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
        'c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003']::uuid[],
  'after the change chef may keep K1 and S3 (and R1, C1 above), no longer S1');

-- ------------------------------------------------------------ sync_rows

select is(jsonb_array_length(public.sync_rows('place', array['d0000000-0000-0000-0000-000000000003']::uuid[])), 1,
  'chef fetches S3, newly in reach');
select is(public.sync_rows('place', array['d0000000-0000-0000-0000-000000000003']::uuid[]) -> 0 ->> 'name', 'S3',
  'the fetched row is whole');
select is(public.sync_rows('place', array['d0000000-0000-0000-0000-000000000001']::uuid[]), '[]'::jsonb,
  'chef cannot fetch S1, out of reach');
select is(public.sync_rows('scratch_tx', array['f2000000-0000-0000-0000-000000000002']::uuid[]), '[]'::jsonb,
  'rows outside the 60-day window are not fetched');
select throws_ok($$ select public.sync_rows('place', array(select gen_random_uuid() from generate_series(1, 5001))) $$,
  '22023', null, 'more than 5000 ids is refused');
reset role;

-- ------------------------------------------------------------ refusals

select tests.test_login('10000000-0000-0000-0000-000000000004');
select is(public.sync_ids('place'), '{}'::jsonb, 'a user with no assignment may keep nothing');
reset role;

select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.sync_ids('place') $$, '42501', null, 'not signed in: sync_ids refused');
select throws_ok($$ select public.sync_rows('place', '{}') $$, '42501', null, 'not signed in: sync_rows refused');

set local role anon;
select throws_ok($$ select public.sync_ids('place') $$, '42501', null, 'anon cannot call sync_ids');
reset role;

select * from finish();
rollback;
