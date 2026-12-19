-- T38 the kit without the feeding programme in it.
--
-- Three places where the feeding programme's shape had leaked into SQL. Each
-- worked for country > region > kitchen, school > class and nothing else:
--
--  1. count_summary took p_group none | kitchen | school | class: the feeding
--     programme's place type keys, written in code. The app already passed
--     the keys it read from place_type, so with any other configuration the
--     dashboard's bars failed with "unknown group". p_group is now none, a
--     place type that reports daily (grouped by the report's place), or a
--     counted place type (grouped by the line's place, or its ancestor of that
--     type). Anything else is still refused. The feeding keys keep their old
--     meaning, so the old calls give the same answers.
--
--  2. count_vs_target returned school_id and class_id. The columns are now
--     top_id (the highest counted place at or above the line's place) and
--     place_id (the line's own place when it is beneath that; null on the top
--     row). Same rows, same values.
--
--  3. count_line_write_rule accepted a count line only at a counted place the
--     report's place supplies through a place_link. That is how a kitchen
--     reaches its schools; a clinic's wards sit beneath the clinic and were
--     all refused as not_supplied. A line may now also point at a counted
--     place beneath the report's place, the same two ways can() reaches a
--     place (data model section 2, The access function).

-- ------------------------------------------------------- tree lookup

-- For each place, its ancestor-or-self of one place type, if any. Reads past
-- row-level security like private.counted_top(): the tree's shape is not what
-- it protects.
create or replace function private.ancestor_of_type(p_type text)
returns table (place_id uuid, ancestor_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select distinct on (c.descendant_id) c.descendant_id, c.ancestor_id
    from public.place_closure c
    join public.place a on a.id = c.ancestor_id and a.type_key = p_type
   order by c.descendant_id, c.depth;
$$;

revoke all on function private.ancestor_of_type(text) from public, anon;
grant execute on function private.ancestor_of_type(text) to authenticated;

-- ------------------------------------------------------- count_summary

-- Sum of a metric over submitted reports, per period and group.
--   p_places  null for everything the caller reads; else lines whose place, or
--             whose report's place, is at or beneath one of them
--   p_grain   day | week | month | quarter | year. Weeks are ISO weeks, from
--             Monday. period is the first day of the period; a period cut by
--             p_from or p_to holds only the days inside the range.
--   p_group   none, or a place_type key:
--             a type that reports daily: the report's place;
--             a counted type: the line's place's ancestor-or-self of that
--             type, or the line's place when it has none (a line entered
--             above that level).
create or replace function public.count_summary(
  p_metric text, p_places uuid[], p_from date, p_to date,
  p_grain text default 'day', p_group text default 'none')
returns table (period date, group_id uuid, value numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_reporting boolean := false;
begin
  if p_grain is null or p_grain not in ('day', 'week', 'month', 'quarter', 'year') then
    raise exception 'count_summary: unknown grain %', p_grain using errcode = 'invalid_parameter_value';
  end if;
  if p_group is null then
    raise exception 'count_summary: unknown group %', p_group using errcode = 'invalid_parameter_value';
  end if;
  if p_group <> 'none' then
    select pt.reports_daily into v_reporting
      from public.place_type pt
     where pt.key = p_group and (pt.reports_daily or pt.counted);
    if not found then
      raise exception 'count_summary: unknown group %', p_group using errcode = 'invalid_parameter_value';
    end if;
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
           case
             when p_group = 'none' then null::uuid
             when v_reporting      then l.report_place_id
             else coalesce(a.ancestor_id, l.place_id)
           end,
           sum(l.value)
      from l
      left join private.ancestor_of_type(case when p_group = 'none' or v_reporting then null else p_group end) a
        on a.place_id = l.place_id
     group by 1, 2
     order by 1, 2;
end;
$$;

-- ------------------------------------------------------- count_vs_target

-- Served against target per top counted place (place_id null) and per counted
-- place beneath it, over the days in range with a submitted line. Each line is
-- set against the target of its own place valid on its own day, so a target
-- changing mid-range counts each part of the range at its own figure. A top
-- row adds up the lines and targets beneath it. percentage uses only the days
-- that have a target, served and target both, so a day without a target does
-- not inflate it.
drop function public.count_vs_target(text, uuid[], date, date);
create function public.count_vs_target(
  p_metric text, p_places uuid[], p_from date, p_to date)
returns table (top_id uuid, place_id uuid, served numeric, target numeric, percentage numeric)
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
      select r.report_date, cl.place_id as line_place, cl.value,
             coalesce(t.top_id, cl.place_id) as top_place
        from public.count_line cl
        join r on r.id = cl.report_id
        left join private.counted_top() t on t.place_id = cl.place_id
       where cl.deleted_at is null
         and cl.metric_key = p_metric
         and (p_places is null
              or cl.place_id in (select s.id from scope s)
              or r.place_id in (select s.id from scope s))
    ), lt as (
      select l.top_place as top_key,
             nullif(l.line_place, l.top_place) as place_key,
             l.value,
             pt.value as day_target
        from l
        left join public.place_target pt
          on pt.place_id = l.line_place
         and pt.target_key = v_target_key
         and pt.deleted_at is null
         and l.report_date >= pt.valid_from
         and (pt.valid_to is null or l.report_date <= pt.valid_to)
    )
    select lt.top_key, lt.place_key,
           sum(lt.value),
           sum(lt.day_target),
           round(100 * sum(lt.value) filter (where lt.day_target is not null)
                     / nullif(sum(lt.day_target), 0), 1)
      from lt
     group by grouping sets ((lt.top_key), (lt.top_key, lt.place_key))
    having grouping(lt.place_key) = 1 or lt.place_key is not null
     order by 1, 2 nulls first;
end;
$$;

revoke all on function public.count_vs_target(text, uuid[], date, date) from public, anon;
grant execute on function public.count_vs_target(text, uuid[], date, date) to authenticated;

-- ------------------------------------------------------- count_line_write_rule

-- As in 20261218000016, with one change: the line's place may be beneath the
-- report's place as well as beneath a place it supplies on the report's date.
create or replace function public.count_line_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  r      public.daily_report;
  v      text;
  v_kind text;
  v_val  numeric;
  v_ids  uuid[];
  v_id   uuid;
begin
  v_ids := array_remove(array[(p_old ->> 'report_id')::uuid, (p_new ->> 'report_id')::uuid], null);
  foreach v_id in array (select coalesce(array_agg(distinct x), '{}') from unnest(v_ids) x) loop
    r := private.daily_report_of(v_id);
    if r.id is null then
      continue;  -- unknown report: the foreign key answers
    end if;
    v := private.daily_day_refusal(r.place_id, r.report_date);
    if v is not null then return v; end if;
    if private.submitted_earlier(r.status, r.submitted_at) and not private.reason_given() then
      return 'reason_required';
    end if;
  end loop;

  if p_op = 'delete' or p_new ->> 'deleted_at' is not null then
    return null;
  end if;

  r := private.daily_report_of((p_new ->> 'report_id')::uuid);
  if r.id is not null and p_new ->> 'place_id' is not null then
    if not exists (select 1 from public.place p join public.place_type pt on pt.key = p.type_key
                    where p.id = (p_new ->> 'place_id')::uuid and pt.counted) then
      return 'not_counted_place';
    end if;
    if not exists (
         select 1
           from public.place_closure c
          where c.ancestor_id = r.place_id
            and c.descendant_id = (p_new ->> 'place_id')::uuid
            and c.depth > 0)
       and not exists (
         select 1
           from public.place_link l
           join public.place_closure c
             on c.ancestor_id = l.to_place_id and c.descendant_id = (p_new ->> 'place_id')::uuid
          where l.kind = 'supplies'
            and l.from_place_id = r.place_id
            and l.deleted_at is null
            and l.valid_from <= r.report_date
            and (l.valid_to is null or l.valid_to >= r.report_date)) then
      return 'not_supplied';
    end if;
  end if;

  select value_kind into v_kind from public.metric where key = p_new ->> 'metric_key';
  v_val := (p_new ->> 'value')::numeric;
  if v_kind = 'int' and v_val is not null and v_val <> trunc(v_val) then
    return 'not_whole_number';
  end if;
  return null;
end;
$$;
