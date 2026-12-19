-- T37 security pass: no table without row-level security, Storage buckets private.
begin;
select plan(5);

-- Every ordinary or partitioned table in public, with the names of any that
-- have row-level security off. A new table that forgets it fails here.
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity),
  '',
  'every table in public has row-level security on');

-- Same for the private schema, where helper tables could be added later.
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity),
  '',
  'every table in private has row-level security on');

-- The test is not vacuous: there are tables to check.
select ok(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')) > 20,
  'the coverage test sees the application tables');

-- Views skip row-level security unless they run as the caller.
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'v'
      and not coalesce((select option_value = 'true'
                          from pg_options_to_table(c.reloptions)
                         where option_name = 'security_invoker'), false)),
  '',
  'every view in public runs with the caller''s rights');

-- No Storage bucket is public.
select is(
  (select coalesce(string_agg(id, ', ' order by id), '') from storage.buckets where public),
  '',
  'no Storage bucket is public');

select * from finish();
rollback;
