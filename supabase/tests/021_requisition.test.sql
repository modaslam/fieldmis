-- T27 requisition tables and status rules: every allowed move, the forbidden
-- ones, the columns the server sets, and who reads what.
begin;
select plan(58);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4);

-- C1 > R1 > K1, K2, S1
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1');

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_approver', 'Approver'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'), ('t_chef', 'stock.view'), ('t_chef', 'req.create'),
  ('t_approver', 'req.approve'),
  ('t_manager', 'daily.view'), ('t_manager', 'stock.view'), ('t_manager', 'watch.view');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'chef1b@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'chef2@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'approver@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'manager@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',     'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_chef',     'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_chef',     'b0000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000004', 't_approver', 'c0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000005', 't_manager',  'a0000000-0000-0000-0000-000000000001');

insert into public.uom (code, label) values ('kg', 'kg');
insert into public.item_category (id, key, label) values
  ('e2000000-0000-0000-0000-000000000001', 'veggies',   'Veggies'),
  ('e2000000-0000-0000-0000-000000000002', 'dry_stock', 'Dry stock');
insert into public.item (id, category_id, name, uom_code) values
  ('e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', 'tomato', 'kg'),
  ('e1000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000001', 'onion',  'kg'),
  ('e1000000-0000-0000-0000-000000000003', 'e2000000-0000-0000-0000-000000000002', 'rice',   'kg');
insert into public.vendor (id, place_id, name) values
  ('f0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Green Grocer');

-- ------------------------------------------------------------- helpers

-- One mutation through sync_push; the result without its id and version.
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

create function pg_temp.req(p_id text, p_row jsonb) returns jsonb
language sql as $$ select pg_temp.push('requisition', jsonb_build_object('id', p_id) || p_row) $$;
create function pg_temp.line(p_id text, p_row jsonb) returns jsonb
language sql as $$ select pg_temp.push('requisition_line', jsonb_build_object('id', p_id) || p_row) $$;

create function pg_temp.refused(p_detail text) returns jsonb
language sql as $$ select jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', p_detail) $$;
create function pg_temp.applied() returns jsonb
language sql as $$ select '{"status": "applied"}'::jsonb $$;

-- A new veggie request at a kitchen for next week.
create function pg_temp.new_req(p_place text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('place_id', p_place, 'category_id', 'e2000000-0000-0000-0000-000000000001',
           'period_start', current_date + 7, 'period_end', current_date + 13) || p_extra
$$;

grant execute on all functions in schema pg_temp to authenticated;

-- Q1 walks draft > submitted > approved > sent > closed.
-- Q2 walks draft > submitted > rejected > draft > submitted.
-- Q3 is withdrawn as a draft.

-- ------------------------------------------------------------- chef at K1
select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(pg_temp.req('20000000-0000-0000-0000-000000000001',
            pg_temp.new_req('b0000000-0000-0000-0000-000000000001',
                            '{"requested_by": "10000000-0000-0000-0000-000000000004"}')),
  pg_temp.applied(), 'chef creates a draft request');
select is(pg_temp.line('30000000-0000-0000-0000-000000000001',
            '{"requisition_id": "20000000-0000-0000-0000-000000000001",
              "item_id": "e1000000-0000-0000-0000-000000000001", "stock_on_hand": 4, "qty_requested": 10}'),
  pg_temp.applied(), 'chef adds a line to the draft');
select is(pg_temp.line('30000000-0000-0000-0000-000000000002',
            '{"requisition_id": "20000000-0000-0000-0000-000000000001",
              "item_id": "e1000000-0000-0000-0000-000000000002", "stock_on_hand": 1, "qty_requested": 5}'),
  pg_temp.applied(), 'chef adds a second line');
select is(pg_temp.line('30000000-0000-0000-0000-000000000002',
            '{"qty_requested": 6, "stock_on_hand": 99}'),
  pg_temp.applied(), 'chef changes a line in the draft');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"note": "for the new term"}'),
  pg_temp.applied(), 'chef changes the draft''s note');

select is(pg_temp.line('30000000-0000-0000-0000-000000000003',
            '{"requisition_id": "20000000-0000-0000-0000-000000000001",
              "item_id": "e1000000-0000-0000-0000-000000000003", "stock_on_hand": 0, "qty_requested": 2}'),
  pg_temp.refused('wrong_category'), 'a line for an item of another category is refused');
select is(pg_temp.line('30000000-0000-0000-0000-000000000004',
            '{"requisition_id": "20000000-0000-0000-0000-000000000001",
              "item_id": "e1000000-0000-0000-0000-000000000001", "qty_requested": 1, "qty_approved": 1}'),
  pg_temp.refused('not_editable'), 'chef cannot set an approved quantity on a draft');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001',
            '{"category_id": "e2000000-0000-0000-0000-000000000002"}'),
  pg_temp.refused('not_editable'), 'the category of a request cannot change');
