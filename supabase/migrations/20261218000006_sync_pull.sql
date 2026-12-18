-- T08 sync registry and sync_pull (architecture section 5, data model section 8)

-- ------------------------------------------------------------ registry

-- One row per synced table. Later tasks register a table in one line with
-- sync_register(). Written only by migrations.
--   kind         reference: pulled whole (within the caller's reach) on first run;
--                transaction: only rows whose date_column is in the last 60 days.
--   place_column the column holding the row's place (place: id). Null with no
--                place_lookup = the row belongs to no place (profile).
--   place_lookup name of a function (row jsonb) returns uuid, for a table whose
--                place is not one of its own columns.
-- Who may see a row is decided by the table's own read policy: sync_pull runs
-- as the caller, so it returns exactly what a plain select would. The place
-- column or lookup is for sync_push's per-record checks (T09).
create table public.sync_table (
  table_name   text primary key,
  kind         text not null check (kind in ('reference', 'transaction')),
  place_column text,
  place_lookup text,
  date_column  text,
  sort         int not null default 0,
  check (num_nonnulls(place_column, place_lookup) <= 1),
  check ((kind = 'transaction') = (date_column is not null))
);

alter table public.sync_table enable row level security;
revoke all on public.sync_table from anon;
revoke insert, update, delete, truncate on public.sync_table from authenticated;
grant select on public.sync_table to authenticated;

-- anyone with an assignment reads it (sync_pull needs it as the caller);
-- no write policies: only migrations change it
create policy sync_table_read on public.sync_table
  for select to authenticated using (public.can(null, null));

-- Registers (or re-registers) a synced table. Refuses a table without the
-- sync columns or without row-level security.
create or replace function public.sync_register(
  p_table        regclass,
  p_kind         text,
  p_place_column text default null,
  p_place_lookup text default null,
  p_date_column  text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_missing text;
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

  insert into public.sync_table (table_name, kind, place_column, place_lookup, date_column, sort)
  values (v_name, p_kind, p_place_column, p_place_lookup, p_date_column,
          coalesce((select max(sort) from public.sync_table), 0) + 1)
  on conflict (table_name) do update
     set kind = excluded.kind,
         place_column = excluded.place_column,
         place_lookup = excluded.place_lookup,
         date_column = excluded.date_column;

  execute format('create index if not exists %I on %s (updated_at, id)',
                 v_name || '_sync_idx', p_table);
end;
$$;

revoke all on function public.sync_register(regclass, text, text, text, text) from public, anon, authenticated;

select public.sync_register('public.place',              'reference', 'id');
select public.sync_register('public.place_link',         'reference', 'from_place_id');
select public.sync_register('public.place_target',       'reference', 'place_id');
select public.sync_register('public.calendar_exception', 'reference', 'place_id');
select public.sync_register('public.profile',            'reference');
select public.sync_register('public.assignment',         'reference', 'place_id');

-- ------------------------------------------------------------- horizon

-- updated_at is the writing transaction's start time (touch_row uses now()),
-- but the row only becomes visible when that transaction commits. A pull that
-- ran in between could move its cursor past the row and never see it. So
-- sync_pull holds back rows stamped at or after the start of any other
-- transaction still open: they may have company that is not visible yet.
-- Null when no other transaction is open.
create or replace function public.sync_horizon()
returns timestamptz
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select min(xact_start)
    from pg_stat_activity
   where pid <> pg_backend_pid()
     and datname = current_database()
     and backend_type = 'client backend'
     and xact_start is not null;
$$;

-- sync_pull runs as the caller, so the caller may ask for the horizon
-- (a timestamp, nothing else).
revoke all on function public.sync_horizon() from public, anon;
grant execute on function public.sync_horizon() to authenticated;

-- ------------------------------------------------------------ sync_pull

-- cursors: {"<table>": {"updated_at": "...", "id": "..."}, ...}; a missing
-- table means first run. Returns
--   {"tables": {"<table>": {"rows": [...], "cursor": {...} | null, "more": bool}},
--    "more": bool}
-- Rows come in (updated_at, id) order, at most p_limit per table per call,
-- including soft-deleted ones. Call again with the returned cursors while
-- "more" is true. The cursor is opaque to the app: store and send it back.
-- Security invoker: each table's read policy decides what the caller sees.
create or replace function public.sync_pull(p_cursors jsonb default '{}', p_limit int default 500)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  t         record;
  v_cursor  jsonb;
  v_rows    jsonb;
  v_count   int;
  v_more    boolean;
  v_any     boolean := false;
  v_tables  jsonb := '{}';
  v_horizon timestamptz := public.sync_horizon();
begin
  if auth.uid() is null then
    raise exception 'sync_pull: not signed in' using errcode = 'insufficient_privilege';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'sync_pull: limit must be between 1 and 5000' using errcode = 'invalid_parameter_value';
  end if;
  p_cursors := coalesce(p_cursors, '{}');

  for t in select * from public.sync_table order by sort, table_name loop
    v_cursor := p_cursors -> t.table_name;
    if jsonb_typeof(v_cursor) is distinct from 'object' then
      v_cursor := null;
    end if;

    execute format($q$
      select coalesce(jsonb_agg(to_jsonb(p) order by p.updated_at, p.id), '[]'), count(*)
        from (select r.*
                from public.%I r
               where ($1::timestamptz is null or (r.updated_at, r.id) > ($1::timestamptz, $2::uuid))
                 and ($3::timestamptz is null or r.updated_at < $3::timestamptz)
                 and %s
               order by r.updated_at, r.id
               limit $4 + 1) p
      $q$,
      t.table_name,
      case when t.kind = 'transaction'
           then format('r.%I >= current_date - 60', t.date_column)
           else 'true' end)
      into v_rows, v_count
      using (v_cursor ->> 'updated_at'), (v_cursor ->> 'id'), v_horizon, p_limit;

    v_more := v_count > p_limit;
    if v_more then
      v_rows := v_rows - p_limit;   -- drop the extra row fetched to detect "more"
      v_any := true;
    end if;
    if jsonb_array_length(v_rows) > 0 then
      v_cursor := jsonb_build_object(
        'updated_at', v_rows -> -1 -> 'updated_at',
        'id',         v_rows -> -1 -> 'id');
    end if;

    v_tables := v_tables || jsonb_build_object(t.table_name,
      jsonb_build_object('rows', v_rows, 'cursor', v_cursor, 'more', v_more));
  end loop;

  return jsonb_build_object('tables', v_tables, 'more', v_any);
end;
$$;

revoke all on function public.sync_pull(jsonb, int) from public, anon;
grant execute on function public.sync_pull(jsonb, int) to authenticated;
