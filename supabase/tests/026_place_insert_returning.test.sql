-- T34: a place is created through sync_push by an admin at its parent, and by no one else
begin;
select plan(7);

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
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1');

insert into public.role (key, label) values ('head_chef', 'Head chef'), ('admin', 'Admin');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter');
insert into public.role_permission (role_key, permission)
select 'admin', p from unnest(array['daily.view','admin.users','admin.places','admin.items']) p;

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'radmin@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', 'admin',     'a0000000-0000-0000-0000-000000000001');

create function pg_temp.new_place(p_id uuid, p_type text, p_parent uuid, p_name text) returns text
language sql as $$
  select (public.sync_push(jsonb_build_array(jsonb_build_object(
    'mutation_id', gen_random_uuid(), 'table', 'place', 'op', 'upsert',
    'row', jsonb_build_object('id', p_id, 'type_key', p_type, 'parent_id', p_parent, 'name', p_name)))) -> 0 ->> 'status');
$$;
grant execute on function pg_temp.new_place(uuid, text, uuid, text) to authenticated;

-- ------------------------------------------------------------- writes

select tests.test_login('10000000-0000-0000-0000-000000000006');
select is(pg_temp.new_place('d0000000-0000-0000-0000-000000000001', 'school', 'a0000000-0000-0000-0000-000000000001', 'S1'),
  'applied', 'an admin at the region adds a school under it');
select is(pg_temp.new_place('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a'),
  'applied', 'and a class under that school');
select is((select count(*)::int from public.place where id in ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001')),
  2, 'both are readable afterwards');
select is(pg_temp.new_place('d0000000-0000-0000-0000-000000000002', 'school', 'a0000000-0000-0000-0000-000000000002', 'S2'),
  'rejected', 'the same admin cannot add one under another region');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.new_place('d0000000-0000-0000-0000-000000000003', 'school', 'a0000000-0000-0000-0000-000000000001', 'S3'),
  'rejected', 'a head chef cannot add a place');
reset role;

select is((select count(*)::int from public.place where id = 'd0000000-0000-0000-0000-000000000003'), 0, 'and nothing was written');
select is((select count(*)::int from public.place where id = 'd0000000-0000-0000-0000-000000000002'), 0, 'nor under the other region');

select * from finish();
rollback;
