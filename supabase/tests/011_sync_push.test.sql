begin;
select plan(41);

-- ------------------------------------------------------------- fixtures
-- Set up as postgres (row-level security does not apply to the owner).

insert into public.place_type (key, label, parent_type_key, holds_stock, reports_daily, counted, sort) values
  ('country', 'Country', null,      false, false, false, 1),
  ('region',  'Region',  'country', false, false, false, 2),
  ('kitchen', 'Kitchen', 'region',  true,  true,  false, 3);

-- C1 > R1 > K1      C1 > R2 > K2
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C1', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region',  'c0000000-0000-0000-0000-000000000001', 'R2');
insert into public.place (id, type_key, parent_id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2');

insert into public.role (key, label) values ('head_chef', 'Head chef'), ('place_admin', 'Place admin');
insert into public.role_permission (role_key, permission) values
  ('head_chef', 'daily.view'), ('head_chef', 'daily.enter'),
  ('place_admin', 'daily.view'), ('place_admin', 'admin.places');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'chef@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'admin2@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'nobody@test.invalid');
insert into public.profile (id, full_name)
select id, split_part(email, '@', 1) from auth.users where email like '%@test.invalid';
-- chef at K1; admin manages places in R1 only; admin2 in R2 only
insert into public.assignment (user_id, role_key, place_id) values
  ('10000000-0000-0000-0000-000000000001', 'head_chef',   'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'place_admin', 'a0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 'place_admin', 'a0000000-0000-0000-0000-000000000002');

-- existing exceptions: one at K1, one at K2
insert into public.calendar_exception (id, place_id, day, kind, note) values
  ('f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', current_date + 5, 'closed', 'v1'),
  ('f0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', current_date + 5, 'closed', 'k2');

-- A scratch synced table with a write rule: refuses a note of 'bad'.
create table public.scratch_push (
  id       uuid primary key,
  place_id uuid not null references public.place (id),
  note     text
);
select public.add_sync_columns('public.scratch_push');
alter table public.scratch_push enable row level security;
create policy scratch_push_read on public.scratch_push
  for select to authenticated using (public.can(null, place_id));
create policy scratch_push_insert on public.scratch_push
  for insert to authenticated with check (public.can('admin.places', place_id));
create policy scratch_push_update on public.scratch_push
  for update to authenticated
  using (public.can('admin.places', place_id)) with check (public.can('admin.places', place_id));
grant select, insert, update, delete on public.scratch_push to authenticated;
create function public.scratch_push_rule(p_op text, p_old jsonb, p_new jsonb) returns text
language sql as $$ select case when p_new ->> 'note' = 'bad' then 'note may not be bad' end $$;
select public.sync_register('public.scratch_push', 'reference', 'place_id', null, null, 'public.scratch_push_rule');

-- ------------------------------------------------------------- grants

select ok(not has_table_privilege('authenticated', 'public.scratch_push', 'insert'),
  'registering a table takes its insert grant from authenticated');
select ok(has_table_privilege('authenticated', 'public.scratch_push', 'select'),
  'registering a table leaves select to authenticated');
select ok(not has_function_privilege('anon', 'public.sync_push(jsonb)', 'execute'),
  'anon cannot call sync_push');

select tests.test_login('10000000-0000-0000-0000-000000000002');

select throws_ok(
  $$insert into public.calendar_exception (place_id, day, kind)
    values ('b0000000-0000-0000-0000-000000000001', current_date, 'closed')$$,
  '42501', null, 'authenticated cannot insert into a synced table directly');
