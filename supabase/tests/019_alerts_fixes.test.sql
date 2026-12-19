begin;
select plan(13);

-- ------------------------------------------------------------- fixtures
-- As in 018_alerts: C1 > R1 > K1, K2, S1 > S1a. Clock six hours behind UTC.

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

insert into public.place (id, type_key, parent_id, name, timezone, working_weekdays) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'America/Guatemala', '{1,2,3,4,5}');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a');

insert into public.app_setting (key, value) values
  ('entry_cutoff_time', '"18:00"'),
  ('default_high_usage_factor', '1.5')
on conflict (key) do update set value = excluded.value;

insert into public.role (key, label) values ('t_chef', 'Chef'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'), ('t_chef', 'stock.view'),
  ('t_manager', 'daily.view'), ('t_manager', 'daily.correct'), ('t_manager', 'stock.view'),
  ('t_manager', 'stock.adjust'), ('t_manager', 'watch.view');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_manager', 'a0000000-0000-0000-0000-000000000001');

insert into public.metric (key, label, value_kind, counted_type_key, target_key, sort) values
  ('meals_served', 'Meals served', 'int', 'class', 'enrolment', 1);

insert into public.uom (code, label) values ('kg', 'kg') on conflict do nothing;
insert into public.item_category (id, key, label, sort) values
  ('f0000000-0000-0000-0000-000000000001', 't_dry', 'Dry', 1);
insert into public.item (id, category_id, name, uom_code) values
  ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'Rice', 'kg'),
  ('f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 'Beans', 'kg');
insert into public.item_place_setting (id, item_id, place_id, reorder_level) values
  (gen_random_uuid(), 'f1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 10);

-- K2 history: every working day 2 to 13 Feb, 25 meals, 10 kg rice (0.4 a meal).
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000002',
   'f1000000-0000-0000-0000-000000000001', '2026-02-01', 'opening', 1000);
insert into public.daily_report (id, place_id, report_date, status)
select ('31000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'b0000000-0000-0000-0000-000000000002', d, 'submitted'
  from (select row_number() over (order by d) as n, d::date as d
          from generate_series('2026-02-02'::date, '2026-02-13'::date, interval '1 day') d
         where extract(isodow from d) < 6) x;
insert into public.count_line (id, report_id, metric_key, place_id, value)
select gen_random_uuid(), r.id, 'meals_served', 'e0000000-0000-0000-0000-000000000001', 25
  from public.daily_report r where r.id::text like '31000000-%';
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, report_id)
select gen_random_uuid(), r.place_id, 'f1000000-0000-0000-0000-000000000001', r.report_date,
       'consumption', -10, r.id
  from public.daily_report r where r.id::text like '31000000-%';

-- Mon 2 Mar at K2: submitted, no meals counted yet.
insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', '2026-03-02', 'submitted');
set constraints all immediate;
set constraints all deferred;

-- ------------------------------------------------------------- 1. a failing check does not undo the push

update public.app_setting set value = '"1,5"' where key = 'default_high_usage_factor';
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, report_id) values
  ('40000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002',
   'f1000000-0000-0000-0000-000000000001', '2026-03-02', 'consumption', -10,
   '30000000-0000-0000-0000-000000000002');
select lives_ok('set constraints all immediate',
                'a malformed setting makes the check fail without failing the transaction');
set constraints all deferred;
select ok(exists (select 1 from public.stock_movement where id = '40000000-0000-0000-0000-000000000001'),
          'the movement is kept');
update public.app_setting set value = '1.5' where key = 'default_high_usage_factor';

-- ------------------------------------------------------------- 2. like with like

-- 10 kg with no meals counted: the raw amount against the raw history (10 kg)
select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 0,
          'no meals counted: 10 kg against a raw mean of 10 kg is normal');
update public.stock_movement set qty = -30 where id = '40000000-0000-0000-0000-000000000001';
select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 1,
          'no meals counted: 30 kg against a raw mean of 10 kg is high');
select is((select details ->> 'basis' from public.alert where kind = 'high_usage'), 'raw',
          'the alert says it compared raw amounts');
-- with 75 meals counted: 0.4 a meal, normal
insert into public.count_line (id, report_id, metric_key, place_id, value) values
  (gen_random_uuid(), '30000000-0000-0000-0000-000000000002', 'meals_served',
   'e0000000-0000-0000-0000-000000000001', 75);
select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 0,
          '30 kg for 75 meals against 0.4 a meal is normal');
set constraints all immediate;
set constraints all deferred;

-- ------------------------------------------------------------- 3. any change in usage re-checks

-- back to 25 meals (1.2 a meal): high again
update public.count_line set value = 25 where report_id = '30000000-0000-0000-0000-000000000002';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'high_usage'), 'open', 'high again at 25 meals');

-- the 30 kg turns out to be wastage: the day's use is now normal
update public.stock_movement set kind = 'wastage', report_id = null
 where id = '40000000-0000-0000-0000-000000000001';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'high_usage'), 'resolved',
          'changing the kind away from consumption re-checks the report');

-- consumption with no report_id on that day still counts and is checked
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000002',
   'f1000000-0000-0000-0000-000000000001', '2026-03-02', 'consumption', -30);
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'high_usage'), 'open',
          'consumption without report_id re-checks the day''s report');

-- ------------------------------------------------------------- 4. a deleted report brings the day back

-- Mon 2 Mar at K1, submitted; on 5 Mar it is deleted
insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-03-02', 'submitted');
set constraints all immediate;
set constraints all deferred;
update public.daily_report set deleted_at = now() where id = '30000000-0000-0000-0000-000000000001';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000001' and day = '2026-03-02'),
          'open', 'deleting a submitted report from weeks ago raises its day as missing');

-- K2's 2 Mar report moved to 3 Mar: 2 Mar is missing again, 3 Mar is not
update public.daily_report set report_date = '2026-03-03' where id = '30000000-0000-0000-0000-000000000002';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000002' and day = '2026-03-02'),
          'open', 'moving a report to another day raises the day it left');

-- ------------------------------------------------------------- 5. system writes are not the caller's

-- the manager records an opening of 5 kg rice at K1 today, under the reorder level of 10
select tests.test_login_writer('10000000-0000-0000-0000-000000000003');
select public.sync_push(jsonb_build_array(jsonb_build_object(
  'mutation_id', '50000000-0000-0000-0000-000000000001', 'table', 'stock_movement', 'op', 'upsert',
  'row', jsonb_build_object('id', '40000000-0000-0000-0000-000000000009',
                            'place_id', 'b0000000-0000-0000-0000-000000000001',
                            'item_id', 'f1000000-0000-0000-0000-000000000001',
                            'movement_date', public.place_today('b0000000-0000-0000-0000-000000000001'),
                            'kind', 'opening', 'qty', 5))));
set constraints all immediate;
set constraints all deferred;
reset role;
select is((select count(*)::int from public.audit_log l join public.alert a on a.id = l.row_id
            where l.table_name = 'alert' and a.kind = 'low_stock'
              and l.actor_id is null and l.mutation_id is null), 1,
          'the low_stock alert''s audit row names no actor and no mutation');
select is((select count(*)::int from public.audit_log
            where table_name = 'stock_movement' and row_id = '40000000-0000-0000-0000-000000000009'
              and actor_id = '10000000-0000-0000-0000-000000000003'), 1,
          'the movement itself is still the manager''s');

select * from finish();
rollback;
