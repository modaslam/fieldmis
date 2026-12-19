-- T31 invoice, invoice_line and the invoices bucket: who reads, who writes, the rules.
begin;
select plan(32);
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
insert into public.role (key, label) values ('t_chef', 'Chef'), ('t_clerk', 'Clerk'), ('t_admin', 'Admin');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'stock.view'),
  ('t_clerk', 'invoice.manage'),
  ('t_admin', 'invoice.manage'), ('t_admin', 'stock.view'), ('t_admin', 'req.approve');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef1@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'chef2@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'clerk1@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',  'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_chef',  'b0000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000003', 't_clerk', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000004', 't_admin', 'c0000000-0000-0000-0000-000000000001');
insert into public.item_category (id, key, label) values
  ('e2000000-0000-0000-0000-000000000001', 'veggies', 'Veggies');
insert into public.uom (code, label) values ('kg', 'kg');
insert into public.item (id, category_id, name, uom_code) values
  ('e3000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', 'Carrots', 'kg');
insert into public.vendor (id, place_id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'V1');
insert into public.requisition (id, place_id, category_id, period_start, period_end, status) values
  ('20000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002',
   'e2000000-0000-0000-0000-000000000001', current_date, current_date + 6, 'approved');
-- an invoice at K1 and one at K2, with a line each, inserted as the owner
insert into public.invoice (id, place_id, vendor_id, invoice_no, invoice_date, total_amount, currency_code) values
  ('f1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000001', 'A-1', current_date, 10.00, 'USD'),
  ('f1000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002',
   'd0000000-0000-0000-0000-000000000001', 'B-1', current_date, 20.00, 'USD');
insert into public.invoice_line (id, invoice_id, item_id, qty, unit_price, line_total) values
  ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001',
   'e3000000-0000-0000-0000-000000000001', 2, 5.00, 10.00),
  ('f2000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002',
   'e3000000-0000-0000-0000-000000000001', 4, 5.00, 20.00);
-- ------------------------------------------------------------- helpers
create function pg_temp.push(p_table text, p_row jsonb, p_op text default 'upsert')
returns jsonb
language plpgsql as $$
declare
  v_base int;
begin
  execute format('select version from public.%I where id = $1', p_table)
     into v_base using (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', p_table, 'op', p_op,
            'base_version', v_base, 'row', p_row))) -> 0) - 'mutation_id' - 'version';
end;
$$;
create function pg_temp.refused(p_detail text) returns jsonb
language sql as $$ select jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', p_detail) $$;
-- ------------------------------------------------------------- shape
select has_table('public', 'invoice', 'invoice exists');
select has_table('public', 'invoice_line', 'invoice_line exists');
select is((select relrowsecurity from pg_class where oid = 'public.invoice'::regclass), true, 'invoice has row-level security');
select is((select relrowsecurity from pg_class where oid = 'public.invoice_line'::regclass), true, 'invoice_line has row-level security');
select is((select count(*)::int from public.sync_table where table_name in ('invoice', 'invoice_line')), 2,
  'both tables are in the sync registry');
select is((select public from storage.buckets where id = 'invoices'), false, 'the invoices bucket is private');
-- ------------------------------------------------------------- who reads
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.invoice), 1, 'the chef of K1 reads K1''s invoice only');
select is((select count(*)::int from public.invoice_line), 1, 'and its line only');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select invoice_no from public.invoice), 'B-1', 'the chef of K2 reads K2''s invoice, not K1''s');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.invoice), 1, 'the clerk (invoice.manage only) reads the invoice at K1');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.invoice), 2, 'the admin reads both');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.invoice) + (select count(*)::int from public.invoice_line), 0,
  'a user with no assignment reads none');
reset role;
set local role anon;
select throws_ok($$ select * from public.invoice $$, '42501', null, 'anon has no access');
reset role;
-- ------------------------------------------------------------- who writes (through sync_push)
select tests.test_login_writer('10000000-0000-0000-0000-000000000001');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'place_id', 'b0000000-0000-0000-0000-000000000001', 'vendor_id', 'd0000000-0000-0000-0000-000000000001',
    'invoice_no', 'C-1', 'invoice_date', current_date, 'total_amount', 5, 'currency_code', 'USD', 'status', 'recorded')),
  pg_temp.refused('not_permitted'), 'a chef (stock.view only) cannot write an invoice');
reset role;
select tests.test_login_writer('10000000-0000-0000-0000-000000000003');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'place_id', 'b0000000-0000-0000-0000-000000000001', 'vendor_id', 'd0000000-0000-0000-0000-000000000001',
    'invoice_no', 'C-1', 'invoice_date', current_date, 'total_amount', 15, 'currency_code', 'USD', 'status', 'recorded')),
  jsonb_build_object('status', 'applied'), 'the clerk writes an invoice at K1');
