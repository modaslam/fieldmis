-- T38: the kit with another programme's shape. The other tests build the
-- feeding programme's tree, where the counted places (schools, classes) sit
-- beside the reporting place and are reached through supplies links. A clinic
-- programme (config/clinic.example.json) counts at wards beneath the clinic,
-- with no links at all. Every rule that reads place types must work for both.
begin;
select plan(20);

-- ------------------------------------------------------------- fixtures

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('t_district', 'District', null,         false, false, false, 1),
  ('t_clinic',   'Clinic',   't_district', true,  true,  false, 2),
  ('t_ward',     'Ward',     't_clinic',   false, false, true,  3);

-- D1 > CL1 > W1a, W1b     D1 > CL2 > W2a
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c1000000-0000-0000-0000-000000000001', 't_district', null, 'D1', 'Africa/Kampala');
insert into public.place (id, type_key, parent_id, name) values
  ('b1000000-0000-0000-0000-000000000001', 't_clinic', 'c1000000-0000-0000-0000-000000000001', 'CL1'),
  ('b1000000-0000-0000-0000-000000000002', 't_clinic', 'c1000000-0000-0000-0000-000000000001', 'CL2');
insert into public.place (id, type_key, parent_id, name) values
  ('e1000000-0000-0000-0000-000000000001', 't_ward', 'b1000000-0000-0000-0000-000000000001', 'W1a'),
  ('e1000000-0000-0000-0000-000000000002', 't_ward', 'b1000000-0000-0000-0000-000000000001', 'W1b'),
  ('e1000000-0000-0000-0000-000000000003', 't_ward', 'b1000000-0000-0000-0000-000000000002', 'W2a');

insert into public.place_target (place_id, target_key, value, valid_from) values
  ('e1000000-0000-0000-0000-000000000001', 't_capacity', 40, '2026-01-01');

insert into public.role (key, label) values ('t_nurse', 'Nurse'), ('t_officer', 'District officer');
insert into public.role_permission (role_key, permission) values
  ('t_nurse', 'daily.view'), ('t_nurse', 'daily.enter'), ('t_nurse', 'stock.view'),
  ('t_officer', 'daily.view'), ('t_officer', 'daily.correct'), ('t_officer', 'watch.view');

insert into auth.users (id, email) values
  ('11000000-0000-0000-0000-000000000001', 'nurse@test.invalid'),
  ('11000000-0000-0000-0000-000000000002', 'officer@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('11000000-0000-0000-0000-000000000001', 't_nurse',   'b1000000-0000-0000-0000-000000000001'),
  ('11000000-0000-0000-0000-000000000002', 't_officer', 'c1000000-0000-0000-0000-000000000001');

insert into public.app_setting (key, value) values ('correction_window_days', '3')
  on conflict (key) do update set value = excluded.value;
insert into public.metric (key, label, value_kind, counted_type_key, target_key, sort) values
  ('t_patients_seen', 'Patients seen', 'int', 't_ward', 't_capacity', 1);

-- Submitted days for the report functions: CL1 counts W1a and W1b, CL2 counts W2a.
insert into public.daily_report (id, place_id, report_date, status) values
  ('31000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', '2026-03-02', 'submitted'),
  ('31000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000002', '2026-03-02', 'submitted');
insert into public.count_line (id, report_id, metric_key, place_id, value) values
  (gen_random_uuid(), '31000000-0000-0000-0000-000000000001', 't_patients_seen', 'e1000000-0000-0000-0000-000000000001', 30),
  (gen_random_uuid(), '31000000-0000-0000-0000-000000000001', 't_patients_seen', 'e1000000-0000-0000-0000-000000000002', 10),
  (gen_random_uuid(), '31000000-0000-0000-0000-000000000002', 't_patients_seen', 'e1000000-0000-0000-0000-000000000003', 5);

create function pg_temp.push(p_table text, p_row jsonb)
returns jsonb
language plpgsql as $$
declare
  v_base int;
begin
  execute format('select version from public.%I where id = $1', p_table)
     into v_base using (p_row ->> 'id')::uuid;
  return (public.sync_push(jsonb_build_array(jsonb_build_object(
            'mutation_id', gen_random_uuid(), 'table', p_table, 'op', 'upsert',
            'base_version', v_base, 'row', p_row))) -> 0)
         - 'mutation_id' - 'version';
end;
$$;

create function pg_temp.line(p_id text, p_place text) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'report_id', '31000000-0000-0000-0000-000000000009',
           'metric_key', 't_patients_seen', 'place_id', p_place, 'value', 12)
$$;

create function pg_temp.refused(p_detail text) returns jsonb
language sql as $$ select jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', p_detail) $$;

-- ------------------------------------------------------------- the nurse's reach

select tests.test_login('11000000-0000-0000-0000-000000000001');

