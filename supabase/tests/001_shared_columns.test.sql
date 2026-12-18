begin;
select plan(9);

create table public.scratch (id uuid primary key default gen_random_uuid(), name text);
select public.add_sync_columns('public.scratch');

select has_column('public', 'scratch', 'version', 'sync columns added');
select has_trigger('public', 'scratch', 'touch_row', 'trigger attached');

insert into public.scratch (id, name, updated_at, version, created_by)
values ('00000000-0000-0000-0000-000000000001', 'a',
        '2000-01-01', 99, '00000000-0000-0000-0000-0000000000aa');

select is((select version from public.scratch), 1, 'insert: version is 1 whatever the client sent');
select ok((select updated_at > now() - interval '1 minute' from public.scratch),
          'insert: client updated_at ignored');
select is((select created_by from public.scratch), null,
          'insert: client created_by ignored');

update public.scratch set name = 'b', updated_at = '2000-01-01', version = 50;
select is((select version from public.scratch), 2, 'update: version 2, client value ignored');
select ok((select updated_at > now() - interval '1 minute' from public.scratch),
          'update: client updated_at ignored');

update public.scratch set name = 'c', created_at = '2000-01-01';
select is((select version from public.scratch), 3, 'third write: version 3');
select ok((select created_at > now() - interval '1 minute' from public.scratch),
          'created_at cannot be changed');

select * from finish();
rollback;
