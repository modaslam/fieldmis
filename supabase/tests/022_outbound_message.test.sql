-- T30 outbound_message: who reads it, and that nobody but the server writes it.
begin;
select plan(10);
-- ------------------------------------------------------------- fixtures
insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3);
insert into public.place (id, type_key, parent_id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2');
insert into public.role (key, label) values ('t_chef', 'Chef'), ('t_approver', 'Approver');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'req.create'), ('t_chef', 'stock.view'),
  ('t_approver', 'req.approve');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'approver@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'approver2@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',     'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000004', 't_approver', 'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 't_approver', 'b0000000-0000-0000-0000-000000000002');
insert into public.item_category (id, key, label) values
  ('e2000000-0000-0000-0000-000000000001', 'veggies', 'Veggies');
insert into public.requisition (id, place_id, category_id, period_start, period_end, status) values
  ('20000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
   'e2000000-0000-0000-0000-000000000001', current_date, current_date + 6, 'approved');
insert into public.outbound_message (id, kind, to_address, subject, ref_id, status, sent_at) values
  ('90000000-0000-0000-0000-000000000001', 'requisition_email', 'vendor@test.invalid', 'Order',
   '20000000-0000-0000-0000-000000000001', 'sent', now());
-- ------------------------------------------------------------- shape
select throws_ok(
  $$ insert into public.outbound_message (kind, to_address, subject) values ('other', 'a@b.c', 's') $$,
  '23514', null, 'only the requisition email kind exists');
select throws_ok(
  $$ insert into public.outbound_message (kind, to_address, subject, status) values ('requisition_email', 'a@b.c', 's', 'done') $$,
  '23514', null, 'status is queued, sent or failed');
with i as (
  insert into public.outbound_message (kind, to_address, subject) values ('requisition_email', 'a@b.c', 's')
  returning status)
select is((select status from i), 'queued', 'a new message starts queued');
-- ------------------------------------------------------------- who reads
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.outbound_message where id = '90000000-0000-0000-0000-000000000001'),
  1, 'the approver at the country reads the message');
select throws_ok(
  $$ insert into public.outbound_message (kind, to_address, subject) values ('requisition_email', 'x@y.z', 's') $$,
  '42501', null, 'the approver cannot insert directly');
select throws_ok(
  $$ update public.outbound_message set status = 'failed' $$,
  '42501', null, 'the approver cannot update directly');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.outbound_message where id = '90000000-0000-0000-0000-000000000001'),
  0, 'an approver of another kitchen does not read it');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.outbound_message), 0, 'the chef (req.create only) reads none');
select throws_ok(
  $$ delete from public.outbound_message $$,
  '42501', null, 'the chef cannot delete');
reset role;
set local role anon;
select throws_ok($$ select * from public.outbound_message $$, '42501', null, 'anon has no access');
reset role;
select * from finish();
rollback;
