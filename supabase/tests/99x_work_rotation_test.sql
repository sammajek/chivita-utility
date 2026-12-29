-- Work rotation: a usual pattern plus scheduled rotations decide the pattern that applies today.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'rotmgr@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'rotop@test.local');
update public.profiles set role = 'section_manager', active = true where email = 'rotmgr@test.local';
update public.profiles set role = 'operator', active = true, work_pattern = 'shift' where email = 'rotop@test.local';

set local role authenticated;
do $$
declare p uuid := '00000000-0000-0000-0000-0000000000d2'; today date := (public.lagos_now())::date; r uuid;
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  begin perform public.add_work_rotation(p, 'office', today, today + 13, null); raise exception 'operator must be refused';
  exception when sqlstate 'P0001' then null; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
  r := public.add_work_rotation(p, 'office', today, today + 13, 'Two weeks on maintenance');
  assert (select work_pattern from public.profiles where id = p) = 'office', 'rotation applies today';
  assert (select base_work_pattern from public.profiles where id = p) = 'shift', 'usual pattern kept';
  assert public.work_pattern_on(p, today + 14) = 'shift', 'back to usual after the rotation';
  begin perform public.add_work_rotation(p, 'shift', today + 5, today + 20, null); raise exception 'overlap must be refused';
  exception when sqlstate 'P0001' then null; end;
  begin perform public.void_work_rotation(r, ''); raise exception 'reason required';
  exception when sqlstate 'P0001' then null; end;
  perform public.void_work_rotation(r, 'Plans changed');
  assert (select work_pattern from public.profiles where id = p) = 'shift', 'cancelled rotation reverts today';
  perform public.add_work_rotation(p, 'office', today - 1, today + 1, null);
end $$;
-- an edit on the Users tab sets the usual pattern; the rotation in force still decides today
reset role;
update public.profiles set work_pattern = 'shift' where id = '00000000-0000-0000-0000-0000000000d2';
do $$
begin
  assert (select work_pattern from public.profiles where id = '00000000-0000-0000-0000-0000000000d2') = 'office', 'rotation still in force';
  assert (select base_work_pattern from public.profiles where id = '00000000-0000-0000-0000-0000000000d2') = 'shift', 'usual pattern from the edit';
end $$;
rollback;
