-- T08 review fixes
--  1. sync_pull returns nothing stamped after the call began, so a write that
--     starts during the call cannot be passed by the cursor.
--  2. A session left idle in a transaction no longer holds back everyone's pull.
--  3. The horizon helper moves out of the API (schema private is not exposed).
--  4. sync_ids returns each id with its version, so reconcile can refetch a row
--     that changed while out of reach.

-- ------------------------------------------------------------- horizon

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

drop function public.sync_horizon();

-- The newest updated_at sync_pull may return now: rows stamped at or after it
-- may belong to a transaction that has not committed yet (touch_row stamps the
-- transaction's start time), or arrive after the call's own start.
--   - other client transactions still open hold it back to their start;
--   - a session idle in a transaction for over a minute does not count, and no
--     transaction older than ten minutes does, so one stuck session cannot stop
--     sync. A row from such a session that a cursor passes is repaired by
--     reconcile, which compares versions.
create or replace function private.sync_horizon()
returns timestamptz
language sql
volatile
security definer
set search_path = pg_catalog, pg_temp
as $$
  select least(clock_timestamp(), (
    select min(xact_start)
      from pg_stat_activity
     where pid <> pg_backend_pid()
       and datname = current_database()
       and backend_type = 'client backend'
       and xact_start is not null
       and xact_start > clock_timestamp() - interval '10 minutes'
       and not (state like 'idle in transaction%'
                and state_change < clock_timestamp() - interval '1 minute')));
$$;

revoke all on function private.sync_horizon() from public, anon;
grant execute on function private.sync_horizon() to authenticated;

-- ------------------------------------------------------------ sync_pull

-- As in 20261218000006, with the horizon from private.sync_horizon(), which is
-- never null: rows stamped at or after it wait for the next call.
create or replace function public.sync_pull(p_cursors jsonb default '{}', p_limit int default 500)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  t         public.sync_table;
  v_cursor  jsonb;
  v_rows    jsonb;
  v_count   int;
  v_more    boolean;
  v_any     boolean := false;
  v_tables  jsonb := '{}';
  v_horizon timestamptz := private.sync_horizon();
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
                 and r.updated_at < $3
                 and %s
               order by r.updated_at, r.id
               limit $4 + 1) p
      $q$,
      t.table_name, public.sync_row_filter(t))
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

-- ------------------------------------------------------------- sync_ids

-- {"<id>": <version>, ...} for every row of p_table the caller may keep on the
-- device, soft-deleted ones included. A jsonb value, not a set of rows, so the
-- API's row cap does not cut it short.
drop function public.sync_ids(text);

create or replace function public.sync_ids(p_table text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  t public.sync_table;
  v jsonb;
begin
  if auth.uid() is null then
    raise exception 'sync_ids: not signed in' using errcode = 'insufficient_privilege';
  end if;
  t := public.sync_table_row(p_table);
  execute format('select coalesce(jsonb_object_agg(r.id, r.version), ''{}'') from public.%I r where %s',
                 t.table_name, public.sync_row_filter(t))
    into v;
  return v;
end;
$$;

revoke all on function public.sync_ids(text) from public, anon;
grant execute on function public.sync_ids(text) to authenticated;
