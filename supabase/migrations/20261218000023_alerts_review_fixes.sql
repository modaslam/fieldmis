-- T22 review fixes
--
--  1. A failing alert check no longer undoes the user's writes. The checks
--     run at commit, outside sync_push's per-mutation subtransactions, so one
--     error (a malformed setting, say) rolled back the whole push and the
--     device retried it forever. Each trigger now runs its checks in a block
--     of its own: on error the checks' writes are undone, a warning is
--     logged, and the user's data is kept.
--  2. check_high_usage compares like with like. A day with meals counted is
--     judged per meal against the per-meal figures of history days that had
--     meals counted; a day with none is judged on the raw amount against the
--     raw amounts of history days. Mixing the two made almost every day
--     without counts look high.
--  3. Alert writes are the system's, not the caller's. The checks ran inside
--     the user's transaction, so the audit log named the user (and their last
--     mutation) as the author of every alert change, and notifications were
--     stamped as created by them. The triggers now clear the caller's
--     identity, reason and mutation id while the checks run and put them back
--     afterwards.
--  4. Any change to a day's consumption re-checks its usage: the old and the
--     new row, whatever their report_id, whenever either is a consumption.
--     check_high_usage sums every consumption at the place on the day, so a
--     change of kind, of report_id, or a consumption without report_id could
--     leave an alert stale or a high day unchecked.
--  5. A day that loses its submitted report (the report is deleted, moved to
--     another day or place, or unsubmitted) is checked again for a missing
--     entry at once, however old the day. raise_missing_entries looks only
--     at today and yesterday, so such a day was never flagged again.

-- ------------------------------------------------------------- 3. system context

-- Clears the caller's identity, reason and mutation id for this transaction
-- and returns them, so private.end_system() can put them back.
create or replace function private.begin_system()
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_saved jsonb := '{}';
  k text;
begin
  foreach k in array array['request.jwt.claim.sub', 'request.jwt.claims', 'app.mutation_id', 'app.reason'] loop
    v_saved := v_saved || jsonb_build_object(k, current_setting(k, true));
    perform set_config(k, '', true);
  end loop;
  return v_saved;
end;
$$;

