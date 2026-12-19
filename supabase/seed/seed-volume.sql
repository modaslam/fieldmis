-- T21 volume seed: a year of daily reports for 50 kitchens, to time the report
-- functions on (supabase/seed/time-reports.sql). Run after `npm run seed`:
--   npm run seed:volume
-- Adds, under the demo country: 5 regions of 10 kitchens; each kitchen supplies
-- 2 schools of 4 classes (400 classes); enrolment per class that changes half
-- way through; a few closed days; a submitted report with a line per class for
-- each working day of the last 365, about 3 in 100 left out (missing). Plus
-- three users with no password for timing: a manager of the first region, a
-- chef of its first kitchen, a teacher of that kitchen's first school.
-- Runs once: a second run finds the first region and stops.

do $$
declare
  v_country uuid;
  v_today   date := current_date;
  v_start   date := current_date - 365;
begin
  if exists (select 1 from public.place where code = 'VOL-R1' and deleted_at is null) then
    raise notice 'seed-volume: already there, nothing done';
    return;
  end if;
  select id into v_country from public.place
   where type_key = 'country' and deleted_at is null order by created_at limit 1;
  if v_country is null then
    raise exception 'seed-volume: no country; run npm run seed first';
  end if;

  -- places
  insert into public.place (id, type_key, parent_id, name, code)
  select gen_random_uuid(), 'region', v_country, 'Volume region ' || r, 'VOL-R' || r
    from generate_series(1, 5) r;

  insert into public.place (id, type_key, parent_id, name, code)
  select gen_random_uuid(), 'kitchen', p.id, 'Volume kitchen ' || r || '-' || k, 'VOL-K' || r || '-' || k
    from generate_series(1, 5) r
    join public.place p on p.code = 'VOL-R' || r
   cross join generate_series(1, 10) k;

  insert into public.place (id, type_key, parent_id, name, code)
  select gen_random_uuid(), 'school', p.id, 'Volume school ' || r || '-' || k || '-' || s,
         'VOL-S' || r || '-' || k || '-' || s
    from generate_series(1, 5) r
    join public.place p on p.code = 'VOL-R' || r
   cross join generate_series(1, 10) k
   cross join generate_series(1, 2) s;

  insert into public.place (id, type_key, parent_id, name, code)
  select gen_random_uuid(), 'class', p.id, p.name || ' class ' || c, replace(p.code, 'VOL-S', 'VOL-C') || '-' || c
    from public.place p
   cross join generate_series(1, 4) c
   where p.code like 'VOL-S%';

  insert into public.place_link (id, kind, from_place_id, to_place_id, valid_from)
  select gen_random_uuid(), 'supplies', k.id, s.id, v_start - 30
    from public.place s
    join public.place k on k.code = 'VOL-K' || split_part(substr(s.code, 6), '-', 1)
                                    || '-' || split_part(substr(s.code, 6), '-', 2)
   where s.code like 'VOL-S%';

  -- enrolment: one figure to half way, another after
  insert into public.place_target (id, place_id, target_key, value, valid_from, valid_to)
  select gen_random_uuid(), c.id, 'enrolment', 25 + abs(hashtext(c.code)) % 15, v_start - 30, v_start + 180
    from public.place c where c.code like 'VOL-C%';
  insert into public.place_target (id, place_id, target_key, value, valid_from, valid_to)
  select gen_random_uuid(), c.id, 'enrolment', 28 + abs(hashtext(c.code || 'b')) % 15, v_start + 181, null
    from public.place c where c.code like 'VOL-C%';

  -- a closed day each month at the first region, one open Saturday at the second
  insert into public.calendar_exception (id, place_id, day, kind, note)
  select gen_random_uuid(), p.id, (date_trunc('month', d) + interval '14 days')::date, 'closed', 'volume seed'
    from public.place p
   cross join generate_series(v_start, v_today, interval '1 month') d
   where p.code = 'VOL-R1';
  insert into public.calendar_exception (id, place_id, day, kind, note)
  select gen_random_uuid(), p.id, v_start + (6 - extract(isodow from v_start)::int + 7) % 7 + 70, 'open', 'volume seed'
    from public.place p where p.code = 'VOL-R2';

  -- reports: each working day, about 3 in 100 left out
  insert into public.daily_report (id, place_id, report_date, status)
  select gen_random_uuid(), k.id, d::date, 'submitted'
    from public.place k
   cross join generate_series(v_start, v_today - 1, interval '1 day') d
   where k.code like 'VOL-K%'
     and public.is_working_day(k.id, d::date)
     and abs(hashtext(k.code || d::date::text)) % 100 >= 3;

  insert into public.count_line (id, report_id, metric_key, place_id, value)
  select gen_random_uuid(), r.id, 'meals_served', c.id, 15 + abs(hashtext(c.code || r.report_date::text)) % 25
    from public.daily_report r
    join public.place k on k.id = r.place_id and k.code like 'VOL-K%'
    join public.place_link l on l.from_place_id = k.id and l.deleted_at is null
    join public.place c on c.parent_id = l.to_place_id;

  -- timing users
  insert into auth.users (id, email) values
    ('7f000000-0000-0000-0000-000000000001', 'vol-manager@users.invalid'),
    ('7f000000-0000-0000-0000-000000000002', 'vol-chef@users.invalid'),
    ('7f000000-0000-0000-0000-000000000003', 'vol-teacher@users.invalid')
  on conflict (id) do nothing;
  insert into public.profile (id, full_name) values
    ('7f000000-0000-0000-0000-000000000001', 'Volume manager'),
    ('7f000000-0000-0000-0000-000000000002', 'Volume chef'),
    ('7f000000-0000-0000-0000-000000000003', 'Volume teacher')
  on conflict (id) do nothing;
  insert into public.assignment (id, user_id, role_key, place_id)
  select gen_random_uuid(), u, r, p.id
    from (values ('7f000000-0000-0000-0000-000000000001'::uuid, 'programme_manager', 'VOL-R1'),
                 ('7f000000-0000-0000-0000-000000000002'::uuid, 'head_chef', 'VOL-K1-1'),
                 ('7f000000-0000-0000-0000-000000000003'::uuid, 'teacher', 'VOL-S1-1-1')) as x (u, r, code)
    join public.place p on p.code = x.code;
end;
$$;

analyze public.place, public.place_closure, public.place_link, public.place_target,
        public.calendar_exception, public.daily_report, public.count_line;

select (select count(*) from public.place where code like 'VOL-K%') as kitchens,
       (select count(*) from public.place where code like 'VOL-C%') as classes,
       (select count(*) from public.daily_report) as reports,
       (select count(*) from public.count_line) as count_lines;
