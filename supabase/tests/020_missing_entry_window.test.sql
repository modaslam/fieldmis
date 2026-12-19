begin;
select plan(16);

-- ------------------------------------------------------------- fixtures
-- C1 > R1 > K1, C1 > R2 > K2. Clock six hours behind UTC. Monday to Friday.
-- R1 is closed on Mon 9 and Wed 11 March; K1 has no report those days.
-- Both kitchens reported every other weekday from 2 to 16 March.

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3);

insert into public.place (id, type_key, parent_id, name, timezone, working_weekdays) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'America/Guatemala', '{1,2,3,4,5}');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region', 'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region', 'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2');

insert into public.calendar_exception (id, place_id, day, kind) values
  ('60000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000001', '2026-03-09', 'closed'),
  ('60000000-0000-0000-0000-000000000011', 'a0000000-0000-0000-0000-000000000001', '2026-03-11', 'closed');

insert into public.app_setting (key, value) values
  ('entry_cutoff_time', '"18:00"'),
  ('correction_window_days', '3')
on conflict (key) do update set value = excluded.value;

insert into public.role (key, label) values ('t_chef', 'Chef'), ('t_manager', 'Manager');
insert into public.role_permission (role_key, permission) values
  ('t_chef', 'daily.enter'), ('t_manager', 'watch.view');
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'manager@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 't_chef',    'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 't_manager', 'c0000000-0000-0000-0000-000000000001');

insert into public.daily_report (id, place_id, report_date, status)
select gen_random_uuid(), k.id, d::date, 'submitted'
  from (values ('b0000000-0000-0000-0000-000000000001'::uuid),
               ('b0000000-0000-0000-0000-000000000002'::uuid)) as k(id)
 cross join generate_series('2026-03-02'::date, '2026-03-16'::date, interval '1 day') d
 where extract(isodow from d) < 6
   and not (k.id = 'b0000000-0000-0000-0000-000000000001' and d::date in ('2026-03-09', '2026-03-11'));
set constraints all immediate;
set constraints all deferred;

-- ------------------------------------------------------------- how far back

select is(private.missing_entry_lookback(), 3, 'looks back over the correction window');
update public.app_setting set value = '30' where key = 'correction_window_days';
select is(private.missing_entry_lookback(), 14, 'never more than 14 days');
update public.app_setting set value = '0' where key = 'correction_window_days';
select is(private.missing_entry_lookback(), 1, 'always at least yesterday');
delete from public.app_setting where key = 'correction_window_days';
select is(private.missing_entry_lookback(), 3, 'no setting: 3 days, as the correction window');
insert into public.app_setting (key, value) values ('correction_window_days', '3');

-- ------------------------------------------------------------- Fri 13 March, 19:00

select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-13 19:00')),
          0, 'every working day in the window is reported: nothing raised');

-- R1 turns out to have been open on Wed 11 (two days back)
update public.calendar_exception set deleted_at = now() where id = '60000000-0000-0000-0000-000000000011';
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-13 19:30')),
          1, 'a closed day re-opened inside the window is raised on the next run');
select set_eq($$select n.user_id from public.notification n join public.alert a on a.id = n.alert_id
                 where a.kind = 'missing_entry' and a.day = '2026-03-11'$$,
              $$values ('10000000-0000-0000-0000-000000000001'::uuid), ('10000000-0000-0000-0000-000000000003'::uuid)$$,
              'the chef and the manager are notified');

-- and on Mon 9 (four days back): outside the window
update public.calendar_exception set deleted_at = now() where id = '60000000-0000-0000-0000-000000000009';
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-13 20:00')),
          0, 'a day re-opened outside the window is not raised');
select ok(not exists (select 1 from public.alert where day = '2026-03-09'), 'no alert for Mon 9');
select is((select count(*)::int from public.notification), 2, 'running again sends nothing new');

-- closed again, then open again: the same alert is resolved, then re-opened and notified once more
insert into public.calendar_exception (id, place_id, day, kind) values
  ('60000000-0000-0000-0000-000000000012', 'a0000000-0000-0000-0000-000000000001', '2026-03-11', 'closed');
select public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-13 20:30'));
select is((select status from public.alert where day = '2026-03-11'), 'resolved', 'closed again: resolved');
update public.calendar_exception set deleted_at = now() where id = '60000000-0000-0000-0000-000000000012';
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-13 21:00')),
          1, 'open again: re-raised');
select is((select count(*)::int from public.alert where day = '2026-03-11'), 1, 'the same alert, not a second one');
select is((select count(*)::int from public.notification), 4, 'notified once more');

-- ------------------------------------------------------------- Mon 16 March, 19:00

-- an open exception on Sat 14 at the country: K1 and K2 both missed it
insert into public.calendar_exception (id, place_id, day, kind) values
  ('60000000-0000-0000-0000-000000000014', 'c0000000-0000-0000-0000-000000000001', '2026-03-14', 'open');
-- a closed exception on Sun 15 at R1, edited to open: only K1 missed it
insert into public.calendar_exception (id, place_id, day, kind) values
  ('60000000-0000-0000-0000-000000000015', 'a0000000-0000-0000-0000-000000000001', '2026-03-15', 'closed');
update public.calendar_exception set kind = 'open' where id = '60000000-0000-0000-0000-000000000015';
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-16 19:00')),
          3, 'Sat 14 at K1 and K2, Sun 15 at K1');

-- the open exception on Sat 14 goes (both resolved); then R2 starts working Saturdays
update public.calendar_exception set deleted_at = now() where id = '60000000-0000-0000-0000-000000000014';
select public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-16 19:30'));
update public.place set working_weekdays = '{1,2,3,4,5,6}' where id = 'a0000000-0000-0000-0000-000000000002';
select is(public.raise_missing_entries(tests.local_time('b0000000-0000-0000-0000-000000000001', '2026-03-16 20:00')),
          1, 'a region that starts working Saturdays raises its kitchen''s Saturday in the window');

select * from finish();
rollback;
