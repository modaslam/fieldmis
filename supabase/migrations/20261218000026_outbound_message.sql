-- T30 outbound_message (data model section 7)
--
-- The log of mail the server sends. Not a synced or audited table: it is the
-- audit of its own kind of event. Only the server writes it (the send-requisition
-- Edge Function, with the service role); a signed-in user may read the messages
-- about requests at places where they hold req.approve.
create table public.outbound_message (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('requisition_email')),
  to_address  text not null,
  subject     text not null,
  ref_id      uuid,  -- the requisition, for kind requisition_email
  status      text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  error       text,
  sent_at     timestamptz
);
alter table public.outbound_message enable row level security;
revoke all on public.outbound_message from anon, authenticated;
grant select on public.outbound_message to authenticated;
create index outbound_message_ref_idx on public.outbound_message (ref_id);

create or replace function private.can_read_outbound_message(p_kind text, p_ref_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_kind = 'requisition_email'
     and exists (select 1 from public.requisition r
                  where r.id = p_ref_id and public.can('req.approve', r.place_id));
$$;
revoke all on function private.can_read_outbound_message(text, uuid) from public, anon;
grant execute on function private.can_read_outbound_message(text, uuid) to authenticated;

create policy outbound_message_read on public.outbound_message
  for select to authenticated using (private.can_read_outbound_message(kind, ref_id));
