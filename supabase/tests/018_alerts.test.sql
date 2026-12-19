begin;
select plan(56);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

-- C1 > R1 > K1, K2, S1 > S1a.  K1 supplies S1.
-- C1's clock is six hours behind UTC (no summer time), Monday to Friday.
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

insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2025-01-01');

insert into public.place_target (place_id, target_key, value, valid_from) values
  ('e0000000-0000-0000-0000-000000000001', 'enrolment', 30, '2025-01-01');

-- Wed 4 Mar 2026: R1 closed.
insert into public.calendar_exception (place_id, day, kind) values
  ('a0000000-0000-0000-0000-000000000001', '2026-03-04', 'closed');

insert into public.app_setting (key, value) values
  ('entry_cutoff_time', '"18:00"'),
  ('default_high_usage_factor', '1.5'),
  ('correction_window_days', '1')   -- runs look at today and yesterday
on conflict (key) do update set value = excluded.value;

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_teacher', 'Teacher'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'), ('t_chef', 'stock.view'),
  ('t_teacher', 'daily.view'),
  ('t_manager', 'daily.view'), ('t_manager', 'daily.correct'), ('t_manager', 'stock.view'),
  ('t_manager', 'stock.adjust'), ('t_manager', 'watch.view');

-- chef at K1, chef2 at K2, teacher at S1, manager at R1
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'chef2@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_teacher', 'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_manager', 'a0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000004', 't_chef',    'b0000000-0000-0000-0000-000000000002');

insert into public.metric (key, label, value_kind, counted_type_key, target_key, sort) values
  ('meals_served', 'Meals served', 'int', 'class', 'enrolment', 1);

insert into public.uom (code, label) values ('kg', 'kg') on conflict do nothing;
insert into public.item_category (id, key, label, sort) values
  ('f0000000-0000-0000-0000-000000000001', 't_dry', 'Dry', 1);
insert into public.item (id, category_id, name, uom_code) values
  ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'Rice', 'kg'),
  ('f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 'Beans', 'kg');
-- Rice: reorder level 10 set on the region, reaching K1 from above.
insert into public.item_place_setting (id, item_id, place_id, reorder_level) values
  (gen_random_uuid(), 'f1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 10);

-- ------------------------------------------------------------- wiring

select ok(exists (select 1 from cron.job where jobname = 'raise-missing-entries'
                                       and schedule = '*/30 * * * *'),
          'pg_cron runs raise_missing_entries every 30 minutes');
select ok(exists (select 1 from public.sync_table where table_name = 'notification'),
          'notification is in the sync registry');
select ok(not exists (select 1 from public.sync_table where table_name = 'alert'),
          'alert is not synced');
select is(public.audit_read_permission('alert'), 'watch.view', 'alert history is read with watch.view');

-- the frozen clock: a wall-clock time at the place, as an instant
select is(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-03 18:00'),
          '2026-03-04 00:00+00'::timestamptz, 'local_time reads the time in the place''s time zone');

-- ------------------------------------------------------------- missing entries
-- Mon 2 Mar: both kitchens reported. Tue 3 Mar: nobody has.

insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '2026-03-02', 'submitted'),
  ('30000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', '2026-03-02', 'submitted');

-- 17:59 at the kitchens is 23:59 UTC, past the cut-off in UTC but not there
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-03 17:59')),
          0, 'before the cut-off in the place''s time zone: nothing raised');
select is((select count(*)::int from public.alert where kind = 'missing_entry'), 0,
          'no missing_entry alert before the cut-off');

select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-03 18:00')),
          2, 'at the cut-off: one alert per kitchen without a report');
select set_eq($$select place_id, day, status from public.alert where kind = 'missing_entry'$$,
              $$values ('b0000000-0000-0000-0000-000000000001'::uuid, '2026-03-03'::date, 'open'::text),
                       ('b0000000-0000-0000-0000-000000000002'::uuid, '2026-03-03'::date, 'open'::text)$$,
              'missing_entry raised for Tuesday at K1 and K2');

-- notifications: daily.enter at the place, watch.view above it; not the teacher
select set_eq($$select n.user_id from public.notification n join public.alert a on a.id = n.alert_id
                 where a.kind = 'missing_entry' and a.place_id = 'b0000000-0000-0000-0000-000000000001'$$,
              $$values ('10000000-0000-0000-0000-000000000001'::uuid), ('10000000-0000-0000-0000-000000000003'::uuid)$$,
              'K1 missing entry notifies K1''s chef and the region manager');
select is((select title from public.notification
            where user_id = '10000000-0000-0000-0000-000000000001' limit 1),
          'alert.missing_entry', 'notification title is a translation key');
select is((select (body::jsonb) ->> 'day' from public.notification
            where user_id = '10000000-0000-0000-0000-000000000001' limit 1),
          '2026-03-03', 'notification body carries the day');

-- running twice: no duplicates
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-03 20:00')),
          0, 'second run raises nothing new');
select is((select count(*)::int from public.alert where kind = 'missing_entry'), 2,
          'raise_missing_entries twice: no duplicate alerts');
