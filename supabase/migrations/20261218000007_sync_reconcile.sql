-- T08 fix: rows that leave or come into the caller's reach
--
-- sync_pull works from cursors, so it cannot see a row the caller no longer
-- reaches (a supplies link ended, an assignment removed), nor a row that came
-- into reach with an updated_at older than the cursor (a new link to a school
-- whose rows have not changed). The app reconciles with these two functions:
-- sync_ids lists the ids the caller may keep, sync_rows fetches rows by id.
-- Both run as the caller, so each table's read policy decides, as in sync_pull.

-- Registry row for a table, looked up past row-level security so an unknown
-- table is an error even for a caller who can read no registry rows.
create or replace function public.sync_table_row(p_table text)
returns public.sync_table
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  t public.sync_table;
begin
  select * into t from public.sync_table where table_name = p_table;
  if not found then
    raise exception 'not a synced table: %', p_table using errcode = 'invalid_parameter_value';
  end if;
  return t;
end;
$$;

revoke all on function public.sync_table_row(text) from public, anon;
grant execute on function public.sync_table_row(text) to authenticated;

-- The extra row filter for a table: the 60-day window on transaction tables.
create or replace function public.sync_row_filter(t public.sync_table)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when t.kind = 'transaction'
              then format('r.%I >= current_date - 60', t.date_column)
              else 'true' end;
$$;

revoke all on function public.sync_row_filter(public.sync_table) from public, anon;
grant execute on function public.sync_row_filter(public.sync_table) to authenticated;

-- Ids of every row of p_table the caller may keep on the device, soft-deleted
-- ones included (the same rows a full sync_pull would return).
create or replace function public.sync_ids(p_table text)
returns uuid[]
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  t public.sync_table;
  v uuid[];
begin
  if auth.uid() is null then
    raise exception 'sync_ids: not signed in' using errcode = 'insufficient_privilege';
  end if;
  t := public.sync_table_row(p_table);
  execute format('select coalesce(array_agg(r.id), ''{}'') from public.%I r where %s',
                 t.table_name, public.sync_row_filter(t))
    into v;
  return v;
end;
$$;

revoke all on function public.sync_ids(text) from public, anon;
grant execute on function public.sync_ids(text) to authenticated;

-- The rows of p_table with the given ids that the caller may see.
create or replace function public.sync_rows(p_table text, p_ids uuid[])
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
    raise exception 'sync_rows: not signed in' using errcode = 'insufficient_privilege';
  end if;
  if cardinality(p_ids) > 5000 then
    raise exception 'sync_rows: at most 5000 ids per call' using errcode = 'invalid_parameter_value';
  end if;
  t := public.sync_table_row(p_table);
  execute format('select coalesce(jsonb_agg(to_jsonb(r) order by r.id), ''[]'')
                    from public.%I r where r.id = any($1) and %s',
                 t.table_name, public.sync_row_filter(t))
    into v using p_ids;
  return v;
end;
$$;

revoke all on function public.sync_rows(text, uuid[]) from public, anon;
grant execute on function public.sync_rows(text, uuid[]) to authenticated;