select throws_ok(
  $$update public.calendar_exception set note = 'x' where id = 'f0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'authenticated cannot update a synced table directly');
select throws_ok(
  $$delete from public.place where id = 'b0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'authenticated cannot delete from a synced table directly');
select throws_ok(
  $$select * from public.sync_mutation$$,
  '42501', null, 'authenticated cannot read sync_mutation directly');

-- ------------------------------------------------------------- applied, once

select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000001",
                       "table": "calendar_exception", "op": "upsert", "base_version": null,
                       "row": {"id": "f1000000-0000-0000-0000-000000000001",
                               "place_id": "b0000000-0000-0000-0000-000000000001",
                               "day": "2027-01-04", "kind": "closed", "note": "new",
                               "version": 99, "updated_at": "2000-01-01T00:00:00Z"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000001", "status": "applied", "version": 1}'::jsonb,
  'a new row in reach is applied, at version 1 whatever the device sent');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000001",
                       "table": "calendar_exception", "op": "upsert", "base_version": null,
                       "row": {"id": "f1000000-0000-0000-0000-000000000001",
                               "place_id": "b0000000-0000-0000-0000-000000000001",
                               "day": "2027-01-04", "kind": "closed", "note": "new"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000001", "status": "applied", "version": 1}'::jsonb,
  'the same mutation sent again returns the stored result');
select is((select version from public.calendar_exception where id = 'f1000000-0000-0000-0000-000000000001'), 1,
  'the same mutation sent twice is applied once (version unchanged)');

-- ------------------------------------------------------------- one bad record

select is(
  (select jsonb_agg(r ->> 'status' order by n) from jsonb_array_elements(public.sync_push($$[
     {"mutation_id": "20000000-0000-0000-0000-000000000002",
      "table": "calendar_exception", "op": "upsert",
      "row": {"id": "f1000000-0000-0000-0000-000000000002",
              "place_id": "b0000000-0000-0000-0000-000000000002",
              "day": "2027-01-05", "kind": "closed"}},
     {"mutation_id": "20000000-0000-0000-0000-000000000003",
      "table": "calendar_exception", "op": "upsert",
      "row": {"id": "f1000000-0000-0000-0000-000000000003",
              "place_id": "b0000000-0000-0000-0000-000000000001",
              "day": "2027-01-06", "kind": "closed"}}]$$)) with ordinality x(r, n)),
  '["rejected", "applied"]'::jsonb,
  'a mutation outside reach is rejected and the next one in the batch is applied');

reset role;
select is((select count(*)::int from public.calendar_exception where id = 'f1000000-0000-0000-0000-000000000002'), 0,
  'the rejected row was not written');
select is((select result ->> 'reason' from public.sync_mutation where id = '20000000-0000-0000-0000-000000000002'),
  'not_permitted', 'the rejection and its reason are recorded');
select is((select count(*)::int from public.calendar_exception where id = 'f1000000-0000-0000-0000-000000000003'), 1,
  'the record after the rejected one is written');
select is((select count(*)::int from public.audit_log where row_id = 'f1000000-0000-0000-0000-000000000001'), 1,
  'the mutation sent twice left one audit row');

-- ------------------------------------------------------------- overwrote

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000004",
                       "table": "calendar_exception", "op": "upsert", "base_version": 1,
                       "reason": "first edit",
                       "row": {"id": "f0000000-0000-0000-0000-000000000001", "note": "v2"}}]$$) -> 0 ->> 'status',
  'applied', 'an edit on the current version is applied');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000005",
                       "table": "calendar_exception", "op": "upsert", "base_version": 1,
                       "reason": "stale edit",
                       "row": {"id": "f0000000-0000-0000-0000-000000000001", "note": "v3"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000005", "status": "overwrote", "version": 3}'::jsonb,
  'an edit on a stale base_version still wins and says overwrote');
reset role;

select is((select note from public.calendar_exception where id = 'f0000000-0000-0000-0000-000000000001'), 'v3',
  'the stale edit is the row now');
select is(
  (select array[old_row ->> 'note', new_row ->> 'note'] from public.audit_log
    where mutation_id = '20000000-0000-0000-0000-000000000005'),
  array['v2', 'v3'], 'the audit log has the overwritten and the new version');
select is(
  (select reason from public.audit_log where mutation_id = '20000000-0000-0000-0000-000000000005'),
  'stale edit', 'the reason reaches the audit log');
select is(
  (select array[old_row ->> 'note', new_row ->> 'note'] from public.audit_log
    where mutation_id = '20000000-0000-0000-0000-000000000004'),
  array['v1', 'v2'], 'the audit log has the version before the first edit');
select is(current_setting('app.mutation_id', true), '', 'no mutation id is left set after sync_push');

-- ------------------------------------------------------------- other results

select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000006",
                       "table": "calendar_exception", "op": "delete", "base_version": 3,
                       "row": {"id": "f1000000-0000-0000-0000-000000000003"}}]$$) -> 0 ->> 'status',
  'applied', 'a delete is applied');
select isnt((select deleted_at from public.calendar_exception where id = 'f1000000-0000-0000-0000-000000000003'), null,
  'a delete is soft: the row stays, with deleted_at set');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000007",
                       "table": "calendar_exception", "op": "delete",
                       "row": {"id": "f0000000-0000-0000-0000-000000000002"}}]$$) -> 0 ->> 'reason',
  'not_found', 'delete of a row the caller cannot see is not_found');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000008",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f0000000-0000-0000-0000-000000000002",
                               "place_id": "b0000000-0000-0000-0000-000000000001",
                               "day": "2027-01-07", "kind": "closed"}}]$$) -> 0 ->> 'reason',
  'not_permitted', 'upsert onto an existing row the caller cannot see is not_permitted');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000009",
                       "table": "audit_log", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000009"}}]$$) -> 0 ->> 'reason',
  'unknown_table', 'a table outside the registry is unknown_table');
