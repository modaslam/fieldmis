-- T22 alerts (data model section 6: alert, notification, how each is raised)
--
--   raise_missing_entries(p_now)               pg_cron, every 30 minutes
--   check_low_stock(place, item, p_now)        on a stock movement write, and nightly
--   check_high_usage(report, p_now)            when a submitted report or its data changes
--   check_over_target(report, p_now)           when a submitted report or its data changes
--
-- Each is idempotent through the alert's unique key: a re-run finds the alert
-- it raised before and leaves it, and resolves it once the condition has
-- cleared. An alert that comes back after being resolved is opened again
-- (same row) and notifies again.
--
-- Every new or re-opened alert notifies the users with daily.enter at the
-- place (missing_entry and low_stock only) and those with watch.view at it
-- (an assignment at or above it). A notification holds no words: its title
-- is a translation key (alert.<kind>) and its body a JSON object of the values
-- the message needs (place_id, item_id, day, ref_id and the alert's details),
-- so the app words it in the reader's language.
--
-- The checks run from deferred constraint triggers, at commit: by then a
-- sync_push batch has written the report, its count lines and its movements,
-- so a check never sees half a day and never raises an alert it would take
-- back a moment later.

-- ------------------------------------------------------------- alert

create table public.alert (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('missing_entry', 'low_stock', 'high_usage',
                                             'invoice_flag', 'over_target')),
  place_id    uuid not null references public.place (id),
  item_id     uuid references public.item (id),
  day         date,
  ref_id      uuid,
  details     jsonb not null default '{}',
  status      text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  constraint alert_key unique nulls not distinct (kind, place_id, item_id, day, ref_id),
  check ((status = 'resolved') = (resolved_at is not null))
);

alter table public.alert enable row level security;
revoke all on public.alert from anon, authenticated;
grant select, update on public.alert to authenticated;
create index alert_place_idx on public.alert (place_id, status);
create index alert_open_idx on public.alert (kind) where status <> 'resolved';

create policy alert_read on public.alert
  for select to authenticated
  using (public.can('watch.view', place_id)
         or (kind in ('missing_entry', 'low_stock') and public.can('daily.enter', place_id)));

-- watch.view acknowledges; the trigger below allows nothing else
create policy alert_update on public.alert
  for update to authenticated
  using (public.can('watch.view', place_id)) with check (public.can('watch.view', place_id));