select ok(public.can('daily.enter', 'b1000000-0000-0000-0000-000000000001'), 'nurse reaches their clinic');
select ok(public.can('daily.enter', 'e1000000-0000-0000-0000-000000000001'), 'nurse reaches a ward beneath it, with no link');
select ok(not public.can('daily.enter', 'b1000000-0000-0000-0000-000000000002'), 'nurse does not reach the other clinic');
select ok(not public.can('daily.enter', 'e1000000-0000-0000-0000-000000000003'), 'nurse does not reach its ward');
select is((select count(*)::int from public.place where parent_id = 'b1000000-0000-0000-0000-000000000001'), 2,
  'nurse reads both wards, so the device gets them');

-- ------------------------------------------------------------- the day's entry

select is(pg_temp.push('daily_report', jsonb_build_object('id', '31000000-0000-0000-0000-000000000009',
    'place_id', 'b1000000-0000-0000-0000-000000000001',
    'report_date', public.place_today('b1000000-0000-0000-0000-000000000001'))),
  '{"status": "applied"}'::jsonb, 'nurse writes today''s report for the clinic');
select is(pg_temp.push('count_line', pg_temp.line('41000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001')),
  '{"status": "applied"}'::jsonb, 'a line for a ward beneath the clinic is accepted');
select is(pg_temp.push('count_line', pg_temp.line('41000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000003')),
  pg_temp.refused('not_supplied'), 'a line for a ward of another clinic is refused');
select is(pg_temp.push('count_line', pg_temp.line('41000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001')),
  pg_temp.refused('not_counted_place'), 'a line for the clinic itself is refused: it is not counted');

select results_eq(
  $$select coalesce(sum(value), 0) from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 'none')$$,
  $$values (40::numeric)$$,
  'nurse: count_summary adds only their own clinic''s wards');

-- ------------------------------------------------------------- the district officer

reset role;
select tests.test_login('11000000-0000-0000-0000-000000000002');

select results_eq(
  $$select group_id, value from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 'none')$$,
  $$values (null::uuid, 45::numeric)$$,
  'officer: count_summary with no group');
select results_eq(
  $$select group_id, value from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 't_clinic')$$,
  $$values ('b1000000-0000-0000-0000-000000000001'::uuid, 40::numeric),
           ('b1000000-0000-0000-0000-000000000002'::uuid,  5::numeric)$$,
  'officer: count_summary grouped by the reporting type, the clinic');
select results_eq(
  $$select group_id, value from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 't_ward')$$,
  $$values ('e1000000-0000-0000-0000-000000000001'::uuid, 30::numeric),
           ('e1000000-0000-0000-0000-000000000002'::uuid, 10::numeric),
           ('e1000000-0000-0000-0000-000000000003'::uuid,  5::numeric)$$,
  'officer: count_summary grouped by the counted type, the ward');
select throws_ok(
  $$select * from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 't_district')$$,
  '22023', null, 'a type that neither reports nor is counted is not a group');
select throws_ok(
  $$select * from public.count_summary('t_patients_seen', null, '2026-03-02', '2026-03-02', 'day', 'kitchen')$$,
  '22023', null, 'the feeding programme''s words mean nothing here');
select results_eq(
  $$select group_id, value from public.count_summary('t_patients_seen',
      array['b1000000-0000-0000-0000-000000000002'::uuid], '2026-03-01', '2026-03-31', 'month', 't_clinic')$$,
  $$values ('b1000000-0000-0000-0000-000000000002'::uuid, 5::numeric)$$,
  'officer: count_summary filtered to one clinic');

select results_eq(
  $$select top_id, place_id, served, target, percentage
      from public.count_vs_target('t_patients_seen', null, '2026-03-02', '2026-03-02')$$,
  $$values ('e1000000-0000-0000-0000-000000000001'::uuid, null::uuid, 30::numeric, 40::numeric, 75.0::numeric),
           ('e1000000-0000-0000-0000-000000000002'::uuid, null::uuid, 10::numeric, null::numeric, null::numeric),
           ('e1000000-0000-0000-0000-000000000003'::uuid, null::uuid,  5::numeric, null::numeric, null::numeric)$$,
  'officer: count_vs_target with one counted level gives one row per ward, against its own target');

select results_eq(
  $$select place_id, state from public.entry_calendar('c1000000-0000-0000-0000-000000000001', '2026-03-02', '2026-03-02')
     order by place_id$$,
  $$values ('b1000000-0000-0000-0000-000000000001'::uuid, 'entered'::text),
           ('b1000000-0000-0000-0000-000000000002'::uuid, 'entered'::text)$$,
  'officer: entry_calendar lists both clinics as the daily-reporting places');

select ok(public.can('watch.view', 'e1000000-0000-0000-0000-000000000003'), 'officer reaches every ward in the district');
select ok(not public.can('daily.enter', 'b1000000-0000-0000-0000-000000000001'), 'officer cannot enter a day');

select * from finish();
rollback;
