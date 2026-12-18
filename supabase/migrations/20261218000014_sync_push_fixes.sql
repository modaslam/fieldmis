-- T09 review fixes for sync_push
--  1. A caller with no assignment gets a rejected result per record, not an
--     error for the whole call (sync_mutation's policies refused the claim).
--  2. A refused write no longer sends the raw Postgres message to the device:
--     the message goes to the server log; the result carries a fixed detail
--     (missing_value, unknown_reference, duplicate, check_failed, overlap,
--     bad_value, not_accepted) and the SQLSTATE in "code".
-- create or replace keeps the owner (sync_writer) and the grants.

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

  -- A caller with no assignment may write nothing and cannot record a
  -- mutation either: answer every record, store nothing, never raise.
  if not public.can(null, null) then
    for m in select e from jsonb_array_elements(p_mutations) with ordinality as x(e, n) order by n loop
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'mutation_id', case when jsonb_typeof(m) = 'object' then m -> 'mutation_id' end,
        'status', 'rejected', 'reason', 'not_permitted'));
    end loop;
    return v_results;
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
    when insufficient_privilege then
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'mutation_id', v_mid, 'status', 'rejected', 'reason', 'not_permitted'));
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
      -- The message can name tables, constraints and values: it goes to the
      -- server log only. The device gets a fixed reason, detail and SQLSTATE.
      raise log 'sync_push mutation % on %: % %', v_mid, t.table_name, v_state, v_msg;
      v_result := case
        when v_state = '42501' then
          jsonb_build_object('status', 'rejected', 'reason', 'not_permitted')
        -- the id exists but the caller cannot see it
        when v_state = '23505' and v_con = t.table_name || '_pkey' then
          jsonb_build_object('status', 'rejected', 'reason', 'not_permitted')
        else
          jsonb_build_object('status', 'rejected', 'reason', 'invalid', 'code', v_state, 'detail',
            case when v_state = '23502' then 'missing_value'
                 when v_state = '23503' then 'unknown_reference'
                 when v_state = '23505' then 'duplicate'
                 when v_state = '23514' then 'check_failed'
                 when v_state = '23P01' then 'overlap'
                 when left(v_state, 2) = '22' then 'bad_value'
                 else 'not_accepted' end)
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
