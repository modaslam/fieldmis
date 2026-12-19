-- T27 requisition tables and status rules (data model section 5)
--
-- requisition and requisition_line. As for the daily report, the rules live in
-- one write rule per table, used by sync_push (the device gets "refused" with
-- a fixed code) and by a trigger for a signed-in writer on any other path.
--
-- Status moves (anything else is refused):
--   draft     -> submitted   req.create, the requester
--   submitted -> approved    req.approve
--   submitted -> rejected    req.approve, with a decision note
--   approved  -> sent        req.approve
--   sent      -> closed      req.approve
--   rejected  -> draft       req.create, the requester (revise)
-- A new request starts as a draft. Without a status move:
--   draft      the requester (with req.create) may change the period and note,
--              add, change and remove lines, or withdraw the request (soft
--              delete; also allowed once rejected)
--   submitted  req.approve may set the vendor, the decision note and each
--              line's qty_approved
--   otherwise  nothing changes
-- The place and category of a request never change, nor a line's request.
--
-- Set by the server, whatever the device sends: requested_by (the caller who
-- creates it), submitted_at (each submit), decided_by and decided_at (approve
-- or reject), sent_at. A line's stock_on_hand is kept as it was sent when the
-- line was created. A new submit clears the previous decision.
--
-- Refusal codes (for the app to translate):
--   not_permitted       no req.create / req.approve at the place for this step
--   not_requester       a draft is changed or submitted by someone other than its requester
--   not_stock_place     the place is not of a type that holds stock
--   bad_status_move     a status move not in the list above, or a new request not in draft
--   not_editable        a column that this step may not change
--   note_required       a rejection without a decision note
--   requisition_locked  a line change when its request is past the step that allows it
--   wrong_category      a line's item is not in the request's category

-- ------------------------------------------------------------- helper

-- The keys whose values differ between two rows, leaving out p_ignore.
create or replace function private.changed_columns(p_old jsonb, p_new jsonb, p_ignore text[])
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(k order by k), '{}')
    from (select jsonb_object_keys(p_old) union select jsonb_object_keys(p_new)) s(k)
   where k <> all (p_ignore)
     and (p_old -> k) is distinct from (p_new -> k);
$$;

revoke all on function private.changed_columns(jsonb, jsonb, text[]) from public, anon, authenticated;

-- ------------------------------------------------------------- requisition

create table public.requisition (
  id             uuid primary key,
  place_id       uuid not null references public.place (id),
  category_id    uuid not null references public.item_category (id),
  period_start   date not null,
  period_end     date not null,
  status         text not null default 'draft'
                 check (status in ('draft', 'submitted', 'approved', 'rejected', 'sent', 'closed')),
  vendor_id      uuid references public.vendor (id),
  note           text,
  requested_by   uuid,
  submitted_at   timestamptz,
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text,
  sent_at        timestamptz,
  constraint requisition_period check (period_end >= period_start)
);

select public.add_sync_columns('public.requisition');
alter table public.requisition enable row level security;
revoke all on public.requisition from anon;
create index requisition_place_idx on public.requisition (place_id, status);
create index requisition_period_idx on public.requisition (period_start);

