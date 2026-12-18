begin;
select plan(15);

insert into public.place_type (key, label, parent_type_key, sort) values
  ('country', 'Country', null, 1),
  ('region',  'Region',  'country', 2),
  ('kitchen', 'Kitchen', 'region', 3),
  ('school',  'School',  'kitchen', 4);

-- 4-level tree: C > R1 > K1 > S1, plus R2 and K2 under C/R2
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000001', 'country', null, 'C', 'Africa/Nairobi');
insert into public.place (id, type_key, parent_id, name) values
  ('a0000000-0000-0000-0000-000000000001', 'region',  'c0000000-0000-0000-0000-000000000001', 'R1'),
  ('a0000000-0000-0000-0000-000000000002', 'region',  'c0000000-0000-0000-0000-000000000001', 'R2'),
  ('b0000000-0000-0000-0000-000000000001', 'kitchen', 'a0000000-0000-0000-0000-000000000001', 'K1'),
  ('b0000000-0000-0000-0000-000000000002', 'kitchen', 'a0000000-0000-0000-0000-000000000002', 'K2'),
  ('d0000000-0000-0000-0000-000000000001', 'school',  'b0000000-0000-0000-0000-000000000001', 'S1');

select is((select count(*)::int from public.place_closure), 15,
  'closure: 6 places give 15 rows');
select is((select depth from public.place_closure
            where ancestor_id = 'c0000000-0000-0000-0000-000000000001'
              and descendant_id = 'd0000000-0000-0000-0000-000000000001'), 3,
  'closure: country to school is depth 3');
select is((select depth from public.place_closure
            where ancestor_id = 'd0000000-0000-0000-0000-000000000001'
              and descendant_id = 'd0000000-0000-0000-0000-000000000001'), 0,
  'closure: self row has depth 0');

-- move kitchen K1 (with S1) from R1 to R2
update public.place set parent_id = 'a0000000-0000-0000-0000-000000000002'
 where id = 'b0000000-0000-0000-0000-000000000001';

select is((select count(*)::int from public.place_closure
            where descendant_id = 'd0000000-0000-0000-0000-000000000001'), 4,
  'move: S1 still has 4 closure rows');
select ok(exists (select 1 from public.place_closure
                   where ancestor_id = 'a0000000-0000-0000-0000-000000000002'
                     and descendant_id = 'd0000000-0000-0000-0000-000000000001' and depth = 2),
  'move: S1 now under R2 at depth 2');
select ok(not exists (select 1 from public.place_closure
                       where ancestor_id = 'a0000000-0000-0000-0000-000000000001'
                         and descendant_id in ('b0000000-0000-0000-0000-000000000001',
                                               'd0000000-0000-0000-0000-000000000001')),
  'move: R1 no longer reaches K1 or S1');
select ok(exists (select 1 from public.place_closure
                   where ancestor_id = 'b0000000-0000-0000-0000-000000000001'
                     and descendant_id = 'd0000000-0000-0000-0000-000000000001' and depth = 1),
  'move: K1 to S1 inside the subtree is kept');

-- move a whole region (R2 with K1, K2, S1) to a second country
insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000003', 'country', null, 'C3', 'Asia/Tokyo');
update public.place set parent_id = 'c0000000-0000-0000-0000-000000000003'
 where id = 'a0000000-0000-0000-0000-000000000002';
select ok(exists (select 1 from public.place_closure
                   where ancestor_id = 'c0000000-0000-0000-0000-000000000003'
                     and descendant_id = 'd0000000-0000-0000-0000-000000000001' and depth = 3)
      and not exists (select 1 from public.place_closure
                   where ancestor_id = 'c0000000-0000-0000-0000-000000000001'
                     and descendant_id in ('a0000000-0000-0000-0000-000000000002',
                                           'b0000000-0000-0000-0000-000000000002',
                                           'd0000000-0000-0000-0000-000000000001')),
  'moving a region moves its descendants in closure');

-- cycles (type rules make a self-parent the only loop that reaches the cycle check)
select throws_ok($$ update public.place set parent_id = 'a0000000-0000-0000-0000-000000000002'
                    where id = 'a0000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a place cannot be its own parent');

-- wrong parent type
select throws_ok($$ insert into public.place (type_key, parent_id, name)
                    values ('school', 'a0000000-0000-0000-0000-000000000001', 'bad') $$,
  '23514', null, 'school directly under a region refused');
select throws_ok($$ insert into public.place (type_key, parent_id, name)
                    values ('kitchen', null, 'orphan') $$,
  '23514', null, 'kitchen without parent refused');

-- enrolment overlap
insert into public.place_link (from_place_id, to_place_id, valid_from, valid_to)
values ('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
        '2026-01-01', '2026-06-30');
select throws_ok($$ insert into public.place_link (from_place_id, to_place_id, valid_from)
                    values ('b0000000-0000-0000-0000-000000000002',
                            'd0000000-0000-0000-0000-000000000001', '2026-06-30') $$,
  '23P01', null, 'overlapping supply link for one school refused');
select lives_ok($$ insert into public.place_link (from_place_id, to_place_id, valid_from)
                   values ('b0000000-0000-0000-0000-000000000002',
                           'd0000000-0000-0000-0000-000000000001', '2026-07-01') $$,
  'adjacent supply link accepted');

-- place_setting inheritance and place_today across zones
select is(public.place_setting('d0000000-0000-0000-0000-000000000001', 'timezone'),
  'Asia/Tokyo', 'timezone inherited from the country above');

insert into public.place (id, type_key, parent_id, name, timezone) values
  ('c0000000-0000-0000-0000-000000000002', 'country', null, 'Far', 'Pacific/Kiritimati');
update public.place set timezone = 'Pacific/Pago_Pago'
 where id = 'c0000000-0000-0000-0000-000000000001';
select ok(public.place_today('c0000000-0000-0000-0000-000000000002')
        > public.place_today('c0000000-0000-0000-0000-000000000001'),
  'place_today: UTC+14 is a day ahead of UTC-11');

select * from finish();
rollback;