select is((select count(*)::int from public.notification), 4,
          'raise_missing_entries twice: no duplicate notifications');

-- not on a closed day: Wed 4 Mar is closed at R1
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-04 23:00')),
          0, 'closed day: nothing raised');
-- nor on a weekend: Sun 8 Mar (the run looks at today and yesterday)
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-08 19:00')),
          0, 'weekend: nothing raised');

-- the report arrives: resolved by the next run
insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', '2026-03-03', 'submitted');
select public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-04 09:00'));
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000002' and day = '2026-03-03'),
          'resolved', 'K2''s missing entry resolved once its report is in');
select isnt((select resolved_at from public.alert where kind = 'missing_entry'
               and place_id = 'b0000000-0000-0000-0000-000000000002'), null, 'resolved_at is set');
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000001' and day = '2026-03-03'),
          'open', 'K1 is still missing Tuesday');

-- the report arrives through the trigger, without waiting for the next run
insert into public.daily_report (id, place_id, report_date, status) values
  ('30000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000001', '2026-03-03', 'draft');
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000001' and day = '2026-03-03'),
          'open', 'a draft report does not resolve it');
update public.daily_report set status = 'submitted' where id = '30000000-0000-0000-0000-000000000004';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'missing_entry'
             and place_id = 'b0000000-0000-0000-0000-000000000001' and day = '2026-03-03'),
          'resolved', 'submitting the report resolves it at once');

-- ------------------------------------------------------------- low stock

insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  ('40000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001', '2026-03-02', 'opening', 12);
select is(public.check_low_stock('b0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001'),
          false, 'balance 12 over reorder level 10: no alert');

insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  ('40000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001', '2026-03-03', 'consumption', -5);
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'low_stock'
             and place_id = 'b0000000-0000-0000-0000-000000000001'
             and item_id = 'f1000000-0000-0000-0000-000000000001'),
          'open', 'a movement taking the balance to 7 raises low_stock through the trigger');
select is((select (details ->> 'balance')::numeric from public.alert where kind = 'low_stock'), 7::numeric,
          'the alert carries the balance');
select is(public.check_low_stock('b0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001'),
          true, 'check_low_stock again: still low');
select is((select count(*)::int from public.alert where kind = 'low_stock'), 1, 'check_low_stock twice: one alert');
select is((select count(*)::int from public.notification n join public.alert a on a.id = n.alert_id
            where a.kind = 'low_stock'), 2, 'check_low_stock twice: chef and manager notified once each');

-- Beans has no reorder level anywhere: never low
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  ('40000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000002', '2026-03-02', 'consumption', -3);
select is(public.check_low_stock('b0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000002'),
          false, 'no reorder level: no alert, even when negative');

-- a receipt brings it back above: resolved
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  ('40000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001', '2026-03-03', 'receipt', 20);
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'low_stock'), 'resolved',
          'back above the reorder level: resolved');

-- ------------------------------------------------------------- high usage
-- K2 history: report every working day from Mon 2 Feb, 25 meals, 10 kg rice
-- (0.4 kg a meal). Plenty in stock, and under S1a's target, so the history
-- raises nothing of its own.

insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty) values
  ('40000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000002',
   'f1000000-0000-0000-0000-000000000001', '2026-02-01', 'opening', 1000);
insert into public.daily_report (id, place_id, report_date, status)
select ('31000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'b0000000-0000-0000-0000-000000000002', d, 'submitted'
  from (select row_number() over (order by d) as n, d::date as d
          from generate_series('2026-02-02'::date, '2026-02-27'::date, interval '1 day') d
         where extract(isodow from d) < 6) x;
insert into public.count_line (id, report_id, metric_key, place_id, value)
select gen_random_uuid(), r.id, 'meals_served', 'e0000000-0000-0000-0000-000000000001', 25
  from public.daily_report r where r.id::text like '31000000-%';
-- Only the first 6 days have rice consumption so far.
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, report_id)
select gen_random_uuid(), r.place_id, 'f1000000-0000-0000-0000-000000000001', r.report_date,
       'consumption', -10, r.id
  from public.daily_report r
 where r.id::text like '31000000-%' and r.report_date <= '2026-02-09';

-- Mon 2 Mar (report 2): 25 meals, 30 kg rice = 1.2 a meal, three times the usual.
insert into public.count_line (id, report_id, metric_key, place_id, value) values
  (gen_random_uuid(), '30000000-0000-0000-0000-000000000002', 'meals_served',
   'e0000000-0000-0000-0000-000000000001', 25);
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, report_id) values
  ('40000000-0000-0000-0000-000000000010', 'b0000000-0000-0000-0000-000000000002',
   'f1000000-0000-0000-0000-000000000001', '2026-03-02', 'consumption', -30,
   '30000000-0000-0000-0000-000000000002');
set constraints all immediate;
set constraints all deferred;

select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 0,
          'six days of history: no high usage alert');