-- Alerts are raised and resolved by the functions here (running as their
-- owner). A signed-in user may only move an open alert to acknowledged.
create or replace function private.alert_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user in ('authenticated', 'anon', 'sync_writer')
     and ((to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status')
          or old.status <> 'open' or new.status <> 'acknowledged') then
    raise exception 'alert %: only an open alert can be acknowledged', old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke all on function private.alert_guard() from public, anon, authenticated;

create trigger alert_guard
  before update on public.alert
  for each row execute function private.alert_guard();

select public.add_audit('public.alert');

-- ------------------------------------------------------------- notification

create table public.notification (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references public.profile (id),
  alert_id uuid references public.alert (id),
  title    text not null,
  body     text not null,
  read_at  timestamptz
);

select public.add_sync_columns('public.notification');
alter table public.notification enable row level security;
revoke all on public.notification from anon;
create index notification_user_idx on public.notification (user_id, created_at);
create index notification_alert_idx on public.notification (alert_id);

create policy notification_read on public.notification
  for select to authenticated using (user_id = auth.uid());
create policy notification_update on public.notification
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Through sync_push the user may only mark their notification read (or
-- unread). Notifications are created here, never by the app.
create or replace function public.notification_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when p_op <> 'upsert' or p_old is null then 'read_only'
    when jsonb_build_array(p_old -> 'user_id', p_old -> 'alert_id', p_old -> 'title',
                           p_old -> 'body', p_old -> 'deleted_at')
         is distinct from
         jsonb_build_array(p_new -> 'user_id', p_new -> 'alert_id', p_new -> 'title',
                           p_new -> 'body', p_new -> 'deleted_at') then 'read_only'
  end;
$$;

revoke all on function public.notification_write_rule(text, jsonb, jsonb) from public, anon;
grant execute on function public.notification_write_rule(text, jsonb, jsonb) to authenticated;

-- The same rule for a signed-in writer on any other path.
create or replace function private.notification_enforce()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if current_user in ('authenticated', 'anon', 'sync_writer') then
    v := public.notification_write_rule('upsert',
           case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'notification refused: %', v using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.notification_enforce() from public, anon, authenticated;

create trigger notification_enforce
  before insert or update on public.notification
  for each row execute function private.notification_enforce();

select public.sync_register('public.notification', 'transaction', null, null, 'created_at',
                            'public.notification_write_rule');

-- ------------------------------------------------------------- audit

-- As in 20261218000018, plus alert, read with watch.view at its place.
create or replace function public.audit_read_permission(p_table text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_table in ('place', 'place_link', 'place_target', 'calendar_exception', 'assignment', 'profile') then null
    when p_table = 'menu_option' then null
    when p_table in ('item_place_setting', 'item_price', 'vendor', 'vendor_category') then null
    when p_table in ('daily_report', 'count_line') then 'daily.view'
    when p_table = 'stock_movement' then 'stock.view'
    when p_table = 'alert' then 'watch.view'
    else 'unlisted' end;
$$;

-- ------------------------------------------------------------- raising and resolving

-- Users who hold p_permission at p_place_id: can() for someone else. Same
-- assignments, same supplies links.
create or replace function private.users_with(p_permission text, p_place_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select distinct a.user_id
    from public.assignment a
    join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
    join public.place ap on ap.id = a.place_id and ap.deleted_at is null
    join public.role_permission rp on rp.role_key = a.role_key and rp.permission = p_permission
   where a.deleted_at is null
     and (exists (select 1 from public.place_closure c
                   where c.ancestor_id = a.place_id and c.descendant_id = p_place_id)
          or exists (select 1
                       from public.place_link l
                       join public.place_closure c
                         on c.ancestor_id = l.to_place_id and c.descendant_id = p_place_id
                      where l.kind = 'supplies'
                        and l.from_place_id = a.place_id
                        and l.deleted_at is null
                        and l.valid_from <= public.place_today(l.to_place_id)
                        and (l.valid_to is null or l.valid_to >= public.place_today(l.to_place_id))));
$$;

revoke all on function private.users_with(text, uuid) from public, anon, authenticated;

-- Opens the alert with this key, or leaves it open with fresh details.
-- Notifies when the alert is new or was resolved. Returns the alert's id.
create or replace function private.raise_alert(p_kind text, p_place_id uuid, p_item_id uuid,
                                               p_day date, p_ref_id uuid, p_details jsonb,
                                               p_now timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_status text;
  v_details jsonb;
begin
  insert into public.alert (kind, place_id, item_id, day, ref_id, details, created_at)
  values (p_kind, p_place_id, p_item_id, p_day, p_ref_id, p_details, p_now)
  on conflict on constraint alert_key do nothing
  returning id into v_id;

  if v_id is null then
    select a.id, a.status, a.details into v_id, v_status, v_details
      from public.alert a
     where a.kind = p_kind and a.place_id = p_place_id
       and a.item_id is not distinct from p_item_id
       and a.day is not distinct from p_day
       and a.ref_id is not distinct from p_ref_id
       for update;
    if v_status = 'resolved' then
      update public.alert set status = 'open', resolved_at = null, details = p_details
       where id = v_id;
    else
      if v_details is distinct from p_details then
        update public.alert set details = p_details where id = v_id;
      end if;
      return v_id;   -- still open: already notified
    end if;
  end if;

  insert into public.notification (user_id, alert_id, title, body)
  select u, v_id, 'alert.' || p_kind,
         (jsonb_build_object('place_id', p_place_id, 'item_id', p_item_id,
                             'day', p_day, 'ref_id', p_ref_id) || p_details)::text
    from (select private.users_with('watch.view', p_place_id) as u
          union
          select private.users_with('daily.enter', p_place_id)
           where p_kind in ('missing_entry', 'low_stock')) r;

  return v_id;
end;
$$;

revoke all on function private.raise_alert(text, uuid, uuid, date, uuid, jsonb, timestamptz)
  from public, anon, authenticated;

-- ------------------------------------------------------------- missing entries

-- For each active daily-reporting place, today and yesterday at the place:
-- a working day whose cut-off (app_setting entry_cutoff_time, in the place's
-- time zone; end of day when unset) has passed without a submitted report
-- gets a missing_entry alert. Every unresolved missing_entry whose day now has
-- a submitted report, or is no longer a working day, is resolved. Yesterday is
-- looked at too so a day is still caught if the run at its cut-off was missed.
-- Returns the number of alerts raised (new or re-opened).
create or replace function public.raise_missing_entries(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cutoff interval := coalesce(
    (select (value #>> '{}')::time - time '00:00' from public.app_setting
      where key = 'entry_cutoff_time'),
    interval '24 hours');
  v_count int := 0;
  r record;
begin
  update public.alert a
     set status = 'resolved', resolved_at = p_now
   where a.kind = 'missing_entry'
     and a.status <> 'resolved'
     and (exists (select 1 from public.daily_report d
                   where d.place_id = a.place_id and d.report_date = a.day
                     and d.status = 'submitted' and d.deleted_at is null)
          or not public.is_working_day(a.place_id, a.day));

  for r in
    with places as (
      select p.id,
             (p_now at time zone coalesce(public.place_setting(p.id, 'timezone'), 'UTC')) as local_now
        from public.place p
        join public.place_type t on t.key = p.type_key and t.reports_daily
       where p.active and p.deleted_at is null
    ), days as (
      select pl.id as place_id, (pl.local_now::date - k) as day, pl.local_now
        from places pl cross join (values (0), (1)) as back(k)
    )
    select d.place_id, d.day
      from days d
     where d.day + v_cutoff <= d.local_now
       and public.is_working_day(d.place_id, d.day)
       and not exists (select 1 from public.daily_report x
                        where x.place_id = d.place_id and x.report_date = d.day
                          and x.status = 'submitted' and x.deleted_at is null)
       and not exists (select 1 from public.alert a
                        where a.kind = 'missing_entry' and a.place_id = d.place_id
                          and a.day = d.day and a.item_id is null and a.ref_id is null
                          and a.status <> 'resolved')
  loop
    perform private.raise_alert('missing_entry', r.place_id, null, r.day, null,
                                jsonb_build_object('cutoff', to_char(v_cutoff, 'HH24:MI')),
                                p_now);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.raise_missing_entries(timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------- low stock

-- Low: the place holds the item (at least one live movement there), a reorder
-- level reaches it (item_setting, nearest place at or above), and the balance
-- is below it. Otherwise any open low_stock alert for the pair is resolved.
-- Returns whether the pair is low.
create or replace function public.check_low_stock(p_place_id uuid, p_item_id uuid,
                                                  p_now timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance numeric;
  v_count   int;
  v_level   numeric;
  v_low     boolean;
begin
  select coalesce(sum(m.qty), 0), count(*) into v_balance, v_count
    from public.stock_movement m
   where m.place_id = p_place_id and m.item_id = p_item_id and m.deleted_at is null;
  v_level := public.item_setting(p_item_id, p_place_id, 'reorder_level');

  v_low := v_count > 0 and v_level is not null and v_balance < v_level
           and exists (select 1 from public.item i where i.id = p_item_id and i.active)
           and exists (select 1 from public.place p
                         join public.place_type t on t.key = p.type_key and t.holds_stock
                        where p.id = p_place_id and p.active and p.deleted_at is null);

  if v_low then
    perform private.raise_alert('low_stock', p_place_id, p_item_id, null, null,
                                jsonb_build_object('balance', v_balance, 'reorder_level', v_level),
                                p_now);
  else
    update public.alert
       set status = 'resolved', resolved_at = p_now
     where kind = 'low_stock' and place_id = p_place_id and item_id = p_item_id
       and day is null and ref_id is null and status <> 'resolved';
  end if;
  return v_low;
end;
$$;

revoke all on function public.check_low_stock(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------- high usage

-- For each item consumed at the report's place on its day: the day's use per
-- unit counted (the first active metric by sort, meals served; the raw amount
-- on a day with none counted), against the mean of the same figure over the
-- previous 28 working days with data (a submitted report and some of the item
-- used). Needs at least 7 such days. Raised when above the factor times the
-- mean; the factor is the item's high_usage_factor (nearest place at or
-- above), else app_setting default_high_usage_factor. Alerts of the report no
-- longer above (or of a report no longer submitted) are resolved. Returns the
-- number of open high_usage alerts for the report.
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
      ), rate as (
        select u.item_id, u.day, u.qty, c.n,
               case when coalesce(c.n, 0) > 0 then u.qty / c.n else u.qty end as v
          from used u left join counted c on c.day = u.day
      ), today as (
        select * from rate where day = v_report.report_date
      )
      select t.item_id, t.qty, t.n, t.v, h.days, h.mean,
             coalesce(public.item_setting(t.item_id, v_report.place_id, 'high_usage_factor'),
                      v_default) as factor
        from today t
        cross join lateral (
          select count(*)::int as days, avg(p.v) as mean
            from (select x.v
                    from rate x
                   where x.item_id = t.item_id
                     and x.day < v_report.report_date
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
          jsonb_build_object('used', r.qty, 'counted', r.n, 'rate', round(r.v, 3),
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

revoke all on function public.check_high_usage(uuid, timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------- over target

-- Per counted place on the report: a metric with a target counted above that
-- place's target valid on the report's day raises over_target at that place.
-- The rest of the report's over_target alerts are resolved. Returns the
-- number of open over_target alerts for the report.
create or replace function public.check_over_target(p_report_id uuid, p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_report public.daily_report;
  v_raised uuid[] := '{}';
  r record;
begin
  select * into v_report from public.daily_report where id = p_report_id;

  if found and v_report.status = 'submitted' and v_report.deleted_at is null then
    for r in
      select o.place_id,
             jsonb_agg(jsonb_build_object('metric', o.metric_key, 'value', o.value, 'target', o.target)
                       order by o.metric_key) as lines
        from (select cl.place_id, cl.metric_key, sum(cl.value) as value, max(pt.value) as target
                from public.count_line cl
                join public.metric m on m.key = cl.metric_key and m.target_key is not null
                join public.place_target pt
                  on pt.place_id = cl.place_id and pt.target_key = m.target_key
                 and pt.deleted_at is null
                 and pt.valid_from <= v_report.report_date
                 and (pt.valid_to is null or pt.valid_to >= v_report.report_date)
               where cl.report_id = p_report_id and cl.deleted_at is null
               group by cl.place_id, cl.metric_key
              having sum(cl.value) > max(pt.value)) o
       group by o.place_id
    loop
      v_raised := v_raised || private.raise_alert(
        'over_target', r.place_id, null, v_report.report_date, p_report_id,
        jsonb_build_object('lines', r.lines), p_now);
    end loop;
  end if;

  update public.alert
     set status = 'resolved', resolved_at = p_now
   where kind = 'over_target' and ref_id = p_report_id and status <> 'resolved'
     and id <> all (v_raised);

  return coalesce(array_length(v_raised, 1), 0);
end;
$$;

revoke all on function public.check_over_target(uuid, timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------- wiring: triggers

-- A report submitted (or changed, or deleted, once submitted): its missing
-- entry is resolved and the two report checks run.
create or replace function private.alert_on_report()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.daily_report;
begin
  if tg_op = 'INSERT' and new.status <> 'submitted' then
    return null;   -- a draft: nothing to check yet
  end if;
  select * into v from public.daily_report where id = new.id;   -- as it is at commit
  if v.status = 'submitted' and v.deleted_at is null then
    update public.alert
       set status = 'resolved', resolved_at = now()
     where kind = 'missing_entry' and place_id = v.place_id and day = v.report_date
       and status <> 'resolved';
  end if;
  perform public.check_high_usage(new.id);
  perform public.check_over_target(new.id);
  return null;
end;
$$;

revoke all on function private.alert_on_report() from public, anon, authenticated;

create constraint trigger alert_on_report
  after insert or update on public.daily_report
  deferrable initially deferred
  for each row execute function private.alert_on_report();

-- A count line written on a submitted report: both report checks again.
create or replace function private.alert_on_count_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.daily_report where id = new.report_id and status = 'submitted') then
    perform public.check_high_usage(new.report_id);
    perform public.check_over_target(new.report_id);
  end if;
  return null;
end;
$$;

revoke all on function private.alert_on_count_line() from public, anon, authenticated;

create constraint trigger alert_on_count_line
  after insert or update on public.count_line
  deferrable initially deferred
  for each row execute function private.alert_on_count_line();

-- A movement written: low stock for its place and item (and the old pair if
-- it moved); and a consumption on a submitted report re-checks its usage.
create or replace function private.alert_on_movement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_low_stock(new.place_id, new.item_id);
  if tg_op = 'UPDATE' and (old.place_id, old.item_id) is distinct from (new.place_id, new.item_id) then
    perform public.check_low_stock(old.place_id, old.item_id);
  end if;
  if new.report_id is not null and new.kind = 'consumption'
     and exists (select 1 from public.daily_report where id = new.report_id and status = 'submitted') then
    perform public.check_high_usage(new.report_id);
  end if;
  return null;
end;
$$;

revoke all on function private.alert_on_movement() from public, anon, authenticated;

create constraint trigger alert_on_movement
  after insert or update on public.stock_movement
  deferrable initially deferred
  for each row execute function private.alert_on_movement();

-- ------------------------------------------------------------- wiring: pg_cron

create extension if not exists pg_cron with schema pg_catalog;

-- cron.schedule with an existing name replaces that job
select cron.schedule('raise-missing-entries', '*/30 * * * *',
                     $$select public.raise_missing_entries()$$);

-- Nightly, for a reorder level changed without a movement: every pair with
-- a live movement or an unresolved low_stock alert.
select cron.schedule('check-low-stock', '15 0 * * *',
                     $$select public.check_low_stock(s.place_id, s.item_id)
                         from (select place_id, item_id from public.stock_movement where deleted_at is null
                               union
                               select place_id, item_id from public.alert
                                where kind = 'low_stock' and status <> 'resolved') s$$);

-- ------------------------------------------------------------- the frozen clock

-- For pgTAP: the instant at which the place's wall clock shows p_local, to
-- pass as p_now. Usage: select public.raise_missing_entries(
--   tests.local_time('<kitchen>', '2026-03-03 18:00'));
create or replace function tests.local_time(p_place_id uuid, p_local timestamp)
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
  select p_local at time zone coalesce(public.place_setting(p_place_id, 'timezone'), 'UTC');
$$;

revoke all on function tests.local_time(uuid, timestamp) from public, anon, authenticated;
