-- T21 timings: each report function over the last 365 days, as the demo admin
-- (whole country) and the volume seed's manager, chef and teacher. Run after
-- `npm run seed:volume`:
--   npm run db:timings
-- Each call runs once to warm up and is then timed as the best of three.
-- Everything is rolled back.

begin;

create temporary table timing (who text, call text, rows bigint, ms numeric) on commit drop;
grant all on timing to authenticated;

do $$
declare
  v_users  record;
  v_call   record;
  v_root   uuid := (select id from public.place where type_key = 'country' and deleted_at is null
                     order by created_at limit 1);
  v_t0     timestamptz;
  v_best   numeric;
  v_rows   bigint;
  i        int;
begin
  for v_users in
    select 'admin' as who, (select id from auth.users where email = 'admin@users.invalid') as uid
    union all select 'manager', '7f000000-0000-0000-0000-000000000001'::uuid
    union all select 'chef',    '7f000000-0000-0000-0000-000000000002'::uuid
    union all select 'teacher', '7f000000-0000-0000-0000-000000000003'::uuid
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_users.uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    for v_call in
      select * from (values
        ('count_summary day none',     format($q$select * from public.count_summary('meals_served', null, current_date - 365, current_date, 'day', 'none')$q$)),
        ('count_summary day kitchen',  format($q$select * from public.count_summary('meals_served', null, current_date - 365, current_date, 'day', 'kitchen')$q$)),
        ('count_summary week school',  format($q$select * from public.count_summary('meals_served', null, current_date - 365, current_date, 'week', 'school')$q$)),
        ('count_summary month class',  format($q$select * from public.count_summary('meals_served', null, current_date - 365, current_date, 'month', 'class')$q$)),
        ('count_summary year, country filter', format($q$select * from public.count_summary('meals_served', array[%L::uuid], current_date - 365, current_date, 'year', 'none')$q$, v_root)),
        ('count_vs_target',            format($q$select * from public.count_vs_target('meals_served', null, current_date - 365, current_date)$q$)),
        ('entry_calendar country',     format($q$select * from public.entry_calendar(%L, current_date - 365, current_date)$q$, v_root))
      ) as c (call, sql)
    loop
      execute 'select count(*) from (' || v_call.sql || ') x' into v_rows;
      v_best := null;
      for i in 1..3 loop
        v_t0 := clock_timestamp();
        execute 'select count(*) from (' || v_call.sql || ') x' into v_rows;
        v_best := least(coalesce(v_best, 1e9), extract(epoch from clock_timestamp() - v_t0) * 1000);
      end loop;
      insert into timing values (v_users.who, v_call.call, v_rows, round(v_best, 1));
    end loop;

    execute 'reset role';
  end loop;
end;
$$;

select who, call, rows, ms, case when ms < 500 then 'ok' else 'SLOW' end as under_500ms
  from timing order by who, call;

rollback;