select is(
  public.sync_push($$[{"mutation_id": "not-a-uuid", "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000010"}}]$$) -> 0 ->> 'reason',
  'invalid', 'a mutation id that is not a uuid is invalid');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000011",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f0000000-0000-0000-0000-000000000001", "colour": "red"}}]$$) -> 0 ->> 'detail',
  'unknown column(s): colour', 'an unknown column is invalid, with the column named');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000012",
                       "table": "scratch_push", "op": "upsert",
                       "row": {"id": "f2000000-0000-0000-0000-000000000001",
                               "place_id": "b0000000-0000-0000-0000-000000000001", "note": "bad"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000012", "status": "rejected",
    "reason": "refused", "detail": "note may not be bad"}'::jsonb,
  'the table''s write rule from the registry can refuse a record, with its reason');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000013",
                       "table": "scratch_push", "op": "upsert",
                       "row": {"id": "f2000000-0000-0000-0000-000000000001",
                               "place_id": "b0000000-0000-0000-0000-000000000001", "note": "good"}}]$$) -> 0 ->> 'status',
  'applied', 'the write rule lets a good record through');
reset role;

-- a chef sees K1's exception but may not edit it
select tests.test_login('10000000-0000-0000-0000-000000000001');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000014",
                       "table": "calendar_exception", "op": "upsert", "base_version": 3,
                       "row": {"id": "f0000000-0000-0000-0000-000000000001", "note": "chef"}}]$$) -> 0 ->> 'reason',
  'not_permitted', 'an edit to a visible row the caller may not write is not_permitted');
reset role;

-- another user resending someone else's mutation id changes nothing
select tests.test_login('10000000-0000-0000-0000-000000000003');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000004",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f0000000-0000-0000-0000-000000000002", "note": "reused"}}]$$) -> 0 ->> 'reason',
  'mutation_id_reused', 'a mutation id another user already sent is rejected');
reset role;
select is((select note from public.calendar_exception where id = 'f0000000-0000-0000-0000-000000000002'), 'k2',
  'the reused mutation id wrote nothing');
select is((select note from public.calendar_exception where id = 'f0000000-0000-0000-0000-000000000001'), 'v3',
  'the chef''s refused edit wrote nothing');

-- a user with no assignment gets a result per record, not an error
select tests.test_login('10000000-0000-0000-0000-000000000004');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000015",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000015"}},
                      {"mutation_id": "20000000-0000-0000-0000-000000000016",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000016"}}]$$),
  '[{"mutation_id": "20000000-0000-0000-0000-000000000015", "status": "rejected", "reason": "not_permitted"},
    {"mutation_id": "20000000-0000-0000-0000-000000000016", "status": "rejected", "reason": "not_permitted"}]'::jsonb,
  'a user with no assignment gets not_permitted for each record, and no error');
reset role;
select is((select count(*)::int from public.sync_mutation where user_id = '10000000-0000-0000-0000-000000000004'), 0,
  'nothing is recorded for a user with no assignment');

-- a refused write tells the device a fixed reason, never the database's message
select tests.test_login('10000000-0000-0000-0000-000000000002');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000017",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000017",
                               "place_id": "b0000000-0000-0000-0000-000000000001", "kind": "closed"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000017", "status": "rejected", "reason": "invalid",
    "detail": "missing_value", "code": "23502"}'::jsonb,
  'a missing value is invalid with a fixed detail and the SQLSTATE, not the message');
select is(
  public.sync_push($$[{"mutation_id": "20000000-0000-0000-0000-000000000018",
                       "table": "calendar_exception", "op": "upsert",
                       "row": {"id": "f1000000-0000-0000-0000-000000000018",
                               "place_id": "b0000000-0000-0000-0000-000000000002",
                               "day": "2027-01-08", "kind": "closed"}}]$$) -> 0,
  '{"mutation_id": "20000000-0000-0000-0000-000000000018", "status": "rejected", "reason": "not_permitted"}'::jsonb,
  'a policy refusal carries no database message');
reset role;
select ok((select bool_and(not (result ? 'detail') or result ->> 'detail' !~ '(violat|constraint|relation|column ")')
             from public.sync_mutation),
  'no stored result carries a database error message');

-- not signed in
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.sync_push('[]')$$, '42501', null, 'sync_push needs a signed-in user');

select * from finish();
rollback;
