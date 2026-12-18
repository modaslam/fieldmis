-- T13 review fixes
--  1. A kitchen reads its own reports' count lines whatever its supply links
--     say today. Before, a line was read only through daily.view at the
--     line's place, and can() follows only links current today: when a link
--     ended, the chef lost the lines of the days before and could not correct
--     them inside the window (sync_push saw no row and answered not_permitted).
--     Teachers still read by the line's place only: they hold no daily.view at
--     the kitchen.
--  2. A change in the same sync_push call that first submits the report is
--     part of the submission, not a correction, and needs no reason. One push
--     is one transaction, and submitted_at is stamped with now(), which is the
--     transaction's start: submitted_at = now() means "submitted in this push".
--     So a day entered and submitted at once (lines sent after the submit, or
--     an online screen sending the whole day) is not refused.

-- ------------------------------------------------------------- 1. reading lines

-- The place of a report, read past row-level security (the policy below runs
-- as the caller, who may not read the report itself).
create or replace function private.report_place(p_report_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.daily_report where id = p_report_id;
$$;

revoke all on function private.report_place(uuid) from public, anon;
grant execute on function private.report_place(uuid) to authenticated;

alter policy count_line_read on public.count_line
  using (public.can('daily.view', place_id)
         or public.can('daily.view', private.report_place(report_id)));

-- ------------------------------------------------------------- 2. same-push submit

-- True when the report was submitted before this transaction: from then on a
-- change to it or its lines is a correction.
create or replace function private.submitted_earlier(p_status text, p_submitted_at timestamptz)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select p_status = 'submitted' and (p_submitted_at is null or p_submitted_at < now());
$$;

revoke all on function private.submitted_earlier(text, timestamptz) from public, anon, authenticated;

-- As in 20261218000015, with the reason needed only for a report submitted earlier.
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
    if private.submitted_earlier(p_old ->> 'status', (p_old ->> 'submitted_at')::timestamptz)
       and not private.reason_given() then
      return 'reason_required';
    end if;
  end if;
  return null;
end;
$$;

-- As in 20261218000015, with the reason needed only for a report submitted earlier.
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
    if private.submitted_earlier(r.status, r.submitted_at) and not private.reason_given() then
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
