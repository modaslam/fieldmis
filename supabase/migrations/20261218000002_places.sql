-- T03 places (data model section 2)
-- Row-level security is switched on here with no policies, so nothing is
-- readable until T04 adds policies that call can().

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------- tables

create table public.place_type (
  key             text primary key,
  label           text not null,
  parent_type_key text references public.place_type (key),
  holds_stock     boolean not null default false,
  reports_daily   boolean not null default false,
  counted         boolean not null default false,
  sort            int not null default 0
);

create table public.place (
  id               uuid primary key default gen_random_uuid(),
  type_key         text not null references public.place_type (key),
  parent_id        uuid references public.place (id),
  name             text not null,
  code             text,
  timezone         text,
  currency_code    text,
  locale           text,
  working_weekdays int[],
  attrs            jsonb not null default '{}',
  active           boolean not null default true
);
select public.add_sync_columns('public.place');
create index place_parent_id_idx on public.place (parent_id);
create index place_type_key_idx on public.place (type_key);

create table public.place_closure (
  ancestor_id   uuid not null references public.place (id) on delete cascade,
  descendant_id uuid not null references public.place (id) on delete cascade,
  depth         int not null,
  primary key (ancestor_id, descendant_id)
);
create index place_closure_descendant_idx on public.place_closure (descendant_id);

create table public.place_link (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'supplies' check (kind in ('supplies')),
  from_place_id uuid not null references public.place (id),
  to_place_id   uuid not null references public.place (id),
  valid_from    date not null,
  valid_to      date,
  check (valid_to is null or valid_to >= valid_from)
);
select public.add_sync_columns('public.place_link');
-- a school is supplied by one kitchen at a time (added after the sync columns exist)
alter table public.place_link add constraint place_link_no_overlap exclude using gist (
  kind with =,
  to_place_id with =,
  daterange(valid_from, valid_to, '[]') with &&
) where (deleted_at is null);
create index place_link_from_idx on public.place_link (from_place_id);

create table public.place_target (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.place (id),
  target_key text not null,
  value      numeric not null,
  valid_from date not null,
  valid_to   date,
  check (valid_to is null or valid_to >= valid_from)
);
select public.add_sync_columns('public.place_target');
alter table public.place_target add constraint place_target_no_overlap exclude using gist (
  place_id with =,
  target_key with =,
  daterange(valid_from, valid_to, '[]') with &&
) where (deleted_at is null);

create table public.calendar_exception (
  id       uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.place (id),
  day      date not null,
  kind     text not null check (kind in ('closed', 'open')),
  note     text
);
select public.add_sync_columns('public.calendar_exception');
create index calendar_exception_place_idx on public.calendar_exception (place_id, day);

alter table public.place_type          enable row level security;
alter table public.place               enable row level security;
alter table public.place_closure       enable row level security;
alter table public.place_link          enable row level security;
alter table public.place_target        enable row level security;
alter table public.calendar_exception  enable row level security;

-- place_closure is never written by the app, only by the trigger below.
revoke insert, update, delete, truncate on public.place_closure from public, anon, authenticated;

-- ---------------------------------------------------- tree rules (before)

create or replace function public.place_check_parent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  want_parent_type text;
  parent_type      text;
begin
  if tg_op = 'UPDATE'
     and new.parent_id is not distinct from old.parent_id
     and new.type_key = old.type_key then
    return new;
  end if;

  select parent_type_key into want_parent_type
    from public.place_type where key = new.type_key;

  if new.parent_id is null then
    if want_parent_type is not null then
      raise exception 'a place of type % needs a parent of type %', new.type_key, want_parent_type
        using errcode = 'check_violation';
    end if;
  else
    select type_key into parent_type from public.place where id = new.parent_id;
    if parent_type is distinct from want_parent_type then
      raise exception 'parent of type % is not allowed for type % (expected %)',
        parent_type, new.type_key, want_parent_type
        using errcode = 'check_violation';
    end if;
  end if;

  -- no cycles: the new parent must not be the place itself or inside its subtree
  if tg_op = 'UPDATE' and new.parent_id is not null and exists (
       select 1 from public.place_closure
        where ancestor_id = new.id and descendant_id = new.parent_id) then
    raise exception 'moving place % under % would make a cycle', new.id, new.parent_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger place_check_parent
  before insert or update of parent_id, type_key on public.place
  for each row execute function public.place_check_parent();

-- ------------------------------------------- closure maintenance (after)

create or replace function public.place_maintain_closure()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.place_closure (ancestor_id, descendant_id, depth)
    values (new.id, new.id, 0);
    if new.parent_id is not null then
      insert into public.place_closure (ancestor_id, descendant_id, depth)
      select c.ancestor_id, new.id, c.depth + 1
        from public.place_closure c
       where c.descendant_id = new.parent_id;
    end if;
    return new;
  end if;

  -- parent changed: rebuild the rows that link the moved subtree to its ancestors
  if new.parent_id is distinct from old.parent_id then
    delete from public.place_closure
     where descendant_id in (select descendant_id from public.place_closure where ancestor_id = new.id)
       and ancestor_id not in (select descendant_id from public.place_closure where ancestor_id = new.id);

    if new.parent_id is not null then
      insert into public.place_closure (ancestor_id, descendant_id, depth)
      select sup.ancestor_id, sub.descendant_id, sup.depth + 1 + sub.depth
        from public.place_closure sup
        join public.place_closure sub on sub.ancestor_id = new.id
       where sup.descendant_id = new.parent_id;
    end if;
  end if;
  return new;
end;
$$;

create trigger place_maintain_closure
  after insert or update of parent_id on public.place
  for each row execute function public.place_maintain_closure();

-- ------------------------------------------------------ setting lookups

-- Nearest ancestor's (or own) non-null value, as text.
-- working_weekdays comes back as an array literal, e.g. '{1,2,3,4,5}', castable to int[].
create or replace function public.place_setting(p_place_id uuid, p_column text)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  result text;
begin
  if p_column not in ('timezone', 'currency_code', 'locale', 'working_weekdays') then
    raise exception 'place_setting: unknown column %', p_column
      using errcode = 'invalid_parameter_value';
  end if;

  execute format(
    'select p.%1$I::text
       from public.place_closure c
       join public.place p on p.id = c.ancestor_id
      where c.descendant_id = $1 and p.%1$I is not null
      order by c.depth
      limit 1', p_column)
    into result using p_place_id;
  return result;
end;
$$;

-- Today's date at the place, in its (inherited) time zone. UTC if none is set anywhere above it.
create or replace function public.place_today(p_place_id uuid)
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone coalesce(public.place_setting(p_place_id, 'timezone'), 'UTC'))::date;
$$;
