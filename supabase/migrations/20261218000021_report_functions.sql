-- T21 report functions (data model section 6, Report functions)
--
--   is_working_day(place, day)                     the one place the working-day rule lives
--   count_summary(metric, places, from, to, grain, group)
--   count_vs_target(metric, places, from, to)
--   entry_calendar(place, from, to)
--
-- All three report functions are security invoker: the counts they add up are
-- the rows the caller's row-level security lets through. Only submitted,
-- non-deleted reports and non-deleted lines count.
--
-- Speed. The read policies on daily_report and count_line called can() once
-- per row, and the count_line policy up to twice plus a lookup of the report.
-- On a year of 50 kitchens that is hundreds of thousands of calls, seconds per
-- query. They now test membership in the set of places where can() is true,
-- built once per statement by private.places_with(). Who reads what is
-- unchanged: 017_report_functions.test.sql checks places_with() against can()
-- place by place for each test user.

-- ------------------------------------------------------- the reach as a set

-- Every place where can(p_permission, place) is true for the caller: the same
-- assignments, the same supplies links current today at the supplied place,
-- everything beneath either. Built in one go instead of one can() per place.
create or replace function private.places_with(p_permission text)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select a.place_id
      from public.assignment a
      join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
      join public.place ap on ap.id = a.place_id and ap.deleted_at is null
     where a.user_id = auth.uid()
       and a.deleted_at is null
       and (p_permission is null or exists (
             select 1 from public.role_permission rp
              where rp.role_key = a.role_key and rp.permission = p_permission))
  ), roots as (
    select place_id from mine
    union
    select l.to_place_id
      from public.place_link l
      join mine m on m.place_id = l.from_place_id
     where l.kind = 'supplies'
       and l.deleted_at is null
       and l.valid_from <= public.place_today(l.to_place_id)
       and (l.valid_to is null or l.valid_to >= public.place_today(l.to_place_id))
  )
  select distinct c.descendant_id
    from public.place_closure c
    join roots r on r.place_id = c.ancestor_id;
$$;

revoke all on function private.places_with(text) from public, anon;
grant execute on function private.places_with(text) to authenticated;

-- As in 20261218000015: daily.view at the report's place.
alter policy daily_report_read on public.daily_report
  using (place_id in (select private.places_with('daily.view')));

-- As in 20261218000016: daily.view at the line's place, or at its report's place.
alter policy count_line_read on public.count_line
  using (place_id in (select private.places_with('daily.view'))
         or report_id in (select r.id
                            from public.daily_report r
                           where r.place_id in (select private.places_with('daily.view'))));

-- ------------------------------------------------------- tree lookups

-- The tree's shape is not what row-level security protects (the rows hanging
-- off it are), and a teacher filtering by the kitchen that feeds the school
-- cannot read that kitchen's closure rows. These read past it; the report
-- functions still read reports, lines and targets as the caller.

