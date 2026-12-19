-- T32 price check: price_high and total_mismatch flags, the invoice_flag alert,
-- and marking an invoice reviewed.
begin;
select plan(27);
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
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1');
insert into public.role (key, label) values ('t_clerk', 'Clerk'), ('t_watch', 'Watcher');
insert into public.role_permission (role_key, permission) values
  ('t_clerk', 'invoice.manage'), ('t_watch', 'watch.view');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000003', 'clerk1@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'watch@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000003', 't_clerk', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', 't_watch', 'c0000000-0000-0000-0000-000000000001');
insert into public.item_category (id, key, label) values
  ('e2000000-0000-0000-0000-000000000001', 'veggies', 'Veggies');
insert into public.uom (code, label) values ('kg', 'kg');
insert into public.item (id, category_id, name, uom_code) values
  ('e3000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', 'Carrots', 'kg');
insert into public.vendor (id, place_id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'V1');
insert into public.app_setting (key, value) values ('price_tolerance', '0.1')
on conflict (key) do update set value = excluded.value;
-- the standard price: 100.00 at the country from 2026-01-01
insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from) values
  ('c1000000-0000-0000-0000-000000000001', 'e3000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001', 100.00, 'USD', '2026-01-01');
-- ------------------------------------------------------------- helpers
create function pg_temp.flags(p_id uuid) returns text[]
language sql as $$ select flags from public.invoice where id = p_id $$;
create function pg_temp.alert_status(p_id uuid) returns text
language sql as $$ select status from public.alert where kind = 'invoice_flag' and ref_id = p_id $$;
-- an invoice with one line, the way a device writes them: both in one transaction
create function pg_temp.make(p_id uuid, p_unit numeric, p_total numeric, p_date date default '2026-03-01')
returns void language plpgsql as $$
begin
  insert into public.invoice (id, place_id, vendor_id, invoice_no, invoice_date, total_amount, currency_code)
  values (p_id, 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
          'N-' || right(p_id::text, 4), p_date, p_total, 'USD');
  insert into public.invoice_line (id, invoice_id, item_id, qty, unit_price, line_total)
  values (gen_random_uuid(), p_id, 'e3000000-0000-0000-0000-000000000001', 1, p_unit, p_unit);
end;
$$;
-- run the deferred checks now, as at commit
create function pg_temp.settle() returns void language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
end;
$$;
-- ------------------------------------------------------------- the price rule
select pg_temp.make('f1000000-0000-0000-0000-000000000011', 111.00, 111.00);
select pg_temp.make('f1000000-0000-0000-0000-000000000009', 109.00, 109.00);
select pg_temp.make('f1000000-0000-0000-0000-000000000010', 110.00, 110.00);
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), array['price_high'],
          'a line 11% over the standard price at 10% tolerance is flagged');
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000009'), '{}'::text[],
          'a line 9% over is not flagged');
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000010'), '{}'::text[],
          'a line exactly 10% over is not flagged');
select is(pg_temp.alert_status('f1000000-0000-0000-0000-000000000011'), 'open',
          'the flagged invoice has an open invoice_flag alert');
select is((select count(*)::int from public.alert where kind = 'invoice_flag'), 1,
          'and the unflagged ones have none');
select is((select place_id from public.alert where kind = 'invoice_flag'),
          'b0000000-0000-0000-0000-000000000001'::uuid, 'the alert is at the kitchen');
select is((select count(*)::int from public.notification n join public.alert a on a.id = n.alert_id
            where a.kind = 'invoice_flag' and n.user_id = '10000000-0000-0000-0000-000000000006'), 1,
          'the watcher is notified once');

-- a different tolerance moves the line
update public.app_setting set value = '0.12' where key = 'price_tolerance';
update public.invoice_line set unit_price = 111.00 where invoice_id = 'f1000000-0000-0000-0000-000000000011';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), '{}'::text[],
          'at 12% tolerance the same line is within it');
update public.app_setting set value = '0.1' where key = 'price_tolerance';
select is(pg_temp.alert_status('f1000000-0000-0000-0000-000000000011'), 'resolved',
          'and its alert is resolved');
update public.invoice_line set unit_price = 112.00, line_total = 112.00
 where invoice_id = 'f1000000-0000-0000-0000-000000000011';
update public.invoice set total_amount = 112.00 where id = 'f1000000-0000-0000-0000-000000000011';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), array['price_high'],
          'a dearer line is flagged again');
select is(pg_temp.alert_status('f1000000-0000-0000-0000-000000000011'), 'open',
          'and the same alert opens again');
select is((select count(*)::int from public.alert where kind = 'invoice_flag'), 1,
          'without a second alert row');