select is((select count(*)::int from public.alert where kind = 'high_usage'), 0,
          'fewer than 7 days of history: nothing raised');

-- a seventh day of history
insert into public.stock_movement (id, place_id, item_id, movement_date, kind, qty, report_id)
select gen_random_uuid(), r.place_id, 'f1000000-0000-0000-0000-000000000001', r.report_date,
       'consumption', -10, r.id
  from public.daily_report r
 where r.id::text like '31000000-%' and r.report_date = '2026-02-10';

select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 1,
          'seven days of history and three times the usual: one alert');
select is(public.check_high_usage('30000000-0000-0000-0000-000000000002'), 1,
          'check_high_usage again: still one');
select is((select count(*)::int from public.alert where kind = 'high_usage'), 1,
          'check_high_usage twice: no duplicate alert');
select is((select (details ->> 'days')::int from public.alert where kind = 'high_usage'), 7,
          'the alert says how many days the mean used');
select set_eq($$select n.user_id from public.notification n join public.alert a on a.id = n.alert_id
                 where a.kind = 'high_usage'$$,
              $$values ('10000000-0000-0000-0000-000000000003'::uuid)$$,
              'high usage notifies only watch.view (the manager), once');

-- corrected down to 12 kg: 0.48 a meal is within 1.5 times 0.4
update public.stock_movement set qty = -12 where id = '40000000-0000-0000-0000-000000000010';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'high_usage'), 'resolved',
          'a correction below the threshold resolves it through the trigger');

-- ------------------------------------------------------------- over target
-- S1a's enrolment is 30. K1's Mon 2 Mar report (report 1) counts 40 there.

select is(public.check_over_target('30000000-0000-0000-0000-000000000002'), 0,
          '25 served against a target of 30: nothing');
insert into public.count_line (id, report_id, metric_key, place_id, value) values
  (gen_random_uuid(), '30000000-0000-0000-0000-000000000001', 'meals_served',
   'e0000000-0000-0000-0000-000000000001', 40);
select is(public.check_over_target('30000000-0000-0000-0000-000000000001'), 1,
          '40 served against a target of 30: one alert');
select is(public.check_over_target('30000000-0000-0000-0000-000000000001'), 1,
          'check_over_target again: still one');
select is((select count(*)::int from public.alert where kind = 'over_target'), 1,
          'check_over_target twice: no duplicate alert');
select is((select place_id from public.alert where kind = 'over_target'),
          'e0000000-0000-0000-0000-000000000001'::uuid, 'raised at the counted place');

update public.count_line set value = 30
 where report_id = '30000000-0000-0000-0000-000000000001';
set constraints all immediate;
set constraints all deferred;
select is((select status from public.alert where kind = 'over_target'), 'resolved',
          'corrected down to the target: resolved through the trigger');

-- Thu 5 Mar, evening: neither kitchen has reported (Wed was closed)
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-05 19:00')),
          2, 'Thursday after the cut-off: both kitchens missing');

-- ------------------------------------------------------------- who reads what

select tests.test_login('10000000-0000-0000-0000-000000000001');
select set_eq($$select kind from public.alert$$,
              $$values ('missing_entry'), ('low_stock')$$,
              'chef reads missing_entry and low_stock at their kitchen, not the others');
select is((select count(*)::int from public.notification
            where user_id <> '10000000-0000-0000-0000-000000000001'), 0,
          'chef reads only their own notifications');
select throws_ok($$insert into public.alert (kind, place_id) values ('missing_entry', 'b0000000-0000-0000-0000-000000000001')$$,
                 '42501', null, 'chef cannot raise an alert');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.alert), 0, 'teacher reads no alerts');
select is((select count(*)::int from public.notification), 0, 'teacher has no notifications');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.alert), 7, 'manager reads every alert in the region');
update public.alert set status = 'acknowledged'
 where kind = 'missing_entry' and status = 'open';
select is((select count(*)::int from public.alert where status = 'acknowledged'), 2,
          'manager acknowledges the open missing entries');
select throws_ok($$update public.alert set place_id = 'b0000000-0000-0000-0000-000000000002'
                    where kind = 'low_stock'$$,
                 '42501', null, 'manager may only acknowledge, not rewrite an alert');
reset role;

-- marking a notification read through sync_push; nothing else may change
select tests.test_login_writer('10000000-0000-0000-0000-000000000001');
select is((public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', 'notification', 'op', 'upsert',
            'base_version', 1,
            'row', jsonb_build_object('id', (select id from public.notification order by id limit 1),
                                      'read_at', '2026-03-04T10:00:00Z'))))) -> 0 ->> 'status',
          'applied', 'chef marks their notification read');
select isnt((select read_at from public.notification order by id limit 1), null,
            'the notification is marked read');
select is((public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', 'notification', 'op', 'upsert',
            'row', jsonb_build_object('id', (select id from public.notification limit 1),
                                      'title', 'changed'))))) -> 0 ->> 'status',
          'rejected', 'chef cannot change a notification''s text');
reset role;

select * from finish();
rollback;
