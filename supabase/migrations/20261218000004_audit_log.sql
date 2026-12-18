-- T05 audit log (data model section 7)

-- ---------------------------------------------------------------- table

create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     uuid,
  place_id   uuid,
  action     text not null check (action in ('insert', 'update', 'delete')),
  old_row    jsonb,
  new_row    jsonb,
  reason     text,
  actor_id   uuid,
  at         timestamptz not null default now(),
  mutation_id uuid
);
create index audit_log_row_idx   on public.audit_log (table_name, row_id, at);
create index audit_log_place_idx on public.audit_log (place_id, at);

alter table public.audit_log enable row level security;

-- Insert-only: the app roles may read (through the policy below) and nothing else.
-- Rows are written by audit_row(), which runs as the table owner.
revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

-- The owner is not stopped by grants, so refuse changes in a trigger as well.
create or replace function public.audit_log_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'audit_log is insert-only' using errcode = '42501';
end;
$$;

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_immutable();

-- ------------------------------------------------------- place lookup

-- The place an audited row belongs to, worked out from the row as jsonb.
-- Most tables carry place_id; the others are listed here. A table with no
-- place (profile) gives null. Add a line when a new audited table has no
-- place_id column of its own.
create or replace function public.audit_place_id(p_table text, p_row jsonb)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_table
    when 'place'      then (p_row ->> 'id')::uuid
    when 'place_link' then (p_row ->> 'from_place_id')::uuid  -- the kitchen side
    when 'profile'    then null
    else (p_row ->> 'place_id')::uuid
  end;
$$;

-- ------------------------------------------------------------ trigger

-- Writes one audit_log row per insert, update or delete. A soft delete
-- (deleted_at going from null to a value) is recorded as action 'delete'.
-- Reason and mutation id arrive through transaction-local settings that
-- sync_push sets; they are null for any other writer.
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old    jsonb;
  v_new    jsonb;
  v_action text;
  v_ref    jsonb;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_action := 'insert';
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_action := case
      when v_old ->> 'deleted_at' is null and v_new ->> 'deleted_at' is not null then 'delete'
      else 'update' end;
  else
    v_old := to_jsonb(old);
    v_action := 'delete';
  end if;
  v_ref := coalesce(v_new, v_old);

  insert into public.audit_log
    (table_name, row_id, place_id, action, old_row, new_row, reason, actor_id, mutation_id)
  values (
    tg_table_name,
    (v_ref ->> 'id')::uuid,
    public.audit_place_id(tg_table_name, v_ref),
    v_action,
    v_old,
    v_new,
    nullif(current_setting('app.reason', true), ''),
    auth.uid(),
    nullif(current_setting('app.mutation_id', true), '')::uuid
  );
  return null;
end;
$$;

revoke all on function public.audit_row() from public, anon, authenticated;

-- Attaches the audit trigger to a table.
create or replace function public.add_audit(tbl regclass)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  execute format('drop trigger if exists audit_row on %s', tbl);
  execute format(
    'create trigger audit_row after insert or update or delete on %s
       for each row execute function public.audit_row()', tbl);
end;
$$;

revoke all on function public.add_audit(regclass) from public, anon, authenticated;

-- Tables marked A in the data model so far.
select public.add_audit('public.place');
select public.add_audit('public.place_link');
select public.add_audit('public.place_target');
select public.add_audit('public.calendar_exception');
select public.add_audit('public.profile');
select public.add_audit('public.assignment');

-- --------------------------------------------------------- read policy

-- Readable where the user can reach the row's place. Rows with no place
-- (profile changes) are for those who manage users.
create policy audit_log_read on public.audit_log
  for select to authenticated
  using (case when place_id is null then public.can('admin.users', null)
              else public.can(null, place_id) end);