-- Each place at or beneath any of p_places.
create or replace function private.beneath(p_places uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select distinct c.descendant_id from public.place_closure c where c.ancestor_id = any (p_places);
$$;

revoke all on function private.beneath(uuid[]) from public, anon;
grant execute on function private.beneath(uuid[]) to authenticated;

-- For each counted place, the highest counted place at or above it: a class's
-- school, a school itself. This is the "school" a count line belongs to.
create or replace function private.counted_top()
returns table (place_id uuid, top_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select distinct on (c.descendant_id) c.descendant_id, c.ancestor_id
    from public.place_closure c
    join public.place d on d.id = c.descendant_id
    join public.place_type dt on dt.key = d.type_key and dt.counted
    join public.place a on a.id = c.ancestor_id
    join public.place_type aty on aty.key = a.type_key and aty.counted
   order by c.descendant_id, c.depth desc;
$$;

revoke all on function private.counted_top() from public, anon;
grant execute on function private.counted_top() to authenticated;

-- Submitted, live reports in a date range. A teacher reads the lines of their
-- school but not the kitchen's report, so the day and status of a line come
-- from here; joined to count_line read as the caller, only the caller's lines
-- survive.
create or replace function private.submitted_reports(p_from date, p_to date)
returns table (id uuid, place_id uuid, report_date date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.place_id, r.report_date
    from public.daily_report r
   where r.status = 'submitted'
     and r.deleted_at is null
     and r.report_date between p_from and p_to;
$$;

revoke all on function private.submitted_reports(date, date) from public, anon;
grant execute on function private.submitted_reports(date, date) to authenticated;

-- ------------------------------------------------------- indexes

create index daily_report_submitted_idx on public.daily_report (report_date, place_id) include (id)
  where status = 'submitted' and deleted_at is null;
create index count_line_report_metric_idx on public.count_line (report_id, metric_key) include (place_id, value)
  where deleted_at is null;
create index place_target_lookup_idx on public.place_target (target_key, place_id, valid_from)
  where deleted_at is null;
create index calendar_exception_day_idx on public.calendar_exception (day, place_id)
  where deleted_at is null;

-- ------------------------------------------------------- working days

-- A working day: the place's weekday list (nearest one set at or above it,
-- default Monday to Friday), unless a calendar exception at or above the place
-- says otherwise. When exceptions at several levels cover the day, the
-- nearest level wins, so a kitchen can open on a day its region closes and the
-- other way round; at one level, open beats closed.
-- Security definer: the weekday list and exceptions are usually set on a
-- country or region the caller does not reach.
create or replace function public.is_working_day(p_place_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select e.kind = 'open'
       from public.place_closure c
       join public.calendar_exception e
         on e.place_id = c.ancestor_id and e.day = p_day and e.deleted_at is null
      where c.descendant_id = p_place_id
      order by c.depth, (e.kind = 'open') desc
      limit 1),
    extract(isodow from p_day)::int = any (coalesce(
      (select p.working_weekdays
         from public.place_closure c
         join public.place p on p.id = c.ancestor_id
        where c.descendant_id = p_place_id
          and p.working_weekdays is not null
        order by c.depth
        limit 1),
      '{1,2,3,4,5}'::int[])));
$$;

revoke all on function public.is_working_day(uuid, date) from public, anon;
grant execute on function public.is_working_day(uuid, date) to authenticated;

-- ------------------------------------------------------- count_summary

-- Sum of a metric over submitted reports, per period and group.
--   p_places  null for everything the caller reads; else lines whose place, or
--             whose report's place, is at or beneath one of them
--   p_grain   day | week | month | quarter | year. Weeks are ISO weeks, from
--             Monday. period is the first day of the period; a period cut by
--             p_from or p_to holds only the days inside the range.
--   p_group   none | kitchen | school | class
--             kitchen: the report's place; school: the highest counted place at
--             or above the line's place; class: the line's place.
create or replace function public.count_summary(
  p_metric text, p_places uuid[], p_from date, p_to date,
  p_grain text default 'day', p_group text default 'none')
returns table (period date, group_id uuid, value numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
begin
  if p_grain is null or p_grain not in ('day', 'week', 'month', 'quarter', 'year') then
    raise exception 'count_summary: unknown grain %', p_grain using errcode = 'invalid_parameter_value';
  end if;
  if p_group is null or p_group not in ('none', 'kitchen', 'school', 'class') then
    raise exception 'count_summary: unknown group %', p_group using errcode = 'invalid_parameter_value';
  end if;
  if p_from is null or p_to is null then
    raise exception 'count_summary: a date range is needed' using errcode = 'invalid_parameter_value';
  end if;

  return query
    with r as (
      select * from private.submitted_reports(p_from, p_to)
    ), scope as (
      select b.id from private.beneath(p_places) as b(id)
    ), l as (
      select r.report_date, r.place_id as report_place_id, cl.place_id, cl.value
        from public.count_line cl
        join r on r.id = cl.report_id
       where cl.deleted_at is null
         and cl.metric_key = p_metric
         and (p_places is null
              or cl.place_id in (select s.id from scope s)
              or r.place_id in (select s.id from scope s))
    )
    select date_trunc(p_grain, l.report_date::timestamp)::date,
           case p_group
             when 'kitchen' then l.report_place_id
             when 'school'  then coalesce(t.top_id, l.place_id)
             when 'class'   then l.place_id
           end,
           sum(l.value)
      from l
      left join private.counted_top() t on t.place_id = l.place_id
     group by 1, 2
     order by 1, 2;
end;
$$;

revoke all on function public.count_summary(text, uuid[], date, date, text, text) from public, anon;
grant execute on function public.count_summary(text, uuid[], date, date, text, text) to authenticated;

-- ------------------------------------------------------- count_vs_target

-- Served against target per school (class_id null) and per class, over the
-- days in range with a submitted line. Each line is set against the target of
-- its own place valid on its own day, so an enrolment changing mid-range
-- counts each part of the range at its own figure. A school's row adds up its
-- classes' lines and targets. percentage uses only the days that have a
-- target, served and target both, so a day without a target does not inflate it.
create or replace function public.count_vs_target(
  p_metric text, p_places uuid[], p_from date, p_to date)
returns table (school_id uuid, class_id uuid, served numeric, target numeric, percentage numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_target_key text;
begin
  if p_from is null or p_to is null then
    raise exception 'count_vs_target: a date range is needed' using errcode = 'invalid_parameter_value';
  end if;
  select m.target_key into v_target_key from public.metric m where m.key = p_metric;

  return query
    with r as (
      select * from private.submitted_reports(p_from, p_to)
    ), scope as (
      select b.id from private.beneath(p_places) as b(id)
    ), l as (
      select r.report_date, cl.place_id, cl.value,
             coalesce(t.top_id, cl.place_id) as school
        from public.count_line cl
        join r on r.id = cl.report_id
        left join private.counted_top() t on t.place_id = cl.place_id
       where cl.deleted_at is null
         and cl.metric_key = p_metric
         and (p_places is null
              or cl.place_id in (select s.id from scope s)
              or r.place_id in (select s.id from scope s))
    ), lt as (
      select l.school as school_key,
             nullif(l.place_id, l.school) as class_key,
             l.value,
             pt.value as day_target
        from l
        left join public.place_target pt
          on pt.place_id = l.place_id
         and pt.target_key = v_target_key
         and pt.deleted_at is null
         and l.report_date >= pt.valid_from
         and (pt.valid_to is null or l.report_date <= pt.valid_to)
    )
    select lt.school_key, lt.class_key,
           sum(lt.value),
           sum(lt.day_target),
           round(100 * sum(lt.value) filter (where lt.day_target is not null)
                     / nullif(sum(lt.day_target), 0), 1)
      from lt
     group by grouping sets ((lt.school_key), (lt.school_key, lt.class_key))
    having grouping(lt.class_key) = 1 or lt.class_key is not null
     order by 1, 2 nulls first;
end;
$$;

revoke all on function public.count_vs_target(text, uuid[], date, date) from public, anon;
grant execute on function public.count_vs_target(text, uuid[], date, date) to authenticated;

-- ------------------------------------------------------- entry_calendar

-- One row per daily-reporting place at or beneath p_place that the caller
-- holds daily.view at, and per day in range:
--   future       after today at the place
--   entered      a submitted report (on any day, working or not)
--   not_working  is_working_day() says no
--   missing      otherwise; today counts as missing until it is entered
create or replace function public.entry_calendar(p_place uuid, p_from date, p_to date)
returns table (place_id uuid, day date, state text)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
begin
  if p_place is null or p_from is null or p_to is null then
    raise exception 'entry_calendar: a place and a date range are needed' using errcode = 'invalid_parameter_value';
  end if;

  return query
    with places as (
      select p.id, public.place_today(p.id) as today
        from public.place p
        join public.place_type t on t.key = p.type_key and t.reports_daily
       where p.deleted_at is null
         and p.active
         and p.id in (select b.id from private.beneath(array[p_place]) as b(id))
         and p.id in (select private.places_with('daily.view'))
    ), entered as (
      select r.place_id, r.report_date
        from public.daily_report r
       where r.status = 'submitted'
         and r.deleted_at is null
         and r.report_date between p_from and p_to
         and r.place_id in (select pl.id from places pl)
    )
    select pl.id, d.day::date,
           case
             when d.day::date > pl.today then 'future'
             when e.place_id is not null then 'entered'
             when not public.is_working_day(pl.id, d.day::date) then 'not_working'
             else 'missing'
           end
      from places pl
     cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as d(day)
      left join entered e on e.place_id = pl.id and e.report_date = d.day::date
     order by 1, 2;
end;
$$;

revoke all on function public.entry_calendar(uuid, date, date) from public, anon;
grant execute on function public.entry_calendar(uuid, date, date) to authenticated;