select is(pg_temp.req('20000000-0000-0000-0000-000000000009',
            pg_temp.new_req('b0000000-0000-0000-0000-000000000001', '{"status": "submitted"}')),
  pg_temp.refused('bad_status_move'), 'a new request cannot start as submitted');
select is(pg_temp.req('20000000-0000-0000-0000-000000000008',
            pg_temp.new_req('b0000000-0000-0000-0000-000000000002')),
  pg_temp.refused('not_permitted'), 'chef cannot raise a request for another kitchen');
select is(pg_temp.req('20000000-0000-0000-0000-000000000007',
            pg_temp.new_req('d0000000-0000-0000-0000-000000000001')),
  pg_temp.refused('not_stock_place'), 'a request for a place that holds no stock is refused');

select is(pg_temp.req('20000000-0000-0000-0000-000000000001',
            '{"status": "submitted", "submitted_at": "2000-01-01T00:00:00Z"}'),
  pg_temp.applied(), 'draft > submitted: chef submits');

select is(pg_temp.line('30000000-0000-0000-0000-000000000001', '{"qty_requested": 12}'),
  pg_temp.refused('requisition_locked'), 'chef cannot change a line after submit');
select is(pg_temp.line('30000000-0000-0000-0000-000000000005',
            '{"requisition_id": "20000000-0000-0000-0000-000000000001",
              "item_id": "e1000000-0000-0000-0000-000000000001", "qty_requested": 1}'),
  pg_temp.refused('requisition_locked'), 'chef cannot add a line after submit');
select is(pg_temp.push('requisition_line', '{"id": "30000000-0000-0000-0000-000000000002"}', 'delete'),
  pg_temp.refused('requisition_locked'), 'chef cannot remove a line after submit');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"note": "changed my mind"}'),
  pg_temp.refused('not_permitted'), 'chef cannot change a submitted request');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "approved"}'),
  pg_temp.refused('not_permitted'), 'chef cannot approve');
select is(pg_temp.line('30000000-0000-0000-0000-000000000001', '{"qty_approved": 12}'),
  pg_temp.refused('not_permitted'), 'chef cannot set an approved quantity');
select is(pg_temp.push('requisition', '{"id": "20000000-0000-0000-0000-000000000001"}', 'delete'),
  pg_temp.refused('not_editable'), 'a submitted request cannot be withdrawn');

-- Q2 and Q3, drafts
select is(pg_temp.req('20000000-0000-0000-0000-000000000002',
            pg_temp.new_req('b0000000-0000-0000-0000-000000000001')),
  pg_temp.applied(), 'chef creates a second draft');
select is(pg_temp.line('30000000-0000-0000-0000-000000000006',
            '{"requisition_id": "20000000-0000-0000-0000-000000000002",
              "item_id": "e1000000-0000-0000-0000-000000000001", "stock_on_hand": 4, "qty_requested": 3}'),
  pg_temp.applied(), 'with a line');
select is(pg_temp.req('20000000-0000-0000-0000-000000000002', '{"status": "submitted"}'),
  pg_temp.applied(), 'and submits it');
select is(pg_temp.req('20000000-0000-0000-0000-000000000003',
            pg_temp.new_req('b0000000-0000-0000-0000-000000000001')),
  pg_temp.applied(), 'chef creates a third draft');
select is(pg_temp.req('20000000-0000-0000-0000-000000000003', '{"status": "approved"}'),
  pg_temp.refused('bad_status_move'), 'draft > approved is refused');
reset role;

-- ------------------------------------------------------------- another chef at K1
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(pg_temp.req('20000000-0000-0000-0000-000000000003', '{"note": "mine now"}'),
  pg_temp.refused('not_requester'), 'another chef of the kitchen cannot change the draft');
select is(pg_temp.req('20000000-0000-0000-0000-000000000003', '{"status": "submitted"}'),
  pg_temp.refused('not_requester'), 'nor submit it');
reset role;

-- ------------------------------------------------------------- chef at K2
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is((select count(*) from public.requisition), 0::bigint, 'another kitchen''s chef reads no requests of K1');
select is((select count(*) from public.requisition_line), 0::bigint, 'nor their lines');
select is((select count(*) from public.audit_log where table_name in ('requisition', 'requisition_line')),
  0::bigint, 'nor their history');
select is(pg_temp.line('30000000-0000-0000-0000-000000000007',
            '{"requisition_id": "20000000-0000-0000-0000-000000000003",
              "item_id": "e1000000-0000-0000-0000-000000000001", "qty_requested": 1}'),
  pg_temp.refused('not_permitted'), 'nor add a line to a K1 draft');
reset role;

-- ------------------------------------------------------------- manager: no req permissions
select tests.test_login('10000000-0000-0000-0000-000000000005');
select is((select count(*) from public.requisition), 0::bigint, 'a manager without req permissions reads no requests');
reset role;

-- ------------------------------------------------------------- approver at C1
select tests.test_login('10000000-0000-0000-0000-000000000004');