create or replace function private.end_system(p_saved jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  k text;
begin
  for k in select jsonb_object_keys(p_saved) loop
    perform set_config(k, coalesce(p_saved ->> k, ''), true);
  end loop;
end;
$$;

revoke all on function private.begin_system() from public, anon, authenticated;
revoke all on function private.end_system(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------- 5. missing entry for one day

-- The cut-off after the start of a day: app_setting entry_cutoff_time, else
-- the end of the day.
create or replace function private.entry_cutoff()
returns interval
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select (value #>> '{}')::time - time '00:00' from public.app_setting
                    where key = 'entry_cutoff_time'),
                  interval '24 hours');
$$;

revoke all on function private.entry_cutoff() from public, anon, authenticated;

-- True when the day is missing at the place at p_now: an active
-- daily-reporting place, a working day, its cut-off passed in the place's
-- time zone, and no submitted report.
create or replace function private.missing_entry_due(p_place_id uuid, p_day date, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.place p
                   join public.place_type t on t.key = p.type_key and t.reports_daily
                  where p.id = p_place_id and p.active and p.deleted_at is null)
     and p_day + private.entry_cutoff()
           <= (p_now at time zone coalesce(public.place_setting(p_place_id, 'timezone'), 'UTC'))
     and public.is_working_day(p_place_id, p_day)
     and not exists (select 1 from public.daily_report x
                      where x.place_id = p_place_id and x.report_date = p_day
                        and x.status = 'submitted' and x.deleted_at is null);
$$;

revoke all on function private.missing_entry_due(uuid, date, timestamptz) from public, anon, authenticated;

-- Raises or resolves the missing_entry alert of one place and day.
create or replace function private.check_missing_entry(p_place_id uuid, p_day date, p_now timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if private.missing_entry_due(p_place_id, p_day, p_now) then
    perform private.raise_alert('missing_entry', p_place_id, null, p_day, null,
                                jsonb_build_object('cutoff', to_char(private.entry_cutoff(), 'HH24:MI')),
                                p_now);
    return true;
  end if;
  update public.alert
     set status = 'resolved', resolved_at = p_now
   where kind = 'missing_entry' and place_id = p_place_id and day = p_day
     and item_id is null and ref_id is null and status <> 'resolved';
  return false;
end;
$$;

revoke all on function private.check_missing_entry(uuid, date, timestamptz) from public, anon, authenticated;

-- As in 20261218000022, with the rule in private.missing_entry_due().
create or replace function public.raise_missing_entries(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int := 0;
  r record;
begin
  update public.alert a
     set status = 'resolved', resolved_at = p_now
   where a.kind = 'missing_entry'
     and a.status <> 'resolved'
     and not private.missing_entry_due(a.place_id, a.day, p_now);

  for r in
    with places as (
      select p.id,
             (p_now at time zone coalesce(public.place_setting(p.id, 'timezone'), 'UTC'))::date as local_day
        from public.place p
        join public.place_type t on t.key = p.type_key and t.reports_daily
       where p.active and p.deleted_at is null
    )
    select pl.id as place_id, pl.local_day - back.k as day
      from places pl cross join (values (0), (1)) as back(k)
     where private.missing_entry_due(pl.id, pl.local_day - back.k, p_now)
       and not exists (select 1 from public.alert a
                        where a.kind = 'missing_entry' and a.place_id = pl.id
                          and a.day = pl.local_day - back.k and a.item_id is null
                          and a.ref_id is null and a.status <> 'resolved')
  loop
    perform private.check_missing_entry(r.place_id, r.day, p_now);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ------------------------------------------------------------- 2. high usage, like with like

-- As in 20261218000022, but a day with units counted is set against history
-- days with units counted, per unit; a day with none against history days'
-- raw amounts. details.basis says which ('per_meal' or 'raw').
create or replace function public.check_high_usage(p_report_id uuid, p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_report  public.daily_report;
  v_metric  text;
  v_default numeric;
  v_raised  uuid[] := '{}';
  r record;
begin
  select * into v_report from public.daily_report where id = p_report_id;

  if found and v_report.status = 'submitted' and v_report.deleted_at is null then
    select m.key into v_metric from public.metric m where m.active order by m.sort, m.key limit 1;
    v_default := (select (value #>> '{}')::numeric from public.app_setting
                   where key = 'default_high_usage_factor');

    for r in
      with used as (   -- consumption per item and day at the place
        select m.item_id, m.movement_date as day, -sum(m.qty) as qty
          from public.stock_movement m
         where m.place_id = v_report.place_id and m.kind = 'consumption' and m.deleted_at is null
           and m.movement_date <= v_report.report_date
         group by m.item_id, m.movement_date
        having -sum(m.qty) > 0
      ), counted as (  -- units counted per day on the place's submitted reports
        select d.report_date as day, sum(cl.value) as n
          from public.daily_report d
          join public.count_line cl on cl.report_id = d.id and cl.deleted_at is null
                                   and cl.metric_key = v_metric
         where d.place_id = v_report.place_id and d.status = 'submitted' and d.deleted_at is null
           and d.report_date <= v_report.report_date
         group by d.report_date
        having sum(cl.value) > 0
      ), rate as (
        select u.item_id, u.day, u.qty, c.n
          from used u left join counted c on c.day = u.day
      ), today as (
        select t.*, (t.n is not null) as per_meal,
               case when t.n is not null then t.qty / t.n else t.qty end as v
          from rate t where t.day = v_report.report_date
      )
      select t.item_id, t.qty, t.n, t.v, t.per_meal, h.days, h.mean,
             coalesce(public.item_setting(t.item_id, v_report.place_id, 'high_usage_factor'),
                      v_default) as factor
        from today t
        cross join lateral (
          select count(*)::int as days, avg(p.v) as mean
            from (select case when t.per_meal then x.qty / x.n else x.qty end as v
                    from rate x
                   where x.item_id = t.item_id
                     and x.day < v_report.report_date
                     and (not t.per_meal or x.n is not null)
                     and exists (select 1 from public.daily_report d
                                  where d.place_id = v_report.place_id and d.report_date = x.day
                                    and d.status = 'submitted' and d.deleted_at is null)
                     and public.is_working_day(v_report.place_id, x.day)
                   order by x.day desc
                   limit 28) p
        ) h
    loop
      if r.days >= 7 and r.factor is not null and r.mean > 0 and r.v > r.factor * r.mean then
        v_raised := v_raised || private.raise_alert(
          'high_usage', v_report.place_id, r.item_id, v_report.report_date, p_report_id,
          jsonb_build_object('basis', case when r.per_meal then 'per_meal' else 'raw' end,
                             'used', r.qty, 'counted', r.n, 'rate', round(r.v, 3),
                             'mean', round(r.mean, 3), 'factor', r.factor, 'days', r.days),
          p_now);
      end if;
    end loop;
  end if;

  update public.alert
     set status = 'resolved', resolved_at = p_now
   where kind = 'high_usage' and ref_id = p_report_id and status <> 'resolved'
     and id <> all (v_raised);

  return coalesce(array_length(v_raised, 1), 0);
end;
$$;

-- ------------------------------------------------------------- 4. usage of a place and day

-- Re-checks the usage of each submitted report of the place on the day.
create or replace function private.recheck_usage(p_place_id uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v uuid;
begin
  for v in select d.id from public.daily_report d
            where d.place_id = p_place_id and d.report_date = p_day
              and d.status = 'submitted' and d.deleted_at is null loop
    perform public.check_high_usage(v);
  end loop;
end;
$$;

revoke all on function private.recheck_usage(uuid, date) from public, anon, authenticated;

-- ------------------------------------------------------------- the triggers

-- As in 20261218000022, plus: the day a submitted report leaves is checked
-- for a missing entry; run as the system; an error is logged, not raised.
create or replace function private.alert_on_report()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v       public.daily_report;
  v_saved jsonb;
begin
  if tg_op = 'INSERT' and new.status <> 'submitted' then
    return null;   -- a draft: nothing to check yet
  end if;
  v_saved := private.begin_system();
  begin
    select * into v from public.daily_report where id = new.id;   -- as it is at commit
    if v.status = 'submitted' and v.deleted_at is null then
      perform private.check_missing_entry(v.place_id, v.report_date, now());
    end if;
    if tg_op = 'UPDATE' and old.status = 'submitted' and old.deleted_at is null
       and not (v.status = 'submitted' and v.deleted_at is null
                and v.place_id = old.place_id and v.report_date = old.report_date) then
      perform private.check_missing_entry(old.place_id, old.report_date, now());
    end if;
    perform public.check_high_usage(new.id);
    perform public.check_over_target(new.id);
  exception when others then
    raise warning 'alert checks for daily_report % failed: % (%)', new.id, sqlerrm, sqlstate;
  end;
  perform private.end_system(v_saved);
  return null;
end;
$$;

create or replace function private.alert_on_count_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_saved jsonb;
begin
  if not exists (select 1 from public.daily_report where id = new.report_id and status = 'submitted') then
    return null;
  end if;
  v_saved := private.begin_system();
  begin
    perform public.check_high_usage(new.report_id);
    perform public.check_over_target(new.report_id);
  exception when others then
    raise warning 'alert checks for count_line % failed: % (%)', new.id, sqlerrm, sqlstate;
  end;
  perform private.end_system(v_saved);
  return null;
end;
$$;

create or replace function private.alert_on_movement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_saved jsonb := private.begin_system();
begin
  begin
    perform public.check_low_stock(new.place_id, new.item_id);
    if tg_op = 'UPDATE' and (old.place_id, old.item_id) is distinct from (new.place_id, new.item_id) then
      perform public.check_low_stock(old.place_id, old.item_id);
    end if;
    if new.kind = 'consumption' then
      perform private.recheck_usage(new.place_id, new.movement_date);
    end if;
    if tg_op = 'UPDATE' and old.kind = 'consumption'
       and (old.place_id, old.movement_date, new.kind) is distinct from
           (new.place_id, new.movement_date, 'consumption') then
      perform private.recheck_usage(old.place_id, old.movement_date);
    end if;
  exception when others then
    raise warning 'alert checks for stock_movement % failed: % (%)', new.id, sqlerrm, sqlstate;
  end;
  perform private.end_system(v_saved);
  return null;
end;
$$;
