-- T09 outbox and push (architecture section 5, data model section 7 sync_mutation)
--
-- The app writes synced tables only through sync_push. sync_push runs as the
-- role sync_writer: it holds the write grants that authenticated loses here,
-- but it does not bypass row-level security and it is a member of
-- authenticated, so every "to authenticated" policy applies to it with the
-- caller's own JWT (auth.uid()). The tables' write policies and triggers stay
-- the one place that says who may write what; a per-table rule in the sync
-- registry adds what a policy cannot say (later tasks: correction window,
-- reason required, ...).

-- ------------------------------------------------------------ the writer role

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'sync_writer') then
    create role sync_writer nologin inherit;
  end if;
end;
$$;

-- policies "to authenticated" cover it, and it may run what authenticated may
grant authenticated to sync_writer;
-- migrations (run as postgres) must be able to hand functions to it
grant sync_writer to postgres;

grant usage on schema public to sync_writer;
grant usage on schema private to sync_writer;

-- ---------------------------------------------------------- sync_mutation

-- One row per mutation the server has seen, with the result it gave, so the
-- same mutation sent again is answered from here and not applied twice.
create table public.sync_mutation (
  id          uuid primary key,
  user_id     uuid not null,
  received_at timestamptz not null default now(),
  result      jsonb not null
);

alter table public.sync_mutation enable row level security;
revoke all on public.sync_mutation from public, anon, authenticated;
grant select, insert, update on public.sync_mutation to sync_writer;

-- Only sync_push touches it, and only the caller's own mutations. Nobody
-- reads or writes it directly through the API (no grants to authenticated).
create policy sync_mutation_read on public.sync_mutation
  for select to sync_writer
  using (user_id = auth.uid() and public.can(null, null));
create policy sync_mutation_insert on public.sync_mutation
  for insert to sync_writer
  with check (user_id = auth.uid() and public.can(null, null));
create policy sync_mutation_update on public.sync_mutation
  for update to sync_writer
  using (user_id = auth.uid() and public.can(null, null))
  with check (user_id = auth.uid() and public.can(null, null));

-- ------------------------------------------------------- registry: write rule

-- write_rule: name of a function (op text, old_row jsonb, new_row jsonb)
-- returns text, run by sync_push before each write to the table: null lets it
-- through, any text refuses it with that text as the reason. old_row is the
-- row as the caller sees it now (null for a new row); new_row is the row as
-- it would be after the write. Null write_rule: the table's policies decide.
alter table public.sync_table add column write_rule text;

drop function public.sync_register(regclass, text, text, text, text);

