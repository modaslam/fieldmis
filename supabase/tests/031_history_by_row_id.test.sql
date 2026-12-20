-- T57: the History panel reads audit_log by row id only (the report's id and its lines' ids,
-- soft-deleted lines included), so the policy's can() runs on a handful of rows.
begin;
select plan(6);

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


-- K2's only line is soft-deleted: its history must still be found.
update public.count_line set deleted_at = now() where id = '40000000-0000-0000-0000-000000000007';

-- What the panel does: the report's line ids as the user sees them, then audit by row id.
create function pg_temp.history(p_report uuid) returns text[]
language sql as $$
  select coalesce(array_agg(distinct a.table_name || ':' || a.action order by a.table_name || ':' || a.action), '{}')
    from public.audit_log a
   where a.table_name in ('daily_report', 'count_line')
     and a.row_id = any (array[p_report] || coalesce(
           (select array_agg(l.id) from public.count_line l where l.report_id = p_report), '{}'))
$$;
create function pg_temp.line_ids(p_report uuid) returns int
language sql as $$ select count(*)::int from public.count_line l where l.report_id = p_report $$;
create function pg_temp.audited_row_ids(p_report uuid) returns int
language sql as $$
  select count(distinct a.row_id)::int from public.audit_log a
   where a.table_name in ('daily_report', 'count_line')
     and a.row_id = any (array[p_report] || coalesce(
           (select array_agg(l.id) from public.count_line l where l.report_id = p_report), '{}'))
$$;

select tests.test_login('10000000-0000-0000-0000-000000000004');   -- chef at K2
select is(pg_temp.line_ids('30000000-0000-0000-0000-000000000007'), 1,
  'the report''s lines include the soft-deleted one');
select is(pg_temp.audited_row_ids('30000000-0000-0000-0000-000000000007'), 2,
  'the row-id query finds the report and its soft-deleted line');
select ok(pg_temp.history('30000000-0000-0000-0000-000000000007') @> array['count_line:insert', 'daily_report:insert'],
  'the history holds the inserts');
select ok(exists (select 1 from public.audit_log where row_id = '40000000-0000-0000-0000-000000000007'
                    and table_name = 'count_line' and action <> 'insert'),
  'the soft-delete of the line is in the history');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000001');   -- chef at K1: no reach to K2's report
select is(pg_temp.audited_row_ids('30000000-0000-0000-0000-000000000007'), 0,
  'a user without reach to the report gets none of its history');

reset role;
select tests.test_login('10000000-0000-0000-0000-000000000003');   -- manager over R1 reaches both
select is(pg_temp.audited_row_ids('30000000-0000-0000-0000-000000000008'), 2,
  'a manager reads the history of a report in the region');

reset role;
select * from finish();
rollback;
