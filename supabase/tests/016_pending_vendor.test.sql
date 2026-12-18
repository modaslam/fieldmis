-- T19 pending vendors: a chef may add a vendor that waits for review, and
-- nothing more than that.
begin;
select plan(11);

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3);

-- C1 > R1 > K1 ;  C1 > R2 > K2
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2');

insert into public.role (key, label) values ('t_chef', 'Chef'), ('t_viewer', 'Viewer'), ('t_admin', 'Admin');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'), ('t_chef', 'stock.view'),
  ('t_viewer', 'daily.view'), ('t_viewer', 'stock.view'),
  ('t_admin', 'admin.items');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'viewer@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'admin@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',   'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_viewer', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_admin',  'c0000000-0000-0000-0000-000000000001');

create function pg_temp.push(p_row jsonb)
returns text
language plpgsql as $$
declare
  v_base int;
begin
  select version into v_base from public.vendor where id = (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', 'vendor', 'op', 'upsert',
            'base_version', v_base, 'row', p_row))) -> 0) ->> 'status';
end;
$$;

-- ------------------------------------------------------------- the chef adds one

select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000001",
    "place_id": "a0000000-0000-0000-0000-000000000001", "name": "Corner Shop", "active": false}'),
  'applied', 'a chef adds a pending vendor at the region above their kitchen');
select is((select active from public.vendor where id = '90000000-0000-0000-0000-000000000001'),
  false, 'and reads it back, not active');

select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000002",
    "place_id": "a0000000-0000-0000-0000-000000000001", "name": "Default Active"}'),
  'rejected', 'a vendor sent without active (the column defaults to true) is refused');

select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000003",
    "place_id": "a0000000-0000-0000-0000-000000000001", "name": "Live", "active": true}'),
  'rejected', 'a chef cannot add an active vendor');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000004",
    "place_id": "a0000000-0000-0000-0000-000000000001", "name": "With phone", "active": false, "phone": "1"}'),
  'rejected', 'a chef cannot add a vendor with a phone number');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000005",
    "place_id": "a0000000-0000-0000-0000-000000000002", "name": "Other region", "active": false}'),
  'rejected', 'a chef cannot add a vendor at a region that does not hold their kitchen');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000006",
    "place_id": "b0000000-0000-0000-0000-000000000001", "name": "At the kitchen", "active": false}'),
  'rejected', 'a vendor at the kitchen itself is refused (a place that holds stock)');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000001", "active": true}'),
  'rejected', 'a chef cannot approve their own vendor');

-- ------------------------------------------------------------- others

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000007",
    "place_id": "a0000000-0000-0000-0000-000000000001", "name": "Viewer", "active": false}'),
  'rejected', 'a user without daily.enter cannot add one');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is(pg_temp.push('{"id": "90000000-0000-0000-0000-000000000001", "active": true}'),
  'applied', 'an admin approves it');
select ok(exists (select 1 from public.audit_log where table_name = 'vendor'
                   and row_id = '90000000-0000-0000-0000-000000000001' and action = 'insert'),
  'the insert is in the audit log');

select * from finish();
rollback;
