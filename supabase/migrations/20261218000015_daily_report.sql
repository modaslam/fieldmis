-- T13 daily report tables and rules (data model section 3, spec section 4.2)
--
-- metric, menu_option, daily_report, count_line. The edit rules of data model
-- section 3 live in one function per table, used twice: as the table's write
-- rule in the sync registry (sync_push answers "refused" with a fixed code)
-- and by a trigger, so no other path for a signed-in user can skip them.
-- Refusal codes (for the app to translate):
--   not_permitted              no daily.enter or daily.correct at the report's place
--   not_reporting_place        the report's place is not of a type that reports daily
--   future_date                report_date is after today at the place
--   outside_correction_window  daily.enter only, and the day is older than the window
--   reason_required            the report is submitted and no reason came with the change
--   cannot_unsubmit            a submitted report cannot go back to draft
--   not_counted_place          a count line's place is not of a counted type
--   not_supplied               the report's place did not supply the line's place that day
--   not_whole_number           a whole-number metric got a fraction

-- ------------------------------------------------------------- registry: dates through a lookup

-- A transaction table whose date is not one of its own columns (count_line:
-- the date is its report's) names a function (row jsonb) returns date, as
-- place_lookup does for places. sync_pull and sync_ids keep the 60-day window
-- through it.
alter table public.sync_table add column date_lookup text;
alter table public.sync_table drop constraint sync_table_check1;
alter table public.sync_table add constraint sync_table_date_check
  check ((kind = 'transaction') = (num_nonnulls(date_column, date_lookup) = 1));

create or replace function public.sync_row_filter(t public.sync_table)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when t.kind <> 'transaction' then 'true'
              when t.date_column is not null then format('r.%I >= current_date - 60', t.date_column)
              else format('%s(to_jsonb(r)) >= current_date - 60', t.date_lookup) end;
$$;

drop function public.sync_register(regclass, text, text, text, text, text);

-- As in 20261218000013, plus p_date_lookup.
create or replace function public.sync_register(
  p_table        regclass,
  p_kind         text,
  p_place_column text default null,
  p_place_lookup text default null,
  p_date_column  text default null,
  p_write_rule   text default null,
  p_date_lookup  text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_missing text;
  v_rule text;
  v_lookup text;
begin
  select c.relname into v_name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.oid = p_table and n.nspname = 'public';
  if v_name is null then
    raise exception 'sync_register: % is not a table in public', p_table;
  end if;

  select string_agg(col, ', ') into v_missing
    from unnest(array['id', 'updated_at', 'version', 'deleted_at',
                      p_place_column, p_date_column]) col
   where col is not null
     and not exists (select 1 from pg_attribute a
                      where a.attrelid = p_table and a.attname = col
                        and a.attnum > 0 and not a.attisdropped);
  if v_missing is not null then
    raise exception 'sync_register: % lacks column(s) %', v_name, v_missing;
  end if;

  if not (select relrowsecurity from pg_class where oid = p_table) then
    raise exception 'sync_register: % has row-level security off', v_name;
  end if;

  if p_write_rule is not null then
    v_rule := to_regprocedure(p_write_rule || '(text, jsonb, jsonb)')::regproc::text;
    if v_rule is null then
      raise exception 'sync_register: no function %(text, jsonb, jsonb)', p_write_rule;
    end if;
  end if;

  if p_date_lookup is not null then
    select p.oid::regproc::text into v_lookup
      from pg_proc p
     where p.oid = to_regprocedure(p_date_lookup || '(jsonb)')
       and p.prorettype = 'date'::regtype;
    if v_lookup is null then
      raise exception 'sync_register: no function %(jsonb) returning date', p_date_lookup;
    end if;
  end if;

  insert into public.sync_table (table_name, kind, place_column, place_lookup, date_column,
                                 date_lookup, write_rule, sort)
  values (v_name, p_kind, p_place_column, p_place_lookup, p_date_column, v_lookup, v_rule,
          coalesce((select max(sort) from public.sync_table), 0) + 1)
  on conflict (table_name) do update
     set kind = excluded.kind,
         place_column = excluded.place_column,
         place_lookup = excluded.place_lookup,
         date_column = excluded.date_column,
         date_lookup = excluded.date_lookup,
         write_rule = excluded.write_rule;

  execute format('create index if not exists %I on %s (updated_at, id)',
                 v_name || '_sync_idx', p_table);

  execute format('revoke insert, update, delete, truncate on %s from authenticated', p_table);
  execute format('grant select, insert, update on %s to sync_writer', p_table);
end;
$$;

revoke all on function public.sync_register(regclass, text, text, text, text, text, text)
  from public, anon, authenticated;

-- ------------------------------------------------------------- metric

-- What is counted (meals_served). Programme-wide configuration, written by
-- the config loader; like place_type it needs admin.places everywhere.
create table public.metric (
  key              text primary key,
  label            text not null,
  value_kind       text not null check (value_kind in ('int', 'decimal')),
  counted_type_key text not null references public.place_type (key),
  target_key       text,
  sort             int not null default 0,
  active           boolean not null default true
);

alter table public.metric enable row level security;
revoke all on public.metric from anon;

create policy metric_read on public.metric
  for select to authenticated using (public.can(null, null));
create policy metric_insert on public.metric
  for insert to authenticated with check (public.can_everywhere('admin.places'));
create policy metric_update on public.metric
  for update to authenticated
  using (public.can_everywhere('admin.places')) with check (public.can_everywhere('admin.places'));
create policy metric_delete on public.metric
  for delete to authenticated using (public.can_everywhere('admin.places'));

-- ------------------------------------------------------------- menu_option

create table public.menu_option (
  id       uuid primary key,
  place_id uuid not null references public.place (id),
  name     text not null,
  active   boolean not null default true
);

select public.add_sync_columns('public.menu_option');
alter table public.menu_option enable row level security;
revoke all on public.menu_option from anon;
create index menu_option_place_idx on public.menu_option (place_id);

-- True when the caller has a live assignment at the place or anywhere beneath
-- it. A menu set for a country applies to the kitchens in it, whose chefs do
-- not reach the country itself.
create or replace function private.reaches_beneath(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.assignment a
      join public.profile pr on pr.id = a.user_id and pr.active and pr.deleted_at is null
      join public.place ap on ap.id = a.place_id and ap.deleted_at is null
      join public.place_closure c on c.descendant_id = a.place_id and c.ancestor_id = p_place_id
     where a.user_id = auth.uid()
       and a.deleted_at is null);
$$;

revoke all on function private.reaches_beneath(uuid) from public, anon;
grant execute on function private.reaches_beneath(uuid) to authenticated;

create policy menu_option_read on public.menu_option
  for select to authenticated
  using (public.can(null, place_id) or private.reaches_beneath(place_id));
create policy menu_option_insert on public.menu_option
  for insert to authenticated with check (public.can('admin.items', place_id));
create policy menu_option_update on public.menu_option
  for update to authenticated
  using (public.can('admin.items', place_id)) with check (public.can('admin.items', place_id));

-- ------------------------------------------------------------- daily_report

create table public.daily_report (
  id              uuid primary key,
  place_id        uuid not null references public.place (id),
  report_date     date not null,
  status          text not null default 'draft' check (status in ('draft', 'submitted')),
  menu_option_ids uuid[] not null default '{}',
  note            text,
  submitted_at    timestamptz,
  submitted_by    uuid
);

select public.add_sync_columns('public.daily_report');
alter table public.daily_report enable row level security;
revoke all on public.daily_report from anon;
create unique index daily_report_live_key on public.daily_report (place_id, report_date)
  where deleted_at is null;
create index daily_report_date_idx on public.daily_report (report_date);

-- submitted_at and submitted_by are the first submit's, set here; whatever
-- the device sends is ignored.
create or replace function public.daily_report_stamp_submit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.submitted_at is not null then
    new.submitted_at := old.submitted_at;
    new.submitted_by := old.submitted_by;
  elsif new.status = 'submitted' then
    new.submitted_at := now();
    new.submitted_by := auth.uid();
  else
    new.submitted_at := null;
    new.submitted_by := null;
  end if;
  return new;
end;
$$;

create trigger daily_report_stamp_submit
  before insert or update on public.daily_report
  for each row execute function public.daily_report_stamp_submit();

create policy daily_report_read on public.daily_report
  for select to authenticated using (public.can('daily.view', place_id));
create policy daily_report_insert on public.daily_report
  for insert to authenticated
  with check (public.can('daily.enter', place_id) or public.can('daily.correct', place_id));
create policy daily_report_update on public.daily_report
  for update to authenticated
  using (public.can('daily.enter', place_id) or public.can('daily.correct', place_id))
  with check (public.can('daily.enter', place_id) or public.can('daily.correct', place_id));

-- ------------------------------------------------------------- count_line

create table public.count_line (
  id         uuid primary key,
  report_id  uuid not null references public.daily_report (id),
  metric_key text not null references public.metric (key),
  place_id   uuid not null references public.place (id),
  value      numeric not null check (value >= 0)
);

select public.add_sync_columns('public.count_line');
alter table public.count_line enable row level security;
revoke all on public.count_line from anon;
create unique index count_line_live_key on public.count_line (report_id, metric_key, place_id)
  where deleted_at is null;
create index count_line_place_idx on public.count_line (place_id);

-- The report a line belongs to, read past row-level security: a teacher reads
-- a line at the school but not the kitchen's report.
create or replace function private.daily_report_of(p_report_id uuid)
returns public.daily_report
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from public.daily_report where id = p_report_id;
$$;

revoke all on function private.daily_report_of(uuid) from public, anon, authenticated;

-- The day of a count line, for the 60-day sync window.
create or replace function private.count_line_date(p_row jsonb)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select report_date from public.daily_report where id = (p_row ->> 'report_id')::uuid;
$$;

revoke all on function private.count_line_date(jsonb) from public, anon;
grant execute on function private.count_line_date(jsonb) to authenticated;

-- True when the caller may write the report's day at all (the rule checks the rest).
create or replace function private.can_write_report(p_report_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.daily_report r
                  where r.id = p_report_id
                    and (public.can('daily.enter', r.place_id) or public.can('daily.correct', r.place_id)));
$$;

revoke all on function private.can_write_report(uuid) from public, anon;
grant execute on function private.can_write_report(uuid) to authenticated;

create policy count_line_read on public.count_line
  for select to authenticated using (public.can('daily.view', place_id));
create policy count_line_insert on public.count_line
  for insert to authenticated with check (private.can_write_report(report_id));
create policy count_line_update on public.count_line
  for update to authenticated
  using (private.can_write_report(report_id)) with check (private.can_write_report(report_id));

-- ------------------------------------------------------------- the edit rules

-- Whether the caller may write the day p_date at place p_place_id: null when
-- yes, else the refusal code. Null place or date: the table's constraints answer.
create or replace function private.daily_day_refusal(p_place_id uuid, p_date date)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_today  date;
  v_window int;
begin
  if p_place_id is null or p_date is null then
    return null;
  end if;
  if not exists (select 1 from public.place p join public.place_type pt on pt.key = p.type_key
                  where p.id = p_place_id and pt.reports_daily) then
    return 'not_reporting_place';
  end if;
  v_today := public.place_today(p_place_id);
  if p_date > v_today then
    return 'future_date';
  end if;
  if public.can('daily.correct', p_place_id) then
    return null;
  end if;
  if not public.can('daily.enter', p_place_id) then
    return 'not_permitted';
  end if;
  v_window := coalesce((select (value #>> '{}')::int from public.app_setting
                         where key = 'correction_window_days'), 3);
  if p_date < v_today - v_window then
    return 'outside_correction_window';
  end if;
  return null;
end;
$$;

revoke all on function private.daily_day_refusal(uuid, date) from public, anon, authenticated;

-- A non-empty reason came with this write (set by sync_push).
create or replace function private.reason_given()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(btrim(current_setting('app.reason', true)), '') <> '';
$$;

revoke all on function private.reason_given() from public, anon, authenticated;

-- Write rule for daily_report (sync registry signature). The day as it was
-- and the day as it will be must both be writable by the caller.
create or replace function public.daily_report_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if p_old is not null then
    v := private.daily_day_refusal((p_old ->> 'place_id')::uuid, (p_old ->> 'report_date')::date);
    if v is not null then return v; end if;
  end if;
  v := private.daily_day_refusal((p_new ->> 'place_id')::uuid, (p_new ->> 'report_date')::date);
  if v is not null then return v; end if;

  if p_old ->> 'status' = 'submitted' then
    if p_new ->> 'status' = 'draft' and p_new ->> 'deleted_at' is null then
      return 'cannot_unsubmit';
    end if;
    if not private.reason_given() then
      return 'reason_required';
    end if;
  end if;
  return null;
end;
$$;

revoke all on function public.daily_report_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.daily_report_write_rule(text, jsonb, jsonb) to sync_writer;

-- Write rule for count_line. The report as it is now decides: its day must be
-- writable, and once it is submitted every line change needs a reason.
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
    if r.status = 'submitted' and not private.reason_given() then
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

revoke all on function public.count_line_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.count_line_write_rule(text, jsonb, jsonb) to sync_writer;

-- The same rules as a trigger, for a signed-in writer on any path. Writers
-- with no user (migrations, the config and demo loaders) are not checked.
create or replace function private.daily_enforce()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v     text;
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_table_name = 'daily_report' then
    v := public.daily_report_write_rule('upsert', v_old, to_jsonb(new));
  else
    v := public.count_line_write_rule('upsert', v_old, to_jsonb(new));
  end if;
  if v is not null then
    raise exception '% refused: %', tg_table_name, v using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke all on function private.daily_enforce() from public, anon, authenticated;

create trigger daily_enforce
  before insert or update on public.daily_report
  for each row execute function private.daily_enforce();
create trigger daily_enforce
  before insert or update on public.count_line
  for each row execute function private.daily_enforce();

-- ------------------------------------------------------------- audit and sync

select public.add_audit('public.menu_option');
select public.add_audit('public.daily_report');
select public.add_audit('public.count_line');

-- As in 20261218000012, plus the daily report tables: count lines are read at
-- the line's place, reports at the report's place, both with daily.view.
create or replace function public.audit_read_permission(p_table text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_table in ('place', 'place_link', 'place_target', 'calendar_exception', 'assignment', 'profile') then null
    when p_table = 'menu_option' then null
    when p_table in ('daily_report', 'count_line') then 'daily.view'
    else 'unlisted' end;
$$;

select public.sync_register('public.menu_option', 'reference', 'place_id');
select public.sync_register('public.daily_report', 'transaction', 'place_id', null, 'report_date',
                            'public.daily_report_write_rule');
select public.sync_register('public.count_line', 'transaction', 'place_id', null, null,
                            'public.count_line_write_rule', 'private.count_line_date');
