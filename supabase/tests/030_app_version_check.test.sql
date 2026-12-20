begin;
select plan(19);

-- ------------------------------------------------------------- version_below

select ok(public.version_below('1.0.0', '1.0.1'), '1.0.0 is below 1.0.1');
select ok(public.version_below('0.9', '1'), '0.9 is below 1');
select ok(public.version_below('1.9.9', '1.10.0'), 'parts compare as numbers: 1.9.9 is below 1.10.0');
select ok(not public.version_below('1.10.0', '1.9.9'), '1.10.0 is not below 1.9.9');
select ok(not public.version_below('1.2', '1.2.0'), 'a missing part counts as 0: 1.2 equals 1.2.0');
select ok(not public.version_below('1.2.0', '1.2.0'), 'equal is not below');
select ok(not public.version_below('2.0.0-beta', '2.0.0'), 'a suffix after the digits is ignored');

-- ------------------------------------------------------------- fixtures

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('kitchen', 'Kitchen', 'country', true,  true,  false, 2);
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'c0000000-0000-0000-0000-000000000001', 'K1');
insert into public.role (key, label) values ('place_admin', 'Place admin');
insert into public.role_permission (role_key, permission) values ('place_admin', 'daily.view'), ('place_admin', 'admin.places');
insert into auth.users (id, email) values ('10000000-0000-0000-0000-000000000001', 'admin@test.invalid');
insert into public.profile (id, full_name) values ('10000000-0000-0000-0000-000000000001', 'admin');
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'place_admin', 'c0000000-0000-0000-0000-000000000001');

-- One calendar exception per push; m(n) is mutation n, writing row n.
create function pg_temp.m(n int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'mutation_id', format('20000000-0000-0000-0000-%s', lpad(n::text, 12, '0')),
    'table', 'calendar_exception', 'op', 'upsert', 'base_version', null,
    'row', jsonb_build_object(
      'id', format('f0000000-0000-0000-0000-%s', lpad(n::text, 12, '0')),
      'place_id', 'b0000000-0000-0000-0000-000000000001',
      'day', (date '2027-01-04' + n)::text, 'kind', 'closed')))
$$;
grant execute on function pg_temp.m(int) to authenticated;

select ok(not has_function_privilege('anon', 'public.sync_push(jsonb, text)', 'execute'),
  'anon cannot call the version-aware sync_push');
select ok(has_function_privilege('authenticated', 'public.sync_push(jsonb, text)', 'execute'),
  'a signed-in user can call the version-aware sync_push');

-- ------------------------------------------------------------- no minimum set

select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(public.sync_push(pg_temp.m(1), '0.0.1') - 'results',
  '{"update_required": false, "min_version": null}'::jsonb,
  'with no minimum set, any version may carry on');

-- ------------------------------------------------------------- minimum 1.2.0

reset role;
insert into public.app_setting (key, value) values ('min_app_version', '"1.2.0"');
select tests.test_login('10000000-0000-0000-0000-000000000001');

create temp table answer as select public.sync_push(pg_temp.m(2), '1.1.9') a;
select is((select a - 'results' from answer),
  '{"update_required": true, "min_version": "1.2.0"}'::jsonb,
  'below the minimum the answer says update required, with the minimum');
select is((select a -> 'results' -> 0 ->> 'status' from answer), 'applied',
  'below the minimum the entries are still applied, so an outdated app can send what it holds');

select is(public.sync_push(pg_temp.m(3), '1.2.0') -> 'update_required', 'false'::jsonb,
  'at the minimum no update is required');
select is(public.sync_push(pg_temp.m(4), '1.10.0') -> 'update_required', 'false'::jsonb,
  'above the minimum no update is required');
select is(public.sync_push(pg_temp.m(5), null) -> 'update_required', 'false'::jsonb,
  'no version sent: no minimum applies');

select is(jsonb_typeof(public.sync_push(pg_temp.m(6))), 'array',
  'the one-argument sync_push answers as before, for app versions from before the check');
select is(public.sync_push(pg_temp.m(6), '1.0.0') -> 'results' -> 0 ->> 'status', 'applied',
  'a mutation sent twice through either form is applied once and answered the same');

reset role;
select is((select count(*)::int from public.calendar_exception where note is null
            and place_id = 'b0000000-0000-0000-0000-000000000001'), 6,
  'every pushed row reached the table, below the minimum or not');

-- the user with no assignment cannot read app_setting: they get no minimum,
-- and every mutation is refused by sync_push as before
insert into auth.users (id, email) values ('10000000-0000-0000-0000-000000000009', 'nobody@test.invalid');
select tests.test_login('10000000-0000-0000-0000-000000000009');
select is(public.sync_push(pg_temp.m(7), '0.0.1') -> 'results' -> 0 ->> 'status', 'rejected',
  'a user with no assignment is still refused, version or not');

select * from finish();
rollback;
