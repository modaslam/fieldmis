begin;
select plan(33);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

-- C1 > R1 > K1, K2, S1 > S1a, S1b, S2 > S2a.  K1 supplies S1, K2 supplies S2.
-- C1 works Monday to Friday; K2 also on Saturday.
insert into public.place (id, type_key, parent_id, name, timezone, working_weekdays) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'UTC', '{1,2,3,4,5}');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('d0000000-0000-0000-0000-000000000002', 'school',  'a0000000-0000-0000-0000-000000000001', 'S2');
insert into public.place (id, type_key, parent_id, name, working_weekdays) values
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2', '{1,2,3,4,5,6}');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a'),
  ('e0000000-0000-0000-0000-000000000002', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1b'),
  ('e0000000-0000-0000-0000-000000000003', 'class', 'd0000000-0000-0000-0000-000000000002', 'S2a');

insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2025-01-01'),
  ('supplies', 'b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', '2025-01-01');

-- S1a's enrolment goes from 25 to 30 on Tuesday 3 March 2026.
insert into public.place_target (place_id, target_key, value, valid_from, valid_to) values
  ('e0000000-0000-0000-0000-000000000001', 'enrolment', 25, '2026-01-01', '2026-03-02'),
  ('e0000000-0000-0000-0000-000000000001', 'enrolment', 30, '2026-03-03', null),
  ('e0000000-0000-0000-0000-000000000002', 'enrolment', 30, '2026-01-01', null),
  ('e0000000-0000-0000-0000-000000000003', 'enrolment', 20, '2025-01-01', null);

-- Fri 6 Mar: R1 closed.  Sat 7 Mar: R1 open.  Mon 9 Mar: C1 closed, K1 open.
insert into public.calendar_exception (place_id, day, kind) values
  ('a0000000-0000-0000-0000-000000000001', '2026-03-06', 'closed'),
  ('a0000000-0000-0000-0000-000000000001', '2026-03-07', 'open'),
  ('c0000000-0000-0000-0000-000000000001', '2026-03-09', 'closed'),
  ('b0000000-0000-0000-0000-000000000001', '2026-03-09', 'open');

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_teacher', 'Teacher'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'),
  ('t_teacher', 'daily.view'),
  ('t_manager', 'daily.view'), ('t_manager', 'daily.correct');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'teacher@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 't_teacher', 'd0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_manager', 'c0000000-0000-0000-0000-000000000001');

insert into public.metric (key, label, value_kind, counted_type_key, target_key, sort) values
  ('meals_served', 'Meals served', 'int', 'class', 'enrolment', 1);

-- Reports (s = submitted, d = draft, x = submitted then deleted):
--   K1  Sun 1 Mar s: S1a 10        K2  Mon 2 Mar s: S2a 15
--       Mon 2 Mar s: S1a 20 S1b 30     Tue 3 Mar s: S2a 16
--       Tue 3 Mar s: S1a 22 S1b 28     Wed 4 Mar x: S2a 50
--       Wed 4 Mar d: S1a 99            Mon 30 Mar s: S2a 17
--       Thu 5 Mar s: S1a 25, and       Wed 1 Apr s: S2a 18
--                    S1b 77 deleted    Wed 31 Dec 2025 s: S2a 5
create temporary table fx (rid int, place uuid, day date, status text, gone bool) on commit drop;
insert into fx values
  (1, 'b0000000-0000-0000-0000-000000000001', '2026-03-01', 'submitted', false),
  (2, 'b0000000-0000-0000-0000-000000000001', '2026-03-02', 'submitted', false),
  (3, 'b0000000-0000-0000-0000-000000000001', '2026-03-03', 'submitted', false),
  (4, 'b0000000-0000-0000-0000-000000000001', '2026-03-04', 'draft',     false),
  (5, 'b0000000-0000-0000-0000-000000000001', '2026-03-05', 'submitted', false),
  (6, 'b0000000-0000-0000-0000-000000000002', '2026-03-02', 'submitted', false),
  (7, 'b0000000-0000-0000-0000-000000000002', '2026-03-03', 'submitted', false),
  (8, 'b0000000-0000-0000-0000-000000000002', '2026-03-04', 'submitted', true),
  (9, 'b0000000-0000-0000-0000-000000000002', '2026-03-30', 'submitted', false),
  (10, 'b0000000-0000-0000-0000-000000000002', '2026-04-01', 'submitted', false),
  (11, 'b0000000-0000-0000-0000-000000000002', '2025-12-31', 'submitted', false);
insert into public.daily_report (id, place_id, report_date, status)
select ('30000000-0000-0000-0000-' || lpad(rid::text, 12, '0'))::uuid, place, day, status from fx;
update public.daily_report set deleted_at = now()
 where id = '30000000-0000-0000-0000-000000000008';

insert into public.count_line (id, report_id, metric_key, place_id, value)
select gen_random_uuid(), ('30000000-0000-0000-0000-' || lpad(rid::text, 12, '0'))::uuid,
       'meals_served', ('e0000000-0000-0000-0000-' || lpad(cls::text, 12, '0'))::uuid, v
  from (values (1, 1, 10), (2, 1, 20), (2, 2, 30), (3, 1, 22), (3, 2, 28), (4, 1, 99),
               (5, 1, 25), (6, 3, 15), (7, 3, 16), (8, 3, 50), (9, 3, 17), (10, 3, 18),
               (11, 3, 5)) as x (rid, cls, v);
