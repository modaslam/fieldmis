begin;
select plan(7);

-- C1 > R1 > K1
insert into public.place_type (key, label, parent_type_key, sort) values
  ('country', 'Country', null, 1), ('region', 'Region', 'country', 2), ('kitchen', 'Kitchen', 'region', 3);
insert into public.place (id, type_key, parent_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1');

insert into public.role (key, label) values ('clerk', 'Clerk'), ('storekeeper', 'Storekeeper');
insert into public.role_permission (role_key, permission) values
  ('clerk', 'daily.view'), ('storekeeper', 'daily.view'), ('storekeeper', 'stock.view');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'clerk@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'store@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'clerk',       'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'storekeeper', 'b0000000-0000-0000-0000-000000000001');

-- Two scratch audited tables at K1: one gated by stock.view (as stock tables
-- will be), one not listed in audit_read_permission at all.
create table public.scratch_stock (id uuid primary key default gen_random_uuid(), place_id uuid not null);
create table public.scratch_unlisted (id uuid primary key default gen_random_uuid(), place_id uuid not null);
select public.add_audit('public.scratch_stock');
select public.add_audit('public.scratch_unlisted');
insert into public.scratch_stock (place_id) values ('b0000000-0000-0000-0000-000000000001');
insert into public.scratch_unlisted (place_id) values ('b0000000-0000-0000-0000-000000000001');

select is(public.audit_read_permission('place'), null, 'place history needs no particular permission');
select is(public.audit_read_permission('scratch_unlisted'), 'unlisted',
  'a table missing from the lookup gets a permission nobody holds');

-- what a later stock task adds to the lookup, done here for the scratch table
create or replace function public.audit_read_permission(p_table text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_table in ('place', 'place_link', 'place_target', 'calendar_exception', 'assignment', 'profile') then null
    when p_table = 'scratch_stock' then 'stock.view'
    else 'unlisted' end;
$$;
create or replace function pg_temp.audit_count(p_table text) returns int language sql stable as $$
  select count(*)::int from public.audit_log where table_name = p_table;
$$;
grant execute on function pg_temp.audit_count(text) to authenticated;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.audit_count('scratch_unlisted'), 0, 'nobody reads history of a table missing from the lookup');
select ok(pg_temp.audit_count('place') > 0, 'clerk still reads place history at K1');
select is(pg_temp.audit_count('scratch_stock'), 0, 'clerk without stock.view reads no stock history');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(pg_temp.audit_count('scratch_unlisted'), 0, 'not even with more permissions');
select is(pg_temp.audit_count('scratch_stock'), 1, 'storekeeper with stock.view reads stock history');
reset role;

select * from finish();
rollback;
