import { execFileSync } from 'node:child_process'
import { fx } from './fixture'

// The demo seed has no daily reports and no history. Screenshot runs lay a month of them
// straight into the database (as postgres, so the write rules that guard the app do not
// apply) and take them away afterwards.
// The rows carry no note: a picture of a report must read like real use. They are told apart
// by their ids instead, which all start with this (and so can be taken away again).
const ID_PREFIX = 'e2e1a1d0'
const NEW_ID = `(('${ID_PREFIX}' || substr(md5(random()::text || clock_timestamp()::text), 9))::uuid)`
// What earlier runs marked their rows with; still taken away so an old database comes clean.
const OLD_MARK = 'E2E dashboard screenshots'

export function psql(sql: string): string {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_fieldmis', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-At'], { input: sql }).toString()
}

/**
 * A month of submitted reports for every reporting place, from the first of `today`'s month
 * up to `through` (a date, default `today`), on working days. One reporting place misses one
 * day and one counted place serves less, so the chart and the ranked list have something to show.
 * Stock: a few items on the first reporting place's shelf, one running low.
 */
export function layDown(today = 'current_date', through = today): string {
  const t = today === 'current_date' ? today : `date '${today}'`
  const u = through === 'current_date' ? through : `date '${through}'`
  return `
do $$
declare
  k record; d date; r uuid; skip_k uuid; skip_d date; low_s uuid; first_k uuid; days int;
begin
  select p.id into first_k from place p join place_type t on t.key = p.type_key and t.reports_daily
    join place_closure c on c.descendant_id = p.id join place r on r.id = c.ancestor_id and r.name = '${fx.dashboard.mine}'
   where p.deleted_at is null order by p.name limit 1;
  skip_k := first_k;
  select max(g)::date into skip_d from generate_series(date_trunc('month', ${t}), ${u} - 2, '1 day') g
   where extract(isodow from g) < 6;
  select p.id into low_s from place p join place_type t on t.key = p.type_key and t.counted and t.parent_type_key is not null
   where p.deleted_at is null and exists (select 1 from place c where c.parent_id = p.id) order by p.name offset 1 limit 1;
  for k in select p.id from place p join place_type t on t.key = p.type_key and t.reports_daily where p.deleted_at is null loop
    for d in select g::date from generate_series(date_trunc('month', ${t}), ${u}, '1 day') g where extract(isodow from g) < 6 loop
      continue when k.id = skip_k and d = skip_d;
      continue when exists (select 1 from daily_report x where x.place_id = k.id and x.report_date = d and x.deleted_at is null);
      r := ${NEW_ID};
      insert into daily_report (id, place_id, report_date, status) values (r, k.id, d, 'submitted');
      insert into count_line (id, report_id, metric_key, place_id, value)
      select gen_random_uuid(), r, m.key, c.id,
             round(pt.value * (case when l.to_place_id = low_s then 0.80 else 0.90 end
                               + ((extract(day from d)::int * 7 + length(c.name)) % 9) / 100.0))
        from metric m
        join place_link l on l.from_place_id = k.id and l.deleted_at is null and l.valid_from <= d and (l.valid_to is null or l.valid_to >= d)
        join place c on c.parent_id = l.to_place_id and c.type_key = m.counted_type_key and c.deleted_at is null
        join place_target pt on pt.place_id = c.id and pt.target_key = m.target_key and pt.deleted_at is null
                            and pt.valid_from <= d and (pt.valid_to is null or pt.valid_to >= d)
       where m.active;
    end loop;
  end loop;
  -- Stock is received before it is used: the month opens with more than the month will use
  -- (2.5 a working day), so no balance is below zero on any day. The second item ends low.
  select count(*) into days from generate_series(date_trunc('month', ${t}), ${u} - 1, '1 day') g
   where extract(isodow from g) < 6;
  insert into stock_movement (id, place_id, item_id, movement_date, kind, qty)
  select ${NEW_ID}, first_k, i.id, date_trunc('month', ${t})::date, 'opening',
         days * 2.5 + case row_number() over (order by i.name) when 1 then 40 when 2 then 4 else 120 end
    from (select id, name from item where deleted_at is null and active order by name limit 4) i;
  insert into stock_movement (id, place_id, item_id, movement_date, kind, qty)
  select ${NEW_ID}, first_k, i.id, g::date, 'consumption', -2.5
    from (select id from item where deleted_at is null and active order by name limit 4) i
    cross join generate_series(date_trunc('month', ${t}), ${u} - 1, '1 day') g
   where extract(isodow from g) < 6;
end $$;`
}

export const TAKE_AWAY = `
delete from count_line where report_id in (select id from daily_report where id::text like '${ID_PREFIX}-%' or note = '${OLD_MARK}');
delete from daily_report where id::text like '${ID_PREFIX}-%' or note = '${OLD_MARK}';
delete from stock_movement where id::text like '${ID_PREFIX}-%' or note = '${OLD_MARK}';
select public.raise_missing_entries();`

/**
 * Every day of the month up to `through` on which a kitchen's balance of an item is below zero
 * (movements up to and including the day, summed): the demo data must give none.
 */
export const NEGATIVE_BALANCES = (month: string) => `
select p.name || ' / ' || i.name || ' / ' || g::date || ' / ' || sum(m.qty)
  from stock_movement m
  join place p on p.id = m.place_id join item i on i.id = m.item_id
  cross join generate_series(date_trunc('month', date '${month}'), date '${month}' + interval '1 month' - interval '1 day', '1 day') g
 where m.deleted_at is null and m.movement_date <= g
 group by p.name, i.name, m.place_id, m.item_id, g
having sum(m.qty) < 0;`

/** Users a test made (named "E2E ..."), removed with what hangs off them. A second run then starts from the same rows. */
export const REMOVE_TEST_USERS = `
begin;
create temp table gone on commit drop as select id from profile where full_name like 'E2E %';
delete from notification where user_id in (select id from gone);
delete from assignment where user_id in (select id from gone);
delete from auth.users where id in (select id from gone);
commit;`

/**
 * Alerts and notifications that earlier runs raised (every run raises "missing entry" alerts for
 * the real today). The demo seed has none, so the picture run clears them to start from the same
 * rows every time; the bell then shows only what the laid-down data itself raises.
 */
export const CLEAR_ALERTS = `
delete from notification;
delete from alert;`

/**
 * The database raises "missing entry" alerts itself every 30 minutes on the real clock, which
 * puts alerts and bell counts into a picture run depending on when it happens to run. The
 * picture run pauses that job and turns it on again afterwards.
 */
const ALERT_JOB = `(select jobid from cron.job where jobname = 'raise-missing-entries')`
export const PAUSE_ALERT_JOB = `select cron.alter_job(${ALERT_JOB}, active := false);`
export const RESUME_ALERT_JOB = `select cron.alter_job(${ALERT_JOB}, active := true);`

/**
 * Requests and invoices that other specs leave behind (the demo seed has none). The picture run
 * takes them away so the orders lists show the same rows every run.
 */
export const CLEAR_ORDERS = `
update requisition_line set deleted_at = now() where deleted_at is null;
update requisition set deleted_at = now() where deleted_at is null;
update invoice_line set deleted_at = now() where deleted_at is null;
update invoice set deleted_at = now() where deleted_at is null;`