insert into public.count_line (id, report_id, metric_key, place_id, value, deleted_at) values
  (gen_random_uuid(), '30000000-0000-0000-0000-000000000005', 'meals_served',
   'e0000000-0000-0000-0000-000000000002', 77, now());

-- ------------------------------------------------------------- the reach as a set

select tests.test_login('10000000-0000-0000-0000-000000000001');
select set_eq($$select private.places_with('daily.view')$$,
              $$select id from public.place where public.can('daily.view', id)$$,
              'chef: places_with(daily.view) is where can() says yes');
select set_eq($$select private.places_with(null)$$,
              $$select id from public.place where public.can(null, id)$$,
              'chef: places_with(null) is where can() says yes');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');
select set_eq($$select private.places_with('daily.view')$$,
              $$select id from public.place where public.can('daily.view', id)$$,
              'teacher: places_with(daily.view) is where can() says yes');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');
select set_eq($$select private.places_with('daily.view')$$,
              $$select id from public.place where public.can('daily.view', id)$$,
              'manager: places_with(daily.view) is where can() says yes');
select set_eq($$select private.places_with('daily.enter')$$,
              $$select id from public.place where public.can('daily.enter', id)$$,
              'manager: places_with(daily.enter) is empty, as can() says');

-- ------------------------------------------------------------- count_summary, manager

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'day', 'none')$$,
  $$values ('2026-03-01'::date, null::uuid, 10::numeric), ('2026-03-02', null, 65),
           ('2026-03-03', null, 66), ('2026-03-05', null, 25)$$,
  'day, no grouping: only submitted, live reports and lines');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'week', 'none')$$,
  $$values ('2026-02-23'::date, null::uuid, 10::numeric), ('2026-03-02', null, 156)$$,
  'ISO weeks: Sunday 1 March belongs to the week from Monday 23 February');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'week', 'kitchen')$$,
  $$values ('2026-02-23'::date, 'b0000000-0000-0000-0000-000000000001'::uuid, 10::numeric),
           ('2026-03-02', 'b0000000-0000-0000-0000-000000000001', 125),
           ('2026-03-02', 'b0000000-0000-0000-0000-000000000002', 31)$$,
  'week by kitchen');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-02', '2026-03-03', 'day', 'school')$$,
  $$values ('2026-03-02'::date, 'd0000000-0000-0000-0000-000000000001'::uuid, 50::numeric),
           ('2026-03-02', 'd0000000-0000-0000-0000-000000000002', 15),
           ('2026-03-03', 'd0000000-0000-0000-0000-000000000001', 50),
           ('2026-03-03', 'd0000000-0000-0000-0000-000000000002', 16)$$,
  'day by school');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-02', '2026-03-02', 'day', 'class')$$,
  $$values ('2026-03-02'::date, 'e0000000-0000-0000-0000-000000000001'::uuid, 20::numeric),
           ('2026-03-02', 'e0000000-0000-0000-0000-000000000002', 30),
           ('2026-03-02', 'e0000000-0000-0000-0000-000000000003', 15)$$,
  'day by class');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2025-12-01', '2026-04-30', 'month', 'none')$$,
  $$values ('2025-12-01'::date, null::uuid, 5::numeric), ('2026-03-01', null, 183), ('2026-04-01', null, 18)$$,
  'month, across a year end and a month end');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2025-12-01', '2026-04-30', 'quarter', 'none')$$,
  $$values ('2025-10-01'::date, null::uuid, 5::numeric), ('2026-01-01', null, 183), ('2026-04-01', null, 18)$$,
  'quarter');

select results_eq(
  $$select * from public.count_summary('meals_served', null, '2025-12-01', '2026-04-30', 'year', 'none')$$,
  $$values ('2025-01-01'::date, null::uuid, 5::numeric), ('2026-01-01', null, 201)$$,
  'year');

select results_eq(
  $$select * from public.count_summary('meals_served', array['b0000000-0000-0000-0000-000000000001'::uuid],
                                        '2026-03-02', '2026-03-02', 'day', 'none')$$,
  $$values ('2026-03-02'::date, null::uuid, 50::numeric)$$,
  'filter by a kitchen: the lines of its reports');

select results_eq(
  $$select * from public.count_summary('meals_served', array['d0000000-0000-0000-0000-000000000002'::uuid],
                                        '2026-03-02', '2026-03-02', 'day', 'none')$$,
  $$values ('2026-03-02'::date, null::uuid, 15::numeric)$$,
  'filter by a school: the lines beneath it');

select throws_ok(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'fortnight', 'none')$$,
  '22023', null, 'an unknown grain is refused');
select throws_ok(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'day', 'region')$$,
  '22023', null, 'an unknown grouping is refused');

-- ------------------------------------------------------------- count_vs_target

