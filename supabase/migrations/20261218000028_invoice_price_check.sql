-- T32 price check (data model section 5, flags; section 6, invoice_flag)
--
-- A server trigger sets `invoice.flags` whenever an invoice or one of its lines
-- is written, and raises or resolves the `invoice_flag` alert to match:
--   price_high      a live line's unit_price is above the standard price times
--                   (1 + app_setting price_tolerance). The standard price is the
--                   item_price valid on the invoice's date, from the nearest place
--                   at or above the kitchen. No standard price: no flag.
--   total_mismatch  the live lines exist and their line_totals differ from
--                   total_amount by more than 0.01.
-- Flags are worked out again only when the invoice or a line is written, never
-- when a price list changes, so a later price never re-flags an old invoice.
--
-- The alert is open while the flags are not empty and the invoice is `recorded`;
-- it is resolved when the flags clear, the invoice is deleted, or an admin marks
-- it `reviewed`.
--
-- Marking an invoice `reviewed` (recorded -> reviewed, nothing else) needs
-- invoice.manage at the kitchen and a non-empty reason, which is the admin's
-- note and is kept in the audit log with the change.
--
-- New refusal code (for the app to translate):
--   reason_required  the status moves to `reviewed` with no note
-- ------------------------------------------------------------- the check

-- The flags an invoice should carry now, in a fixed order.
create or replace function private.invoice_flags_for(p_invoice_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  i       public.invoice;
  v_tol   numeric := coalesce((select (value #>> '{}')::numeric from public.app_setting
                                where key = 'price_tolerance'), 0);
  v_sum   numeric;
  v_count int;
  v_flags text[] := '{}';
begin
  select * into i from public.invoice where id = p_invoice_id;
  if i.id is null or i.deleted_at is not null then
    return v_flags;
  end if;

  if exists (select 1 from public.invoice_line l
              where l.invoice_id = i.id and l.deleted_at is null
                and public.item_price_on(l.item_id, i.place_id, i.invoice_date) is not null
                and l.unit_price > public.item_price_on(l.item_id, i.place_id, i.invoice_date) * (1 + v_tol)) then
    v_flags := v_flags || array['price_high'];
  end if;

  select coalesce(sum(line_total), 0), count(*) into v_sum, v_count
    from public.invoice_line where invoice_id = i.id and deleted_at is null;
  if v_count > 0 and abs(v_sum - i.total_amount) > 0.01 then
    v_flags := v_flags || array['total_mismatch'];
  end if;
  return v_flags;
end;
$$;
revoke all on function private.invoice_flags_for(uuid) from public, anon, authenticated;

-- Sets the flags and the alert of one invoice to what they should be.
create or replace function private.refresh_invoice_flags(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  i       public.invoice;
  v_flags text[];
begin
  select * into i from public.invoice where id = p_invoice_id;
  if i.id is null then
    return;
  end if;
  v_flags := private.invoice_flags_for(i.id);
  if v_flags is distinct from i.flags then
    update public.invoice set flags = v_flags where id = i.id;
  end if;

  if cardinality(v_flags) > 0 and i.status = 'recorded' and i.deleted_at is null then
    perform private.raise_alert('invoice_flag', i.place_id, null, null, i.id,
                                jsonb_build_object('invoice_no', i.invoice_no, 'flags', to_jsonb(v_flags)),
                                now());
  else
    update public.alert
       set status = 'resolved', resolved_at = now()
     where kind = 'invoice_flag' and place_id = i.place_id and ref_id = i.id
       and item_id is null and day is null and status <> 'resolved';
  end if;
end;
$$;
revoke all on function private.refresh_invoice_flags(uuid) from public, anon, authenticated;

create or replace function private.invoice_flags_on_invoice()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform private.refresh_invoice_flags(new.id);
  return null;
end;
$$;
revoke all on function private.invoice_flags_on_invoice() from public, anon, authenticated;

create or replace function private.invoice_flags_on_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform private.refresh_invoice_flags(new.invoice_id);
  return null;
end;
$$;
revoke all on function private.invoice_flags_on_line() from public, anon, authenticated;

-- Deferred, so the invoice and all its lines are in before it looks. Writing the
-- flags is not in the column list, so the trigger does not call itself.
create constraint trigger invoice_flags
  after insert or update of place_id, vendor_id, invoice_date, total_amount, status, deleted_at
  on public.invoice
  deferrable initially deferred
  for each row execute function private.invoice_flags_on_invoice();
create constraint trigger invoice_line_flags
  after insert or update on public.invoice_line
  deferrable initially deferred
  for each row execute function private.invoice_flags_on_line();

-- ------------------------------------------------------------- the write rules
-- As in 20261218000027, plus the move to `reviewed`.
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
      if not (o.status = 'recorded' and n.status = 'reviewed') then
        return 'not_editable';
      end if;
      if not private.reason_given() then
        return 'reason_required';
      end if;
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

-- As in 20261218000027, except that the server's own update of the flags, made
-- from inside the check above (trigger depth 2), is let through: flags stay the
-- server's, whatever a device sends.
create or replace function private.invoice_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  if auth.uid() is not null and pg_trigger_depth() <= 1 then
    v := public.invoice_write_rule('upsert', case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
    if v is not null then
      raise exception 'invoice refused: %', v using errcode = 'insufficient_privilege';
    end if;
    new.flags := case when tg_op = 'UPDATE' then old.flags else '{}' end;
  end if;
  return new;
end;
$$;
revoke all on function private.invoice_guard() from public, anon, authenticated;
