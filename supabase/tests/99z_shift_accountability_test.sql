-- Two people on duty split the machines: both get the shift's shared result; each keeps their own entries.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'shareA@test.local'),
  ('00000000-0000-0000-0000-0000000000a8', 'shareB@test.local'),
  ('00000000-0000-0000-0000-0000000000a9', 'offduty@test.local');
update public.profiles set role = 'engineer', active = true where email in ('shareA@test.local', 'shareB@test.local', 'offduty@test.local');
update public.registers set monitor = (key = 'u1-compressor-oilfree');
update public.app_settings set value = 'null'::jsonb where key = 'reading_monitor_from';

create temp table t_slot as
select rs.section_id, rs.slot_key, rs.due_at, d::date as log_date, r.area
  from generate_series(public.log_date_of(now()) - 1, public.log_date_of(now()), interval '1 day') d,
       lateral public.register_slots(d::date) rs
  join public.registers r on r.id = rs.register_id and r.key = 'u1-compressor-oilfree'
  join public.register_sections s on s.id = rs.section_id and s.slot_kind = 'time'
 where rs.due_at between now() - interval '10 hours' and now() - interval '70 minutes'
 order by rs.due_at desc limit 1;
create temp table t_shift as
select u.shift_date, u.shift, count(*) as machines
  from t_slot s, public.shift_reading_units((s.due_at at time zone 'Africa/Lagos')::date - 1, (s.due_at at time zone 'Africa/Lagos')::date) u
 where u.section_id = s.section_id and u.slot_key = s.slot_key and u.log_date = s.log_date
 group by 1, 2;
grant select on t_slot, t_shift to authenticated;

do $$ begin
  assert (select machines from t_shift) >= 2, 'slot expects at least two machines';
end $$;
-- A and B on duty in that shift for the register's area
insert into public.duty_sessions (profile_id, shift_date, shift, areas)
select p, t.shift_date, t.shift, array[(select area from t_slot)] from t_shift t,
       unnest(array['00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000a8']::uuid[]) p;

-- nothing recorded yet: both are accountable for every missing machine
do $$
declare s t_shift; r record;
begin
  select * into s from t_shift;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a9', true);
  select * into r from public.person_reading_accountability(s.shift_date, s.shift_date) where profile_id = '00000000-0000-0000-0000-0000000000a7';
  assert r.missing >= s.machines and r.recorded = 0, 'A accountable for the missing slot';
  assert (select missing from public.person_reading_accountability(s.shift_date, s.shift_date) where profile_id = '00000000-0000-0000-0000-0000000000a8') = r.missing,
         'B shares exactly the same missing count';
  assert not exists (select 1 from public.person_reading_accountability(s.shift_date, s.shift_date) where profile_id = '00000000-0000-0000-0000-0000000000a9'),
         'someone not on duty is not counted';
end $$;

-- A records the first machine, B the rest of that slot
set local role authenticated;
do $$
declare c t_slot; first_asset uuid;
begin
  select * into c from t_slot;
  select ea.asset_id into first_asset from public.slot_expected_assets(c.section_id, c.due_at) ea join public.assets a on a.id = ea.asset_id order by a.code limit 1;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a7', true);
  insert into public.readings (field_id, asset_id, log_date, slot_key, reading_for, value_num, value_text)
  select f.id, first_asset, c.log_date, c.slot_key, now(),
         case when p.data_type = 'number' then coalesce(p.std_min, p.std_max, 1) end,
         case when p.data_type = 'select' then coalesce(p.ok_options[1], p.options[1]) end
    from public.register_fields f join public.parameters p on p.id = f.parameter_id
   where f.section_id = c.section_id and f.active and f.asset_id is null and p.data_type <> 'text';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a8', true);
  insert into public.readings (field_id, asset_id, log_date, slot_key, reading_for, value_num, value_text)
  select f.id, ea.asset_id, c.log_date, c.slot_key, now(),
         case when p.data_type = 'number' then coalesce(p.std_min, p.std_max, 1) end,
         case when p.data_type = 'select' then coalesce(p.ok_options[1], p.options[1]) end
    from public.register_fields f join public.parameters p on p.id = f.parameter_id
    cross join public.slot_expected_assets(c.section_id, c.due_at) ea
   where f.section_id = c.section_id and f.active and f.asset_id is null and p.data_type <> 'text' and ea.asset_id <> first_asset;
end $$;
reset role;

do $$
declare s t_shift; a record; b record; sh record;
begin
  select * into s from t_shift;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a7', true);
  select * into a from public.person_reading_accountability(s.shift_date, s.shift_date) where profile_id = '00000000-0000-0000-0000-0000000000a7';
  select * into b from public.person_reading_accountability(s.shift_date, s.shift_date) where profile_id = '00000000-0000-0000-0000-0000000000a8';
  assert a.due = b.due and a.recorded = b.recorded and a.missing = b.missing, 'A and B share the shift result';
  assert a.recorded >= s.machines, 'slot counts as recorded for both';
  assert a.entered_by_me = 1 and b.entered_by_me = s.machines - 1, format('own entries kept apart: A %s, B %s', a.entered_by_me, b.entered_by_me);
  select * into sh from public.shift_reading_accountability(s.shift_date, s.shift_date) x where x.shift = s.shift;
  assert jsonb_array_length(sh.on_duty) = 2 and jsonb_array_length(sh.recorders) = 2, 'shift lists both on duty and both recorders';
  begin perform public.person_reading_accountability(s.shift_date - 100, s.shift_date); raise exception 'long range refused';
  exception when sqlstate 'P0001' then null; end;
end $$;
rollback;