-- ------------------------------------------------------------- price list changes later
-- a new, cheaper price from June; the old one ends in May
update public.item_price set valid_to = '2026-05-31' where id = 'c1000000-0000-0000-0000-000000000001';
insert into public.item_price (id, item_id, place_id, price, currency_code, valid_from) values
  ('c1000000-0000-0000-0000-000000000002', 'e3000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001', 50.00, 'USD', '2026-06-01');
select pg_temp.make('f1000000-0000-0000-0000-000000000012', 100.00, 100.00, '2026-03-02');
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000012'), '{}'::text[],
          'the March price is judged by March''s list, not June''s');
update public.invoice set invoice_no = 'N-touched' where id = 'f1000000-0000-0000-0000-000000000012';
update public.invoice set invoice_no = 'N-touched' where id = 'f1000000-0000-0000-0000-000000000009';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000009'), '{}'::text[],
          'an old invoice is not re-flagged by the later, lower price');
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), array['price_high'],
          'and a flagged one stays flagged on the price of its own date');
select pg_temp.make('f1000000-0000-0000-0000-000000000013', 100.00, 100.00, '2026-06-02');
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000013'), array['price_high'],
          'a June invoice at 100 is twice the new standard of 50');

-- ------------------------------------------------------------- totals
select pg_temp.make('f1000000-0000-0000-0000-000000000014', 100.00, 100.00);
update public.invoice set total_amount = 120.00 where id = 'f1000000-0000-0000-0000-000000000014';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000014'), array['total_mismatch'],
          'a total that differs from the lines by more than 0.01 is flagged');
update public.invoice set total_amount = 100.01 where id = 'f1000000-0000-0000-0000-000000000014';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000014'), '{}'::text[],
          'a difference of 0.01 is not');
insert into public.invoice (id, place_id, vendor_id, invoice_no, invoice_date, total_amount, currency_code) values
  ('f1000000-0000-0000-0000-000000000015', 'b0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000001', 'N-nolines', '2026-03-01', 55.00, 'USD');
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000015'), '{}'::text[],
          'an invoice with no lines is not flagged for its total');

-- fixing the line clears the flag and resolves the alert
update public.invoice_line set unit_price = 100.00, line_total = 100.00
 where invoice_id = 'f1000000-0000-0000-0000-000000000011';
update public.invoice set total_amount = 100.00 where id = 'f1000000-0000-0000-0000-000000000011';
select pg_temp.settle();
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), '{}'::text[],
          'fixing the line clears the flag');
select is(pg_temp.alert_status('f1000000-0000-0000-0000-000000000011'), 'resolved',
          'and resolves the alert');

-- ------------------------------------------------------------- reviewed
update public.invoice_line set unit_price = 130.00, line_total = 130.00
 where invoice_id = 'f1000000-0000-0000-0000-000000000011';
update public.invoice set total_amount = 130.00 where id = 'f1000000-0000-0000-0000-000000000011';
select pg_temp.settle();
select tests.test_login_writer('10000000-0000-0000-0000-000000000003');
create function pg_temp.review(p_reason text) returns jsonb
language plpgsql as $$
begin
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', 'invoice', 'op', 'upsert',
            'base_version', (select version from public.invoice where id = 'f1000000-0000-0000-0000-000000000011'),
            'reason', p_reason,
            'row', (select to_jsonb(i) from public.invoice i where id = 'f1000000-0000-0000-0000-000000000011')
                     || jsonb_build_object('status', 'reviewed', 'flags', '[]'::jsonb))
          )) -> 0) - 'mutation_id' - 'version';
end;
$$;
select is((select pg_temp.review('') ->> 'detail'), 'reason_required',
          'marking reviewed with no note is refused');
select is((select pg_temp.review('Price agreed with the vendor') ->> 'status'), 'applied',
          'marking reviewed with a note is applied');
reset role;
select pg_temp.settle();
select is((select status from public.invoice where id = 'f1000000-0000-0000-0000-000000000011'), 'reviewed',
          'the invoice is reviewed');
select is(pg_temp.flags('f1000000-0000-0000-0000-000000000011'), array['price_high'],
          'a device cannot clear the flags by sending them empty');
select is(pg_temp.alert_status('f1000000-0000-0000-0000-000000000011'), 'resolved',
          'review resolves the alert');
select is((select reason from public.audit_log where table_name = 'invoice'
            and row_id = 'f1000000-0000-0000-0000-000000000011' and new_row ->> 'status' = 'reviewed'
            and old_row ->> 'status' = 'recorded'),
          'Price agreed with the vendor', 'the note is in the audit log');
select * from finish();
rollback;
