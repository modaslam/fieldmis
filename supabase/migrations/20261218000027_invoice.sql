-- T31 invoices with photo (data model section 5)
--
-- invoice and invoice_line, synced and audited, and the private `invoices`
-- Storage bucket. The price-check trigger that sets `flags` is the next task
-- (T32); until then `flags` stays empty and `status` stays `recorded`.
--
-- Who may do what:
--   read     stock.view or invoice.manage at the kitchen (lines: their invoice's)
--   write    invoice.manage at the kitchen, through sync_push (and a trigger for
--            a signed-in writer on any other path)
--   photo    Storage object `<place_id>/<invoice_id>.<ext>` in bucket `invoices`:
--            read with stock.view or invoice.manage, written with invoice.manage
--
-- Set by the server, whatever the device sends: `flags` (kept as it was; empty
-- for a new invoice). A new invoice is `recorded`; the status does not change here.
--
-- Refusal codes (for the app to translate):
--   not_permitted    no invoice.manage at the kitchen
--   not_stock_place  the place is not of a type that holds stock
--   not_editable     the kitchen or the invoice of a line changes, or the status is not `recorded`
--   wrong_place      the linked request belongs to another kitchen
--   bad_image_path   image_path is not `<place_id>/<invoice_id>.<ext>`
-- ------------------------------------------------------------- invoice
create table public.invoice (
  id              uuid primary key,
  place_id        uuid not null references public.place (id),
  vendor_id       uuid not null references public.vendor (id),
  requisition_id  uuid references public.requisition (id),
  invoice_no      text not null check (btrim(invoice_no) <> ''),
  invoice_date    date not null,
  total_amount    numeric(14,2) not null check (total_amount >= 0),
  currency_code   char(3) not null,
  image_path      text,
  flags           text[] not null default '{}',
  status          text not null default 'recorded' check (status in ('recorded', 'reviewed'))
);
select public.add_sync_columns('public.invoice');
alter table public.invoice enable row level security;
revoke all on public.invoice from anon;
create index invoice_place_idx on public.invoice (place_id, invoice_date);
create index invoice_vendor_idx on public.invoice (vendor_id);
create index invoice_requisition_idx on public.invoice (requisition_id);

create table public.invoice_line (
  id          uuid primary key,
  invoice_id  uuid not null references public.invoice (id),
  item_id     uuid not null references public.item (id),
  qty         numeric(14,3) not null check (qty >= 0),
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  line_total  numeric(14,2) not null check (line_total >= 0)
);
select public.add_sync_columns('public.invoice_line');
alter table public.invoice_line enable row level security;
revoke all on public.invoice_line from anon;
create index invoice_line_invoice_idx on public.invoice_line (invoice_id);
create index invoice_line_item_idx on public.invoice_line (item_id);

-- Receipts may now point at an invoice (the column came with the stock ledger).
alter table public.stock_movement
  add constraint stock_movement_invoice_fk foreign key (invoice_id) references public.invoice (id);
create index stock_movement_invoice_idx on public.stock_movement (invoice_id);

-- ------------------------------------------------------------- reading
-- Who reads an invoice at a kitchen.
create or replace function private.can_read_invoice(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can('stock.view', p_place_id) or public.can('invoice.manage', p_place_id);
$$;
revoke all on function private.can_read_invoice(uuid) from public, anon;
grant execute on function private.can_read_invoice(uuid) to authenticated;

-- The invoice a line belongs to, read past row-level security.
create or replace function private.invoice_of(p_invoice_id uuid)
returns public.invoice
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from public.invoice where id = p_invoice_id;
$$;
revoke all on function private.invoice_of(uuid) from public, anon, authenticated;

-- The place of a line (its invoice's), for the sync registry and the audit log.
create or replace function private.invoice_line_place(p_row jsonb)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select place_id from public.invoice where id = (p_row ->> 'invoice_id')::uuid;
$$;
revoke all on function private.invoice_line_place(jsonb) from public, anon;
grant execute on function private.invoice_line_place(jsonb) to authenticated;

-- The day of a line (its invoice's date), for the 60-day sync window.
create or replace function private.invoice_line_date(p_row jsonb)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select invoice_date from public.invoice where id = (p_row ->> 'invoice_id')::uuid;
$$;
revoke all on function private.invoice_line_date(jsonb) from public, anon;
grant execute on function private.invoice_line_date(jsonb) to authenticated;

create or replace function private.can_read_invoice_line(p_invoice_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.invoice i
                  where i.id = p_invoice_id and private.can_read_invoice(i.place_id));
$$;
revoke all on function private.can_read_invoice_line(uuid) from public, anon;
grant execute on function private.can_read_invoice_line(uuid) to authenticated;

create or replace function private.can_manage_invoice_line(p_invoice_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.invoice i
                  where i.id = p_invoice_id and public.can('invoice.manage', i.place_id));
$$;
revoke all on function private.can_manage_invoice_line(uuid) from public, anon;
grant execute on function private.can_manage_invoice_line(uuid) to authenticated;

create policy invoice_read on public.invoice
  for select to authenticated using (private.can_read_invoice(place_id));
create policy invoice_insert on public.invoice
  for insert to authenticated with check (public.can('invoice.manage', place_id));
create policy invoice_update on public.invoice
  for update to authenticated
  using (public.can('invoice.manage', place_id)) with check (public.can('invoice.manage', place_id));

create policy invoice_line_read on public.invoice_line
  for select to authenticated using (private.can_read_invoice_line(invoice_id));
create policy invoice_line_insert on public.invoice_line
  for insert to authenticated with check (private.can_manage_invoice_line(invoice_id));
create policy invoice_line_update on public.invoice_line
  for update to authenticated
  using (private.can_manage_invoice_line(invoice_id)) with check (private.can_manage_invoice_line(invoice_id));

-- ------------------------------------------------------------- the write rules
create or replace function public.invoice_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  o public.invoice;
  n public.invoice;
  r public.requisition;
begin
  n := jsonb_populate_record(null::public.invoice, p_new);
  if p_old is not null then
    o := jsonb_populate_record(null::public.invoice, p_old);
    if o.place_id is distinct from n.place_id then
      return 'not_editable';
    end if;
    if o.status is distinct from n.status then
      return 'not_editable';
    end if;
  elsif n.status is distinct from 'recorded' then
    return 'not_editable';
  end if;

  if not public.can('invoice.manage', n.place_id) then
    return 'not_permitted';
  end if;
  if p_old is null and not exists (select 1 from public.place p join public.place_type pt on pt.key = p.type_key
                                    where p.id = n.place_id and pt.holds_stock) then
    return 'not_stock_place';
  end if;
  if n.image_path is not null
     and n.image_path !~ ('^' || n.place_id::text || '/' || n.id::text || '\.[A-Za-z0-9]+$') then
    return 'bad_image_path';
  end if;
  if n.requisition_id is not null then
    r := private.requisition_of(n.requisition_id);
    if r.id is not null and r.place_id <> n.place_id then
      return 'wrong_place';
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.invoice_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.invoice_write_rule(text, jsonb, jsonb) to sync_writer;

create or replace function public.invoice_line_write_rule(p_op text, p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  o public.invoice_line;
  n public.invoice_line;
  i public.invoice;
begin
  n := jsonb_populate_record(null::public.invoice_line, p_new);
  if p_old is not null then
    o := jsonb_populate_record(null::public.invoice_line, p_old);
    if o.invoice_id is distinct from n.invoice_id then
      return 'not_editable';
    end if;
  end if;
  i := private.invoice_of(n.invoice_id);
  if i.id is null then
    return null;  -- no such invoice: the constraints answer
  end if;
  if not public.can('invoice.manage', i.place_id) then
    return 'not_permitted';
  end if;
  return null;
end;
$$;
revoke all on function public.invoice_line_write_rule(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.invoice_line_write_rule(text, jsonb, jsonb) to sync_writer;

-- The same rules as triggers, for a signed-in writer on any path. Writers with
-- no user (migrations, loaders, the price-check trigger of T32) are not checked.
create or replace function private.invoice_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is not null then
    v := public.invoice_write_rule('upsert', case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'invoice refused: %', v using errcode = 'insufficient_privilege';
    end if;
    -- flags belong to the server
    new.flags := case when tg_op = 'UPDATE' then old.flags else '{}' end;
  end if;
  return new;
end;
$$;
revoke all on function private.invoice_guard() from public, anon, authenticated;
create trigger invoice_guard
  before insert or update on public.invoice
  for each row execute function private.invoice_guard();

create or replace function private.invoice_line_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is not null then
    v := public.invoice_line_write_rule('upsert', case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'invoice_line refused: %', v using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.invoice_line_guard() from public, anon, authenticated;
create trigger invoice_line_guard
  before insert or update on public.invoice_line
  for each row execute function private.invoice_line_guard();

-- ------------------------------------------------------------- audit
-- As in 20261218000025, plus invoice_line, which belongs to its invoice's place.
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
    when 'invoice_line'     then private.invoice_line_place(p_row)
    when 'profile'          then null
    else (p_row ->> 'place_id')::uuid
  end;
$$;
select public.add_audit('public.invoice');
select public.add_audit('public.invoice_line');

-- As in 20261218000025, plus the invoice tables, read with stock.view at the
-- place; the policy below adds invoice.manage, as the tables' read policies do.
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
    when p_table in ('invoice', 'invoice_line') then 'stock.view'
    else 'unlisted' end;
$$;
alter policy audit_log_read on public.audit_log
  using (case when place_id is not null then
                public.can(public.audit_read_permission(table_name), place_id)
                or (table_name in ('menu_option', 'item_place_setting', 'item_price', 'vendor', 'vendor_category')
                    and private.reaches_beneath(place_id))
                or (table_name in ('requisition', 'requisition_line')
                    and public.can('req.approve', place_id))
                or (table_name in ('invoice', 'invoice_line')
                    and public.can('invoice.manage', place_id))
              when table_name = 'profile' then row_id = auth.uid() or private.can_manage_user(row_id)
              when table_name in ('item_category', 'item') then public.can_everywhere('admin.items')
              else public.can_everywhere('admin.users') end);

-- ------------------------------------------------------------- sync
select public.sync_register('public.invoice', 'transaction', 'place_id', null, 'invoice_date',
                            'public.invoice_write_rule');
select public.sync_register('public.invoice_line', 'transaction', null, 'private.invoice_line_place',
                            null, 'public.invoice_line_write_rule', 'private.invoice_line_date');

-- ------------------------------------------------------------- the photo bucket
-- Path `<place_id>/<invoice_id>.<ext>`. The kitchen is the first folder; a
-- name of any other shape belongs to no kitchen and nobody may touch it.
insert into storage.buckets (id, name, public)
values ('invoices', 'invoices', false)
on conflict (id) do update set public = false;

create or replace function private.invoice_object_place(p_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;
revoke all on function private.invoice_object_place(text) from public, anon;
grant execute on function private.invoice_object_place(text) to authenticated;

create policy invoices_object_read on storage.objects
  for select to authenticated
  using (bucket_id = 'invoices' and private.invoice_object_place(name) is not null
         and private.can_read_invoice(private.invoice_object_place(name)));
create policy invoices_object_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'invoices' and private.invoice_object_place(name) is not null
              and public.can('invoice.manage', private.invoice_object_place(name)));
create policy invoices_object_update on storage.objects
  for update to authenticated
  using (bucket_id = 'invoices' and private.invoice_object_place(name) is not null
         and public.can('invoice.manage', private.invoice_object_place(name)))
  with check (bucket_id = 'invoices' and private.invoice_object_place(name) is not null
              and public.can('invoice.manage', private.invoice_object_place(name)));
