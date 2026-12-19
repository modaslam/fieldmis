begin;
select plan(38);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3),
  ('school',  'School',  'region',  false, false, true,  4),
  ('class',   'Class',   'school',  false, false, true,  5);

-- C1 > R1 > K1, K2, S1 > S1a, S2 > S2a.  K1 supplies S1, K2 supplies S2.
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K2'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'a0000000-0000-0000-0000-000000000001', 'S1'),
  ('d0000000-0000-0000-0000-000000000002', 'school',  'a0000000-0000-0000-0000-000000000001', 'S2');
insert into public.place (id, type_key, parent_id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'class', 'd0000000-0000-0000-0000-000000000001', 'S1a'),
  ('e0000000-0000-0000-0000-000000000002', 'class', 'd0000000-0000-0000-0000-000000000002', 'S2a');

-- K1 has supplied S1 only for the last 5 days
insert into public.place_link (kind, from_place_id, to_place_id, valid_from) values
  ('supplies', 'b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
   public.place_today('b0000000-0000-0000-0000-000000000001') - 5),
  ('supplies', 'b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002',
   public.place_today('b0000000-0000-0000-0000-000000000002') - 100);

insert into public.role (key, label) values
  ('t_chef', 'Chef'), ('t_teacher', 'Teacher'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.view'), ('t_chef', 'daily.enter'),
  ('t_teacher', 'daily.view'),
  ('t_manager', 'daily.view'), ('t_manager', 'daily.correct');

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

insert into public.app_setting (key, value) values ('correction_window_days', '3')
  on conflict (key) do update set value = excluded.value;
insert into public.metric (key, label, value_kind, counted_type_key, target_key, sort) values
  ('meals_served', 'Meals served', 'int', 'class', 'enrolment', 1);

insert into public.menu_option (id, place_id, name) values
  ('90000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Rice and beans');

-- K2's report today with a line for S2a; K1's report 70 days ago with a line for S1a
insert into public.daily_report (id, place_id, report_date) values
  ('30000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000002',
   public.place_today('b0000000-0000-0000-0000-000000000002')),
  ('30000000-0000-0000-0000-000000000008', 'b0000000-0000-0000-0000-000000000001',
   public.place_today('b0000000-0000-0000-0000-000000000001') - 70);
insert into public.count_line (id, report_id, metric_key, place_id, value) values
  ('40000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000007', 'meals_served',
   'e0000000-0000-0000-0000-000000000002', 20),
  ('40000000-0000-0000-0000-000000000008', '30000000-0000-0000-0000-000000000008', 'meals_served',
   'e0000000-0000-0000-0000-000000000001', 21);

-- One upsert through sync_push, sent with the version the caller sees.
-- Returns the result without the mutation id and version.
create function pg_temp.push(p_table text, p_row jsonb, p_reason text default null)
returns jsonb
language plpgsql as $$
declare
  v_base int;
begin
  execute format('select version from public.%I where id = $1', p_table)
     into v_base using (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', p_table, 'op', 'upsert',
            'base_version', v_base, 'row', p_row, 'reason', p_reason))) -> 0)
         - 'mutation_id' - 'version';
end;
$$;

-- A daily_report row for K1, p_days from today at K1.
create function pg_temp.k1_report(p_id text, p_days int, p_extra jsonb default '{}')
returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'place_id', 'b0000000-0000-0000-0000-000000000001',
           'report_date', public.place_today('b0000000-0000-0000-0000-000000000001') + p_days) || p_extra
$$;

create function pg_temp.refused(p_detail text) returns jsonb
language sql as $$ select jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', p_detail) $$;

-- ------------------------------------------------------------- registry

select ok(exists (select 1 from public.sync_table where table_name = 'daily_report'
                    and kind = 'transaction' and date_column = 'report_date' and write_rule is not null),
  'daily_report is a registered transaction table with a write rule');
select ok(exists (select 1 from public.sync_table where table_name = 'count_line'
                    and kind = 'transaction' and date_lookup is not null and write_rule is not null),
  'count_line is a registered transaction table dated through its report');
select ok(exists (select 1 from public.sync_table where table_name = 'menu_option' and kind = 'reference'),
  'menu_option is a registered reference table');
select ok(not has_table_privilege('authenticated', 'public.daily_report', 'insert'),
  'authenticated has no direct insert on daily_report');