-- S1a: 10/25 + 20/25 + 22/30 + 25/30 = 77/110; S1b: 30/30 + 28/30 = 58/60; S1: 135/170.
select results_eq(
  $$select * from public.count_vs_target('meals_served', array['d0000000-0000-0000-0000-000000000001'::uuid],
                                          '2026-03-01', '2026-03-05')$$,
  $$values ('d0000000-0000-0000-0000-000000000001'::uuid, null::uuid, 135::numeric, 170::numeric, 79.4::numeric),
           ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 77, 110, 70.0),
           ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 58, 60, 96.7)$$,
  'served against target per school and class, enrolment changing mid-range');

-- ------------------------------------------------------------- entry_calendar and working days

select results_eq(
  $$select day, state from public.entry_calendar('b0000000-0000-0000-0000-000000000001', '2026-03-01', '2026-03-09')$$,
  $$values ('2026-03-01'::date, 'entered'::text), ('2026-03-02', 'entered'), ('2026-03-03', 'entered'),
           ('2026-03-04', 'missing'), ('2026-03-05', 'entered'), ('2026-03-06', 'not_working'),
           ('2026-03-07', 'missing'), ('2026-03-08', 'not_working'), ('2026-03-09', 'missing')$$,
  'K1: a draft is missing, region closed and opened days, the kitchen opening a day the country closes');

select results_eq(
  $$select place_id, day, state from public.entry_calendar('a0000000-0000-0000-0000-000000000001', '2026-03-04', '2026-03-04')
    union all
    select place_id, day, state from public.entry_calendar('a0000000-0000-0000-0000-000000000001', '2026-03-09', '2026-03-09')$$,
  $$values ('b0000000-0000-0000-0000-000000000001'::uuid, '2026-03-04'::date, 'missing'::text),
           ('b0000000-0000-0000-0000-000000000002', '2026-03-04', 'missing'),
           ('b0000000-0000-0000-0000-000000000001', '2026-03-09', 'missing'),
           ('b0000000-0000-0000-0000-000000000002', '2026-03-09', 'not_working')$$,
  'region: every kitchen beneath; a deleted report is missing; the country closing applies to K2');

select is(
  (select state from public.entry_calendar('b0000000-0000-0000-0000-000000000001',
                                           public.place_today('b0000000-0000-0000-0000-000000000001') + 1,
                                           public.place_today('b0000000-0000-0000-0000-000000000001') + 1)),
  'future', 'tomorrow at the place is future');

select ok(public.is_working_day('b0000000-0000-0000-0000-000000000002', '2026-03-14'),
          'K2 works Saturdays by its own weekday list');
select ok(not public.is_working_day('b0000000-0000-0000-0000-000000000001', '2026-03-14'),
          'K1 inherits Monday to Friday from the country');
select ok(not public.is_working_day('e0000000-0000-0000-0000-000000000001', '2026-03-06'),
          'a region closure reaches a class beneath it');

reset role;

-- ------------------------------------------------------------- what others see

select tests.test_login('10000000-0000-0000-0000-000000000002');
select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-02', '2026-03-03', 'day', 'school')$$,
  $$values ('2026-03-02'::date, 'd0000000-0000-0000-0000-000000000001'::uuid, 50::numeric),
           ('2026-03-03', 'd0000000-0000-0000-0000-000000000001', 50)$$,
  'teacher: count_summary gives only their school');
select is_empty(
  $$select * from public.count_summary('meals_served', array['b0000000-0000-0000-0000-000000000002'::uuid],
                                        '2026-03-01', '2026-03-05', 'day', 'none')$$,
  'teacher: asking for another kitchen gives nothing');
select results_eq(
  $$select school_id, class_id, served from public.count_vs_target('meals_served', null, '2026-03-01', '2026-03-05')$$,
  $$values ('d0000000-0000-0000-0000-000000000001'::uuid, null::uuid, 135::numeric),
           ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 77),
           ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 58)$$,
  'teacher: count_vs_target gives only their school');
select is_empty(
  $$select * from public.entry_calendar('a0000000-0000-0000-0000-000000000001', '2026-03-01', '2026-03-09')$$,
  'teacher: no kitchen calendar');
reset role;

select tests.test_login('10000000-0000-0000-0000-000000000001');
select results_eq(
  $$select * from public.count_summary('meals_served', null, '2026-03-01', '2026-03-05', 'week', 'kitchen')$$,
  $$values ('2026-02-23'::date, 'b0000000-0000-0000-0000-000000000001'::uuid, 10::numeric),
           ('2026-03-02', 'b0000000-0000-0000-0000-000000000001', 125)$$,
  'chef: only their own kitchen');
select is(
  (select count(distinct place_id)::int from public.entry_calendar('a0000000-0000-0000-0000-000000000001',
                                                                   '2026-03-01', '2026-03-09')),
  1, 'chef: the region calendar shows only their kitchen');
reset role;

-- ------------------------------------------------------------- reading lines is unchanged

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.count_line), 8, 'teacher reads the lines at S1, deleted ones included');
select is((select count(*)::int from public.daily_report), 0, 'teacher reads no kitchen report');
reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.count_line), 8, 'chef reads the lines of K1''s reports');
reset role;

select * from finish();
rollback;