select is(pg_temp.push('invoice_line', jsonb_build_object('id', 'f2000000-0000-0000-0000-000000000010',
    'invoice_id', 'f1000000-0000-0000-0000-000000000010', 'item_id', 'e3000000-0000-0000-0000-000000000001',
    'qty', 3, 'unit_price', 5, 'line_total', 15)),
  jsonb_build_object('status', 'applied'), 'and a line on it');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000011',
    'place_id', 'b0000000-0000-0000-0000-000000000002', 'vendor_id', 'd0000000-0000-0000-0000-000000000001',
    'invoice_no', 'C-2', 'invoice_date', current_date, 'total_amount', 5, 'currency_code', 'USD', 'status', 'recorded')),
  pg_temp.refused('not_permitted'), 'the clerk cannot write an invoice at K2');
select is(pg_temp.push('invoice_line', jsonb_build_object('id', 'f2000000-0000-0000-0000-000000000011',
    'invoice_id', 'f1000000-0000-0000-0000-000000000002', 'item_id', 'e3000000-0000-0000-0000-000000000001',
    'qty', 1, 'unit_price', 5, 'line_total', 5)),
  pg_temp.refused('not_permitted'), 'nor a line on an invoice at K2');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'place_id', 'b0000000-0000-0000-0000-000000000002')),
  pg_temp.refused('not_editable'), 'an invoice cannot move to another kitchen');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'status', 'reviewed')),
  pg_temp.refused('reason_required'), 'the status moves to reviewed only with a note (T32)');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'image_path', 'b0000000-0000-0000-0000-000000000002/f1000000-0000-0000-0000-000000000010.jpg')),
  pg_temp.refused('bad_image_path'), 'the photo path must be under the invoice''s own kitchen and id');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000010',
    'image_path', 'b0000000-0000-0000-0000-000000000001/f1000000-0000-0000-0000-000000000010.jpg')),
  jsonb_build_object('status', 'applied'), 'the photo path is set once the photo is uploaded');
select is(pg_temp.push('invoice', jsonb_build_object('id', 'f1000000-0000-0000-0000-000000000012',
    'place_id', 'b0000000-0000-0000-0000-000000000001', 'vendor_id', 'd0000000-0000-0000-0000-000000000001',
    'requisition_id', '20000000-0000-0000-0000-000000000002',
    'invoice_no', 'C-3', 'invoice_date', current_date, 'total_amount', 5, 'currency_code', 'USD', 'status', 'recorded')),
  pg_temp.refused('wrong_place'), 'an invoice cannot link a request of another kitchen');
reset role;
select is((select flags from public.invoice where id = 'f1000000-0000-0000-0000-000000000010'), '{}'::text[],
  'the server owns flags: they stay empty');
select tests.test_login('10000000-0000-0000-0000-000000000003');
select throws_ok($$ insert into public.invoice (id, place_id, vendor_id, invoice_no, invoice_date, total_amount, currency_code)
  values ('f1000000-0000-0000-0000-000000000020', 'b0000000-0000-0000-0000-000000000001',
          'd0000000-0000-0000-0000-000000000001', 'D-1', current_date, 1, 'USD') $$,
  '42501', null, 'the app cannot write invoices except through sync_push');
reset role;
-- ------------------------------------------------------------- the photo
select tests.test_login('10000000-0000-0000-0000-000000000004');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner)
  values ('invoices', 'b0000000-0000-0000-0000-000000000002/f1000000-0000-0000-0000-000000000002.jpg', auth.uid()) $$,
  'the admin stores a photo at K2');
select is((select count(*)::int from storage.objects where bucket_id = 'invoices'), 1, 'and reads it');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'invoices'), 0,
  'the chef of K1 does not read a photo of K2');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner)
  values ('invoices', 'b0000000-0000-0000-0000-000000000001/f1000000-0000-0000-0000-000000000001.jpg', auth.uid()) $$,
  '42501', null, 'a chef (stock.view only) cannot store a photo, even at their own kitchen');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from storage.objects where bucket_id = 'invoices'), 1,
  'the chef of K2 reads the photo of their own kitchen');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner)
  values ('invoices', 'b0000000-0000-0000-0000-000000000002/f1000000-0000-0000-0000-000000000003.jpg', auth.uid()) $$,
  '42501', null, 'the clerk of K1 cannot store a photo at K2');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner)
  values ('invoices', 'stray.jpg', auth.uid()) $$,
  '42501', null, 'a name not under a kitchen folder is refused');
reset role;
select * from finish();
rollback;
