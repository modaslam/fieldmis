-- T22 follow-up: missing entries over the correction window
--
-- raise_missing_entries looked at today and yesterday only, so a day that
-- became a working day after the fact (a closed exception removed or turned
-- open, an open exception added, working_weekdays changed on the place or
-- above it) was never flagged. It now looks back over the days a chef can
-- still enter: app_setting correction_window_days (3 when unset, as the
-- daily report's edit rule reads it), at least yesterday, at most 14 days.
-- Older days are refused as outside_correction_window, so an alert for them
-- could not be acted on; the calendar screen still shows them as missing.
-- The run catches every cause of change without a trigger for each, at the
-- cost of a delay of up to 30 minutes.

-- Days before today that raise_missing_entries looks at.
create or replace function private.missing_entry_lookback()
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select least(14, greatest(1, coalesce((select (value #>> '{}')::int from public.app_setting
                                          where key = 'correction_window_days'), 3)));
$$;

revoke all on function private.missing_entry_lookback() from public, anon, authenticated;

-- As in 20261218000023, over today and the lookback days before it.
create or replace function public.raise_missing_entries(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_back  int := private.missing_entry_lookback();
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
      from places pl cross join generate_series(0, v_back) as back(k)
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