-- ------------------------------------------------------------- chef at K1

select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000001', 0)),
  '{"status": "applied"}'::jsonb, 'chef writes today');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000002', -3)),
  '{"status": "applied"}'::jsonb, 'chef writes 3 days ago');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000003', -4)),
  pg_temp.refused('outside_correction_window'), 'chef is refused 4 days ago');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000004', 1)),
  pg_temp.refused('future_date'), 'chef is refused tomorrow');

select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000001",
    "report_id": "30000000-0000-0000-0000-000000000001", "metric_key": "meals_served",
    "place_id": "e0000000-0000-0000-0000-000000000001", "value": 25}'),
  '{"status": "applied"}'::jsonb, 'chef writes a line for a class the kitchen supplies');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000002",
    "report_id": "30000000-0000-0000-0000-000000000001", "metric_key": "meals_served",
    "place_id": "e0000000-0000-0000-0000-000000000002", "value": 25}'),
  pg_temp.refused('not_supplied'), 'a line for a class the kitchen does not supply is refused');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000003",
    "report_id": "30000000-0000-0000-0000-000000000002", "metric_key": "meals_served",
    "place_id": "e0000000-0000-0000-0000-000000000001", "value": 2.5}'),
  pg_temp.refused('not_whole_number'), 'a fraction for a whole-number metric is refused');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000009', 0)),
  '{"status": "rejected", "reason": "invalid", "code": "23505", "detail": "duplicate"}'::jsonb,
  'a second report for the same place and day is refused');

-- submit, then correct
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000001', 0,
                                                          '{"status": "submitted"}')),
  '{"status": "applied"}'::jsonb, 'first submit needs no reason');
select ok((select submitted_at is not null and submitted_by = '10000000-0000-0000-0000-000000000001'
             from public.daily_report where id = '30000000-0000-0000-0000-000000000001'),
  'first submit stamps submitted_at and submitted_by');

-- A day entered and submitted in one push: lines after the submit are part of
-- the submission, not corrections.
select is(
  (select jsonb_agg(r -> 'status') from jsonb_array_elements(public.sync_push(jsonb_build_array(
     jsonb_build_object('mutation_id', gen_random_uuid(), 'table', 'daily_report', 'op', 'upsert',
       'row', pg_temp.k1_report('3000000a-0000-0000-0000-000000000000', -1, '{"status": "submitted"}')),
     jsonb_build_object('mutation_id', gen_random_uuid(), 'table', 'count_line', 'op', 'upsert',
       'row', '{"id": "4000000a-0000-0000-0000-000000000000", "report_id": "3000000a-0000-0000-0000-000000000000",
                "metric_key": "meals_served", "place_id": "e0000000-0000-0000-0000-000000000001", "value": 30}'::jsonb)
  ))) r),
  '["applied", "applied"]'::jsonb, 'lines sent in the same push as the first submit need no reason');

-- Everything submitted so far was submitted "earlier": a test runs in one
-- transaction, so move the submit times back as if made in an earlier push.
reset role;
-- the alert checks (deferred triggers, T22) must run before the table can be altered
set constraints all immediate;
alter table public.daily_report disable trigger daily_report_stamp_submit;
update public.daily_report set submitted_at = submitted_at - interval '1 hour' where submitted_at is not null;
alter table public.daily_report enable trigger daily_report_stamp_submit;
select tests.test_login('10000000-0000-0000-0000-000000000001');

select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000001', 0,
                                                          '{"note": "late delivery"}')),
  pg_temp.refused('reason_required'), 'a change to a submitted report without a reason is refused');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000001', 0,
                         '{"note": "late delivery", "submitted_at": "2000-01-01T00:00:00Z"}'), 'Forgot the note'),
  '{"status": "applied"}'::jsonb, 'with a reason the change is applied');
select is((select reason from public.audit_log
            where table_name = 'daily_report' and row_id = '30000000-0000-0000-0000-000000000001'
            order by id desc limit 1),
  'Forgot the note', 'the reason is in the audit log');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000001", "value": 24}'),
  pg_temp.refused('reason_required'), 'a line change on a submitted report without a reason is refused');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000001", "value": 24}', 'Recounted'),
  '{"status": "applied"}'::jsonb, 'with a reason the line change is applied');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000001', 0,
                                                          '{"status": "draft"}'), 'Undo'),
  pg_temp.refused('cannot_unsubmit'), 'a submitted report cannot go back to draft');