-- Registers (or re-registers) a synced table. Refuses a table without the
-- sync columns or without row-level security. Takes the table's insert,
-- update and delete grants away from authenticated and gives insert and
-- update to sync_writer: from now on the app writes it only through sync_push.
-- No delete for anyone: deletes are soft.
create or replace function public.sync_register(
  p_table        regclass,
  p_kind         text,
  p_place_column text default null,
  p_place_lookup text default null,
  p_date_column  text default null,
  p_write_rule   text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_missing text;
  v_rule text;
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

  insert into public.sync_table (table_name, kind, place_column, place_lookup, date_column, write_rule, sort)
  values (v_name, p_kind, p_place_column, p_place_lookup, p_date_column, v_rule,
          coalesce((select max(sort) from public.sync_table), 0) + 1)
  on conflict (table_name) do update
     set kind = excluded.kind,
         place_column = excluded.place_column,
         place_lookup = excluded.place_lookup,
         date_column = excluded.date_column,
         write_rule = excluded.write_rule;

  execute format('create index if not exists %I on %s (updated_at, id)',
                 v_name || '_sync_idx', p_table);

  execute format('revoke insert, update, delete, truncate on %s from authenticated', p_table);
  execute format('grant select, insert, update on %s to sync_writer', p_table);
end;
$$;

revoke all on function public.sync_register(regclass, text, text, text, text, text) from public, anon, authenticated;

-- the tables registered so far lose their direct write grants
do $$
declare
  t record;
begin
  for t in select * from public.sync_table loop
    perform public.sync_register(format('public.%I', t.table_name)::regclass, t.kind,
                                 t.place_column, t.place_lookup, t.date_column, t.write_rule);
  end loop;
end;
$$;

-- ------------------------------------------------------------- sync_push

-- p_mutations: [{mutation_id, table, op: "upsert"|"delete", row: {id, ...},
--               base_version, reason}, ...], oldest first.
-- Returns one result per mutation, in the same order:
--   {mutation_id, status: "applied"|"overwrote"|"rejected", version?, reason?, detail?}
--   applied    written; version is the row's new server version
--   overwrote  written, but the server row had moved past base_version (or
--              existed when the device thought it new): the incoming change
--              won, the audit log holds both versions
--   rejected   not written; reason is one of
--                invalid          the mutation or row is malformed, or a constraint refused it
--                unknown_table    not a synced table
--                not_found        delete of a row the caller cannot see
--                not_permitted    the caller may not write this row
--                refused          the table's write rule refused it (detail says why)
--                mutation_id_reused  another user already sent this mutation id
-- A mutation id seen before returns the stored result and changes nothing.
-- One bad mutation never stops the others: each runs in its own
-- subtransaction and a failure becomes its result.
-- Upsert sets the row's columns named in "row"; server-kept columns
-- (created_*, updated_*, version, deleted_at) are ignored. Delete is soft.
create or replace function public.sync_push(p_mutations jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid       uuid := auth.uid();
  m           jsonb;
  v_results   jsonb := '[]';
  v_result    jsonb;
  v_stored    jsonb;
  v_mid       uuid;
  t           public.sync_table;
  v_op        text;
  v_row       jsonb;
  v_id        uuid;
  v_base      int;
  v_old       jsonb;
  v_new       jsonb;
  v_cols      text[];
  v_unknown   text;
  v_refusal   text;
  v_version   int;
  v_n         int;
  v_state     text;
  v_msg       text;
  v_con       text;
  v_server    constant text[] := array['id', 'created_at', 'created_by', 'updated_at',
                                       'updated_by', 'version', 'deleted_at'];
begin
  if v_uid is null then
    raise exception 'sync_push: not signed in' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_mutations) is distinct from 'array' then
    raise exception 'sync_push: mutations must be a json array' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(p_mutations) > 500 then
    raise exception 'sync_push: at most 500 mutations per call' using errcode = 'invalid_parameter_value';
  end if;

  for m in select e from jsonb_array_elements(p_mutations) with ordinality as x(e, n) order by n loop
    -- 1. identity
    v_mid := null;
    if jsonb_typeof(m) = 'object' then
      begin
        v_mid := (m ->> 'mutation_id')::uuid;
      exception when others then
        v_mid := null;
      end;
    end if;
    if v_mid is null then
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'mutation_id', case when jsonb_typeof(m) = 'object' then m -> 'mutation_id' end,
        'status', 'rejected', 'reason', 'invalid', 'detail', 'mutation_id missing or not a uuid'));
      continue;
    end if;

    -- 2. seen before: answer from the record
    select result into v_stored from public.sync_mutation where id = v_mid;
    if found then
      v_results := v_results || jsonb_build_array(v_stored);
      continue;
    end if;

    -- claim the id; a concurrent push of the same id waits here, then reads
    -- the result the first one stored
    begin
      insert into public.sync_mutation (id, user_id, result) values (v_mid, v_uid, '{}');
    exception when unique_violation then
      select result into v_stored from public.sync_mutation where id = v_mid;
      v_results := v_results || jsonb_build_array(coalesce(v_stored, jsonb_build_object(
        'mutation_id', v_mid, 'status', 'rejected', 'reason', 'mutation_id_reused')));
      continue;
    end;

    -- for the audit trigger (transaction-local)
    perform set_config('app.mutation_id', v_mid::text, true);
    perform set_config('app.reason', coalesce(nullif(m ->> 'reason', ''), ''), true);

    -- 3. check and apply, in a subtransaction
    begin
      v_result := null;
      v_op := m ->> 'op';
      v_row := m -> 'row';
      select * into t from public.sync_table where table_name = m ->> 'table';

      if not found then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'unknown_table');
      elsif v_op is null or v_op not in ('upsert', 'delete') then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'invalid', 'detail', 'op must be upsert or delete');
      elsif jsonb_typeof(v_row) is distinct from 'object' or v_row ->> 'id' is null then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'invalid', 'detail', 'row must be an object with an id');
      end if;

      if v_result is null then
        v_id := (v_row ->> 'id')::uuid;
        v_base := (m ->> 'base_version')::int;

        select coalesce(array_agg(k order by k), '{}') into v_cols
          from jsonb_object_keys(v_row) k
         where k <> all (v_server);

        select string_agg(k, ', ') into v_unknown
          from unnest(v_cols) k
         where not exists (select 1 from pg_attribute a
                            where a.attrelid = format('public.%I', t.table_name)::regclass
                              and a.attname = k and a.attnum > 0 and not a.attisdropped);

        -- the row as the caller sees it (read policy applies)
        execute format('select to_jsonb(r) from public.%I r where r.id = $1', t.table_name)
           into v_old using v_id;

        if v_unknown is not null then
          v_result := jsonb_build_object('status', 'rejected', 'reason', 'invalid',
                                         'detail', 'unknown column(s): ' || v_unknown);
        elsif v_op = 'delete' and v_old is null then
          v_result := jsonb_build_object('status', 'rejected', 'reason', 'not_found');
        end if;
      end if;

      if v_result is null and t.write_rule is not null then
        if v_op = 'delete' then
          v_new := v_old || jsonb_build_object('deleted_at', coalesce(v_old -> 'deleted_at', to_jsonb(now())));
        else
          v_new := coalesce(v_old, '{}') || (select coalesce(jsonb_object_agg(k, v), '{}')
                                                from jsonb_each(v_row) e(k, v)
                                               where k = 'id' or k = any (v_cols));
        end if;
        execute format('select %s($1, $2, $3)', t.write_rule) into v_refusal using v_op, v_old, v_new;
        if v_refusal is not null then
          v_result := jsonb_build_object('status', 'rejected', 'reason', 'refused', 'detail', v_refusal);
        end if;
      end if;

      if v_result is null then
        if v_op = 'delete' then
          execute format('update public.%I set deleted_at = coalesce(deleted_at, now())
                           where id = $1 returning version', t.table_name)
             into v_version using v_id;
        elsif v_old is null then
          execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)
                          returning version',
                         t.table_name,
                         (select string_agg(quote_ident(c), ', ') from unnest(array['id'] || v_cols) c))
             into v_version using v_row;
        elsif cardinality(v_cols) = 0 then
          -- nothing to change but the caller still means to save: bump the version
          execute format('update public.%I set id = id where id = $1 returning version', t.table_name)
             into v_version using v_id;
        else
          execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1))
                           where t.id = $2 returning t.version',
                         t.table_name,
                         (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c))
             into v_version using v_row, v_id;
        end if;
        get diagnostics v_n = row_count;

        if v_n = 0 then
          -- visible but the update policy filtered it out
          v_result := jsonb_build_object('status', 'rejected', 'reason', 'not_permitted');
        elsif v_old is not null and (v_base is null or (v_old ->> 'version')::int > v_base) then
          v_result := jsonb_build_object('status', 'overwrote', 'version', v_version);
        else
          v_result := jsonb_build_object('status', 'applied', 'version', v_version);
        end if;
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_con = constraint_name;
      v_result := case
        when v_state = '42501' then
          jsonb_build_object('status', 'rejected', 'reason', 'not_permitted', 'detail', v_msg)
        -- the id exists but the caller cannot see it
        when v_state = '23505' and v_con = t.table_name || '_pkey' then
          jsonb_build_object('status', 'rejected', 'reason', 'not_permitted')
        else
          jsonb_build_object('status', 'rejected', 'reason', 'invalid', 'detail', v_msg, 'code', v_state)
        end;
    end;

    v_result := jsonb_build_object('mutation_id', v_mid) || v_result;

    -- 4. record the result
    update public.sync_mutation set result = v_result where id = v_mid;
    v_results := v_results || jsonb_build_array(v_result);
  end loop;

  perform set_config('app.mutation_id', '', true);
  perform set_config('app.reason', '', true);
  return v_results;
end;
$$;

-- runs as sync_writer: writes what the caller's policies allow, nothing more
grant create on schema public to sync_writer;
alter function public.sync_push(jsonb) owner to sync_writer;
revoke create on schema public from sync_writer;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

-- ------------------------------------------------------------ test helper

-- Like tests.test_login, but as sync_writer: the role sync_push writes as.
-- For pgTAP tests of a table's write policies and triggers, now that
-- authenticated cannot write synced tables directly.
create or replace function tests.test_login_writer(p_user_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  execute 'set local role sync_writer';
end;
$$;

revoke all on function tests.test_login_writer(uuid) from public, anon, authenticated;