-- Who may see a request at all: those who raise or decide them at its place.
create or replace function private.can_requisition(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can('req.create', p_place_id) or public.can('req.approve', p_place_id);
$$;

revoke all on function private.can_requisition(uuid) from public, anon;
grant execute on function private.can_requisition(uuid) to authenticated;

create policy requisition_read on public.requisition
  for select to authenticated using (private.can_requisition(place_id));
create policy requisition_insert on public.requisition
  for insert to authenticated with check (public.can('req.create', place_id));
create policy requisition_update on public.requisition
  for update to authenticated
  using (private.can_requisition(place_id)) with check (private.can_requisition(place_id));

-- ------------------------------------------------------------- requisition_line

create table public.requisition_line (
  id              uuid primary key,
  requisition_id  uuid not null references public.requisition (id),
  item_id         uuid not null references public.item (id),
  stock_on_hand   numeric(14,3),
  qty_requested   numeric(14,3) not null check (qty_requested >= 0),
  qty_approved    numeric(14,3) check (qty_approved >= 0)
);

select public.add_sync_columns('public.requisition_line');
alter table public.requisition_line enable row level security;
revoke all on public.requisition_line from anon;
create unique index requisition_line_live_key on public.requisition_line (requisition_id, item_id)
  where deleted_at is null;
create index requisition_line_item_idx on public.requisition_line (item_id);

-- The request a line belongs to, read past row-level security.
create or replace function private.requisition_of(p_requisition_id uuid)
returns public.requisition
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from public.requisition where id = p_requisition_id;
$$;

revoke all on function private.requisition_of(uuid) from public, anon, authenticated;

-- The place of a line (its request's), for the sync registry and the audit log.
create or replace function private.requisition_line_place(p_row jsonb)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.requisition where id = (p_row ->> 'requisition_id')::uuid;
$$;

revoke all on function private.requisition_line_place(jsonb) from public, anon;
grant execute on function private.requisition_line_place(jsonb) to authenticated;

-- The day of a line (its request's period start), for the 60-day sync window.
create or replace function private.requisition_line_date(p_row jsonb)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select period_start from public.requisition where id = (p_row ->> 'requisition_id')::uuid;
$$;

revoke all on function private.requisition_line_date(jsonb) from public, anon;
grant execute on function private.requisition_line_date(jsonb) to authenticated;

create or replace function private.can_requisition_line(p_requisition_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.requisition r
                  where r.id = p_requisition_id and private.can_requisition(r.place_id));
$$;

revoke all on function private.can_requisition_line(uuid) from public, anon;
grant execute on function private.can_requisition_line(uuid) to authenticated;

create policy requisition_line_read on public.requisition_line
  for select to authenticated using (private.can_requisition_line(requisition_id));
create policy requisition_line_insert on public.requisition_line
  for insert to authenticated with check (private.can_requisition_line(requisition_id));
create policy requisition_line_update on public.requisition_line
  for update to authenticated
  using (private.can_requisition_line(requisition_id))
  with check (private.can_requisition_line(requisition_id));

-- ------------------------------------------------------------- the status rules

-- Write rule for requisition (sync registry signature).
create or replace function public.requisition_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  o         public.requisition;
  n         public.requisition;
  v_changed text[];
  v_allowed text[];
  v_who     text;   -- 'requester' or 'approver'
begin
  n := jsonb_populate_record(null::public.requisition, p_new);
  if p_op = 'delete' then
    -- sync_push's new row for a delete may still carry deleted_at null
    n.deleted_at := coalesce(n.deleted_at, now());
  end if;
  if n.place_id is null then
    return null;  -- the not-null constraint answers
  end if;
  if not exists (select 1 from public.place p join public.place_type pt on pt.key = p.type_key
                  where p.id = n.place_id and pt.holds_stock) then
    return 'not_stock_place';
  end if;

  -- a new request: a draft, by someone who may raise one here
  if p_old is null then
    if not public.can('req.create', n.place_id) then
      return 'not_permitted';
    end if;
    if coalesce(n.status, 'draft') <> 'draft' then
      return 'bad_status_move';
    end if;
    return null;
  end if;

  o := jsonb_populate_record(null::public.requisition, p_old);
  v_changed := private.changed_columns(to_jsonb(o), to_jsonb(n),
    array['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version',
          'requested_by', 'submitted_at', 'decided_by', 'decided_at', 'sent_at']);
  if cardinality(v_changed) = 0 then
    return null;  -- a save with nothing changed
  end if;
  if 'place_id' = any (v_changed) or 'category_id' = any (v_changed) or o.deleted_at is not null then
    return 'not_editable';
  end if;

  if n.deleted_at is not null then
    -- withdrawing the request
    if o.status not in ('draft', 'rejected') or v_changed <> array['deleted_at'] then
      return 'not_editable';
    end if;
    v_who := 'requester';
    v_allowed := array['deleted_at'];
  elsif o.status = n.status then
    if o.status = 'draft' then
      v_who := 'requester';
      v_allowed := array['period_start', 'period_end', 'note'];
    elsif o.status = 'submitted' then
      v_who := 'approver';
      v_allowed := array['vendor_id', 'decision_note'];
    else
      return 'not_editable';
    end if;
  else
    case o.status || '>' || n.status
      when 'draft>submitted' then
        v_who := 'requester'; v_allowed := array['status', 'period_start', 'period_end', 'note'];
      when 'submitted>approved' then
        v_who := 'approver';  v_allowed := array['status', 'vendor_id', 'decision_note'];
      when 'submitted>rejected' then
        v_who := 'approver';  v_allowed := array['status', 'decision_note'];
      when 'approved>sent' then
        v_who := 'approver';  v_allowed := array['status'];
      when 'sent>closed' then
        v_who := 'approver';  v_allowed := array['status'];
      when 'rejected>draft' then
        v_who := 'requester'; v_allowed := array['status'];
      else
        return 'bad_status_move';
    end case;
  end if;

  if v_who = 'requester' then
    if not public.can('req.create', o.place_id) then
      return 'not_permitted';
    end if;
    if o.requested_by is distinct from auth.uid() then
      return 'not_requester';
    end if;
  elsif not public.can('req.approve', o.place_id) then
    return 'not_permitted';
  end if;

  if exists (select 1 from unnest(v_changed) c where c <> all (v_allowed)) then
    return 'not_editable';
  end if;
  if n.status = 'rejected' and o.status <> 'rejected' and coalesce(btrim(n.decision_note), '') = '' then
    return 'note_required';
  end if;
  return null;
end;
$$;

revoke all on function public.requisition_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.requisition_write_rule(text, jsonb, jsonb) to sync_writer;

-- Write rule for requisition_line. Its request as it is now decides.
create or replace function public.requisition_line_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  o         public.requisition_line;
  n         public.requisition_line;
  r         public.requisition;
  v_changed text[];
begin
  n := jsonb_populate_record(null::public.requisition_line, p_new);
  if p_op = 'delete' then
    -- sync_push's new row for a delete may still carry deleted_at null
    n.deleted_at := coalesce(n.deleted_at, now());
  end if;
  if p_old is not null then
    o := jsonb_populate_record(null::public.requisition_line, p_old);
    if o.requisition_id is distinct from n.requisition_id then
      return 'not_editable';
    end if;
    -- stock_on_hand is kept as it was at creation (the trigger restores it)
    v_changed := private.changed_columns(to_jsonb(o), to_jsonb(n),
      array['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version', 'stock_on_hand']);
    if cardinality(v_changed) = 0 then
      return null;  -- a save with nothing changed
    end if;
    if o.deleted_at is not null then
      return 'not_editable';  -- a removed line stays removed; add a new one
    end if;
  end if;

  r := private.requisition_of(n.requisition_id);
  if r.id is null then
    return null;  -- no such request: the constraints answer
  end if;
  if r.deleted_at is not null then
    return 'requisition_locked';
  end if;

  if r.status = 'draft' then
    if not public.can('req.create', r.place_id) then
      return 'not_permitted';
    end if;
    if r.requested_by is distinct from auth.uid() then
      return 'not_requester';
    end if;
    if n.qty_approved is not null then
      return 'not_editable';
    end if;
  elsif r.status = 'submitted' then
    if p_old is null or exists (select 1 from unnest(v_changed) c where c <> 'qty_approved') then
      return 'requisition_locked';
    end if;
    if not public.can('req.approve', r.place_id) then
      return 'not_permitted';
    end if;
  else
    return 'requisition_locked';
  end if;

  if n.deleted_at is null
     and exists (select 1 from public.item i where i.id = n.item_id and i.category_id <> r.category_id) then
    return 'wrong_category';
  end if;
  return null;
end;
$$;

revoke all on function public.requisition_line_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.requisition_line_write_rule(text, jsonb, jsonb) to sync_writer;

-- ------------------------------------------------------------- triggers

-- The rule for a signed-in writer on any path (writers with no user, such as
-- migrations and loaders, are not checked), then the columns the server sets.
create or replace function private.requisition_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is not null then
    v := public.requisition_write_rule('upsert',
           case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'requisition refused: %', v using errcode = 'insufficient_privilege';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.requested_by := auth.uid();
      new.submitted_at := null;
      new.decided_by   := null;
      new.decided_at   := null;
      new.sent_at      := null;
    end if;
    return new;
  end if;

  new.requested_by := old.requested_by;
  new.submitted_at := old.submitted_at;
  new.decided_by   := old.decided_by;
  new.decided_at   := old.decided_at;
  new.sent_at      := old.sent_at;
  if new.status is distinct from old.status then
    case new.status
      when 'submitted' then
        new.submitted_at  := now();
        new.decided_by    := null;
        new.decided_at    := null;
        new.decision_note := null;
      when 'approved', 'rejected' then
        new.decided_by := auth.uid();
        new.decided_at := now();
      when 'sent' then
        new.sent_at := now();
      when 'draft' then
        -- revising: the rejection and its note stay for the requester to read
        new.submitted_at := null;
      else
        null;
    end case;
  end if;
  return new;
end;
$$;

revoke all on function private.requisition_guard() from public, anon, authenticated;

create trigger requisition_guard
  before insert or update on public.requisition
  for each row execute function private.requisition_guard();

create or replace function private.requisition_line_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is not null then
    v := public.requisition_line_write_rule('upsert',
           case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'requisition_line refused: %', v using errcode = 'insufficient_privilege';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.stock_on_hand := old.stock_on_hand;
  end if;
  return new;
end;
$$;

revoke all on function private.requisition_line_guard() from public, anon, authenticated;

create trigger requisition_line_guard
  before insert or update on public.requisition_line
  for each row execute function private.requisition_line_guard();

-- ------------------------------------------------------------- audit

-- As in 20261218000017, plus requisition_line, which belongs to its request's place.
create or replace function public.audit_place_id(p_table text, p_row jsonb)
returns uuid
language sql
stable
set search_path = public, pg_temp
as $$
  select case p_table
    when 'place'            then (p_row ->> 'id')::uuid
    when 'place_link'       then (p_row ->> 'from_place_id')::uuid  -- the kitchen side
    when 'vendor_category'  then private.vendor_category_place(p_row)
    when 'requisition_line' then private.requisition_line_place(p_row)
    when 'profile'          then null
    else (p_row ->> 'place_id')::uuid
  end;
$$;

select public.add_audit('public.requisition');
select public.add_audit('public.requisition_line');

-- As in 20261218000022, plus the requisition tables, read with req.create at
-- the place; the policy below adds req.approve, as the tables' read policies do.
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
    when p_table in ('requisition', 'requisition_line') then 'req.create'
    else 'unlisted' end;
$$;

-- As in 20261218000019, plus: requisition history is also readable with req.approve.
alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then
                public.can(public.audit_read_permission(table_name), place_id)
                or (table_name in ('menu_option', 'item_place_setting', 'item_price', 'vendor', 'vendor_category')
                    and private.reaches_beneath(place_id))
                or (table_name in ('requisition', 'requisition_line')
                    and public.can('req.approve', place_id))
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              when table_name in ('item_category', 'item') then public.can_everywhere('admin.items')
              else public.can_everywhere('admin.users') end);

-- ------------------------------------------------------------- sync

select public.sync_register('public.requisition', 'transaction', 'place_id', null, 'period_start',
                            'public.requisition_write_rule');
select public.sync_register('public.requisition_line', 'transaction', null, 'private.requisition_line_place',
                            null, 'public.requisition_line_write_rule', 'private.requisition_line_date');
