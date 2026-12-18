-- T02 shared columns and triggers (data model section 1)

create extension if not exists pgtap with schema extensions;

-- Server-side stamping of sync columns. Client-sent values are ignored.
create or replace function public.touch_row()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
    new.updated_at := now();
    new.updated_by := auth.uid();
    new.version := 1;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    new.updated_by := auth.uid();
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

-- Adds the synced columns to a table and attaches the touch_row trigger.
create or replace function public.add_sync_columns(tbl regclass)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  execute format($f$
    alter table %s
      add column if not exists created_at timestamptz not null default now(),
      add column if not exists created_by uuid,
      add column if not exists updated_at timestamptz not null default now(),
      add column if not exists updated_by uuid,
      add column if not exists version int not null default 1,
      add column if not exists deleted_at timestamptz
  $f$, tbl);

  execute format('drop trigger if exists touch_row on %s', tbl);
  execute format(
    'create trigger touch_row before insert or update on %s
       for each row execute function public.touch_row()', tbl);
end;
$$;

-- No access for anon unless a later migration grants it explicitly.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