select ok((select extract(year from submitted_at) <> 2000 from public.daily_report
            where id = '30000000-0000-0000-0000-000000000001'),
  'submitted_at sent by the device is ignored');

select throws_ok(
  $$insert into public.daily_report (id, place_id, report_date)
    values (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000001', current_date - 1)$$,
  '42501', null, 'chef cannot insert a report directly');
select ok((select (ids ? '40000000-0000-0000-0000-000000000001') and not (ids ? '40000000-0000-0000-0000-000000000008')
             from (select public.sync_ids('count_line') ids) x),
  'count lines of reports older than 60 days stay off the device');

-- The kitchen's own lines stay readable and correctable after the supply link ends.
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000004",
    "report_id": "30000000-0000-0000-0000-000000000002", "metric_key": "meals_served",
    "place_id": "e0000000-0000-0000-0000-000000000001", "value": 10}'),
  '{"status": "applied"}'::jsonb, 'chef writes a line 3 days ago');
reset role;
update public.place_link set valid_to = public.place_today(from_place_id) - 1
 where from_place_id = 'b0000000-0000-0000-0000-000000000001';
select tests.test_login('10000000-0000-0000-0000-000000000001');
select ok(exists (select 1 from public.count_line where id = '40000000-0000-0000-0000-000000000004'),
  'chef still reads the kitchen''s line after the supply link ended');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000004", "value": 11}'),
  '{"status": "applied"}'::jsonb, 'chef corrects it within the window after the link ended');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.daily_report where place_id = 'b0000000-0000-0000-0000-000000000001'),
  0, 'the chef of another kitchen reads none of K1''s reports');

-- ------------------------------------------------------------- teacher at S1

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000002');

select results_eq($$select id from public.count_line order by id$$,
  $$values ('40000000-0000-0000-0000-000000000001'::uuid), ('40000000-0000-0000-0000-000000000004'::uuid),
           ('40000000-0000-0000-0000-000000000008'::uuid), ('4000000a-0000-0000-0000-000000000000'::uuid)$$,
  'teacher reads only own school''s count lines');
select is((select count(*)::int from public.daily_report), 0, 'teacher reads no kitchen report');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000006', -1)),
  pg_temp.refused('not_permitted'), 'teacher cannot write a report');
select is((select jsonb_agg(r -> 'id') from jsonb_array_elements(
             public.sync_pull('{}') -> 'tables' -> 'count_line' -> 'rows') r),
  '["40000000-0000-0000-0000-000000000001", "40000000-0000-0000-0000-000000000004",
    "4000000a-0000-0000-0000-000000000000"]'::jsonb,
  'sync_pull gives the teacher own school''s recent lines only');
select ok(exists (select 1 from public.audit_log where row_id = '40000000-0000-0000-0000-000000000001')
          and not exists (select 1 from public.audit_log where row_id = '40000000-0000-0000-0000-000000000007'),
  'teacher reads the history of own school''s lines only');

-- ------------------------------------------------------------- manager at R1

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');

select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000005', -10)),
  '{"status": "applied"}'::jsonb, 'manager writes any past day');
select is(pg_temp.push('daily_report', pg_temp.k1_report('30000000-0000-0000-0000-000000000004', 1)),
  pg_temp.refused('future_date'), 'manager is refused a future day');
select is(pg_temp.push('count_line', '{"id": "40000000-0000-0000-0000-000000000005",
    "report_id": "30000000-0000-0000-0000-000000000005", "metric_key": "meals_served",
    "place_id": "e0000000-0000-0000-0000-000000000001", "value": 25}'),
  pg_temp.refused('not_supplied'), 'a line for a day before the kitchen supplied the school is refused');

-- ------------------------------------------------------------- menu options

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');

select is((select count(*)::int from public.menu_option), 1, 'chef reads the country''s menu options');
select is(pg_temp.push('menu_option', '{"id": "90000000-0000-0000-0000-000000000002",
    "place_id": "c0000000-0000-0000-0000-000000000001", "name": "Ugali"}'),
  '{"status": "rejected", "reason": "not_permitted"}'::jsonb, 'chef cannot add a menu option');

reset role;
select * from finish();
rollback;