select is((select count(*) from public.requisition), 3::bigint, 'approver reads the requests beneath');
select is(pg_temp.req('20000000-0000-0000-0000-000000000003', '{"status": "submitted"}'),
  pg_temp.refused('not_permitted'), 'approver cannot submit a chef''s draft');
select is(pg_temp.line('30000000-0000-0000-0000-000000000006', '{"qty_approved": 3}'),
  pg_temp.applied(), 'approver sets an approved quantity while submitted');
select is(pg_temp.line('30000000-0000-0000-0000-000000000006', '{"qty_requested": 30}'),
  pg_temp.refused('requisition_locked'), 'approver cannot change the requested quantity');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"period_end": "2099-01-01"}'),
  pg_temp.refused('not_editable'), 'approver cannot change the period');

-- Q1: approve, send, close
select is(pg_temp.line('30000000-0000-0000-0000-000000000001', '{"qty_approved": 8}'),
  pg_temp.applied(), 'approver lowers a quantity');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "closed"}'),
  pg_temp.refused('bad_status_move'), 'submitted > closed is refused');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001',
            '{"status": "approved", "vendor_id": "f0000000-0000-0000-0000-000000000001"}'),
  pg_temp.applied(), 'submitted > approved: approver approves with a vendor');
select is(pg_temp.line('30000000-0000-0000-0000-000000000001', '{"qty_approved": 9}'),
  pg_temp.refused('requisition_locked'), 'approved quantities are fixed once approved');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "closed"}'),
  pg_temp.refused('bad_status_move'), 'approved > closed (skipping sent) is refused');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "sent"}'),
  pg_temp.applied(), 'approved > sent');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "draft"}'),
  pg_temp.refused('bad_status_move'), 'sent > draft is refused');
select is(pg_temp.req('20000000-0000-0000-0000-000000000001', '{"status": "closed"}'),
  pg_temp.applied(), 'sent > closed');

-- Q2: reject
select is(pg_temp.req('20000000-0000-0000-0000-000000000002', '{"status": "rejected"}'),
  pg_temp.refused('note_required'), 'rejecting without a note is refused');
select is(pg_temp.req('20000000-0000-0000-0000-000000000002',
            '{"status": "rejected", "decision_note": "Too early in the term"}'),
  pg_temp.applied(), 'submitted > rejected with a note');
select ok(exists (select 1 from public.audit_log where table_name = 'requisition'
                    and row_id = '20000000-0000-0000-0000-000000000002'),
  'approver reads the request''s history');
reset role;

-- ------------------------------------------------------------- chef again: revise, withdraw
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(pg_temp.req('20000000-0000-0000-0000-000000000002', '{"status": "draft"}'),
  pg_temp.applied(), 'rejected > draft: chef reopens the rejected request');
select is(pg_temp.req('20000000-0000-0000-0000-000000000002', '{"status": "submitted"}'),
  pg_temp.applied(), 'and submits it again');
select is(pg_temp.push('requisition', '{"id": "20000000-0000-0000-0000-000000000003"}', 'delete'),
  pg_temp.applied(), 'chef withdraws a draft');
select ok(exists (select 1 from public.audit_log where table_name = 'requisition_line'
                    and row_id = '30000000-0000-0000-0000-000000000001'),
  'chef reads the lines'' history');
reset role;

-- ------------------------------------------------------------- other paths
select tests.test_login('10000000-0000-0000-0000-000000000001');
select throws_ok($$insert into public.requisition (id, place_id, category_id, period_start, period_end)
                   values ('20000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000001',
                           'e2000000-0000-0000-0000-000000000001', current_date, current_date)$$,
  '42501', null, 'the app cannot write requisitions except through sync_push');
reset role;

select tests.test_login_writer('10000000-0000-0000-0000-000000000004');
select throws_ok($$update public.requisition set status = 'approved'
                    where id = '20000000-0000-0000-0000-000000000003'$$,
  '42501', null, 'the trigger refuses a forbidden move on any other path');
reset role;

-- ------------------------------------------------------------- columns the server sets
select is((select requested_by from public.requisition where id = '20000000-0000-0000-0000-000000000001'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'requested_by is the caller, not what the device sent');
select ok((select submitted_at > '2000-01-01' from public.requisition
            where id = '20000000-0000-0000-0000-000000000001'),
  'submitted_at is set by the server');
select is((select array[decided_by::text, (decided_at is not null)::text, (sent_at is not null)::text, status]
             from public.requisition where id = '20000000-0000-0000-0000-000000000001'),
  array['10000000-0000-0000-0000-000000000004', 'true', 'true', 'closed'],
  'decided_by, decided_at and sent_at are set by the server');
select is((select array[decided_by::text, decision_note, status]
             from public.requisition where id = '20000000-0000-0000-0000-000000000002'),
  array[null, null, 'submitted'], 'a new submit clears the previous decision');
select is((select stock_on_hand from public.requisition_line where id = '30000000-0000-0000-0000-000000000002'),
  1::numeric, 'stock_on_hand keeps the value sent when the line was created');

select * from finish();
rollback;
