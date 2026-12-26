-- Meetings, PM assignment, ad-hoc tasks and on-duty location scans.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'mtgmgr@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'mtgop@test.local'),
  ('00000000-0000-0000-0000-0000000000b3', 'mtgop2@test.local');
update public.profiles set role = 'section_manager', active = true where email = 'mtgmgr@test.local';
update public.profiles set role = 'operator', active = true, work_pattern = 'shift' where email in ('mtgop@test.local', 'mtgop2@test.local');
create temp table t_x (k text primary key, v text);
grant all on t_x to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
do $$
declare tpl uuid; m uuid; m2 uuid; a uuid;
begin
  -- template with two members → a meeting with both listed for attendance
  insert into public.meeting_templates (title, frequency, agenda, chair_id) values ('Utility morning meeting', 'daily', '1. Safety\n2. Plant status', auth.uid()) returning id into tpl;
  insert into public.meeting_template_members values (tpl, '00000000-0000-0000-0000-0000000000b2'), (tpl, '00000000-0000-0000-0000-0000000000b3');
  m := public.start_meeting(tpl, current_date);
  m2 := public.start_meeting(tpl, current_date);
  assert m = m2, 'starting the same meeting twice opens it';
  assert (select count(*) from public.meeting_attendance where meeting_id = m) = 2, 'members copied for attendance';
  update public.meeting_attendance set status = 'present', marked_at = now() where meeting_id = m and profile_id = '00000000-0000-0000-0000-0000000000b2';
  insert into public.meeting_actions (meeting_id, description, owner_id, due_date) values (m, 'Clean CW strainer on Trane 2', '00000000-0000-0000-0000-0000000000b2', current_date - 1) returning id into a;
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2' and subject like 'Action from%'), 'owner notified';
  update public.meetings set minutes = 'Discussed', status = 'final' where id = m;
  begin
    update public.meetings set minutes = 'changed' where id = m;
    raise exception 'finalised minutes must be locked';
  exception when sqlstate 'P0001' then null; end;
  insert into t_x values ('action', a), ('meeting', m);
end $$;

reset role;
do $$ begin
  perform public.run_team_flags();
  assert exists (select 1 from public.flags where kind = 'meeting_action_overdue' and resolved_at is null), 'overdue action flagged';
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
do $$
declare a uuid := (select v::uuid from t_x where k = 'action');
begin
  perform public.close_meeting_action(a, 'done', 'Cleaned and refitted');
  assert (select status = 'done' from public.meeting_actions where id = a), 'action closed by owner';
  assert not exists (select 1 from public.flags where meeting_action_id = a and resolved_at is null), 'flag resolved';
end $$;

-- PM assignment: only the assignee can record
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
do $$
declare t uuid;
begin
  select id into t from public.pm_tasks where active and frequency = 'weekly'
     and not exists (select 1 from public.maint_point_tasks mt where mt.pm_task_id = pm_tasks.id) limit 1;
  assert public.assign_pm_tasks(array[t], '00000000-0000-0000-0000-0000000000b2') = 1, 'assigned';
  insert into t_x values ('task', t);
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', true);
do $$
begin
  insert into public.pm_completions (task_id, period_start, result) values ((select v::uuid from t_x where k = 'task'), public.log_date_of(now()), 'done_ok');
  raise exception 'non-assignee must be refused';
exception when sqlstate 'P0001' then null;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
insert into public.pm_completions (task_id, period_start, result) values ((select v::uuid from t_x where k = 'task'), public.log_date_of(now()), 'done_ok');

-- ad-hoc task: manager creates, only assignee completes
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
do $$ declare v uuid; begin
  insert into public.adhoc_tasks (asset_id, title, assigned_to, due_date)
  values ((select id from public.assets where code = 'CHT-02'), 'Replace CW strainer gasket', '00000000-0000-0000-0000-0000000000b2', current_date + 2) returning id into v;
  insert into t_x values ('adhoc', v);
end $$;
do $$ begin
  assert (select task_no like 'AH-%' and area = 'U1' from public.adhoc_tasks where id = (select v::uuid from t_x where k = 'adhoc')), 'numbered, area from asset';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', true);
do $$ begin
  perform public.complete_adhoc_task((select v::uuid from t_x where k = 'adhoc'), 'done_ok', null);
  raise exception 'non-assignee must be refused';
exception when sqlstate 'P0001' then null;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select public.complete_adhoc_task((select v::uuid from t_x where k = 'adhoc'), 'done_ok', null);

-- duty location scans, worked example: location at Utility 1 (6.5000, 3.3500), radius 100 m
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
do $$ declare v uuid; begin
  insert into public.duty_locations (name, area, lat, lng, radius_m) values ('Utility 1 control room', 'U1', 6.5000, 3.3500, 100) returning id into v;
  insert into t_x values ('loc', v);
end $$;
insert into t_x select 'code', public.issue_duty_location_code((select v::uuid from t_x where k = 'loc'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
do $$
declare loc uuid := (select v::uuid from t_x where k = 'loc'); code text := (select v from t_x where k = 'code'); r jsonb;
begin
  begin perform public.scan_duty_location(loc, 'wrong', 6.5, 3.35, 10, now()); raise exception 'wrong code must fail';
  exception when sqlstate 'P0001' then null; end;
  -- 30 m away, accuracy 15 m → inside; checks the operator in
  r := public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now());
  assert r->>'status' = 'inside' and (r->>'checked_in')::boolean, format('inside + checked in: %s', r);
  assert exists (select 1 from public.duty_sessions where profile_id = auth.uid() and checked_out_at is null and presence_verified_at is not null), 'presence verified';
  -- about 2.2 km away → outside, flagged
  r := public.scan_duty_location(loc, code, 6.5200, 3.3500, 15, now());
  assert r->>'status' = 'outside', format('outside: %s', r);
  r := public.scan_duty_location(loc, code, null, null, null, now());
  assert r->>'status' = 'no_gps', 'no gps';
end $$;

-- QR-only check-in: the on-screen button is refused unless the admin fallback is on
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', true);
do $$ begin
  begin perform public.check_in('{U1}'); raise exception 'manual check-in must be refused';
  exception when sqlstate 'P0001' then null; end;
  -- an area with no labels issued yet still allows the plain check-in (rolled back here)
  begin
    perform public.check_in('{U2}');
    raise exception using errcode = 'XX901', message = 'allowed';
  exception when sqlstate 'XX901' then null; end;
end $$;

-- office-hours staff (8am–5pm): first scan = arrival, "check_out" = leaving; no shift session is opened.
-- The test pins Lagos time to 08:10 today (runs on weekdays only).
reset role;
create or replace function public.lagos_now() returns timestamp language sql stable
  as $f$ select (now() at time zone 'Africa/Lagos')::date + time '08:10' $f$;
update public.profiles set work_pattern = 'office' where email = 'mtgop2@test.local';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', true);
do $$
declare loc uuid := (select v::uuid from t_x where k = 'loc'); code text := (select v from t_x where k = 'code'); r jsonb;
begin
  if extract(isodow from now() at time zone 'Africa/Lagos') > 5 then return; end if;
  begin perform public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now(), 'check_out'); raise exception 'check-out before arrival must fail';
  exception when sqlstate 'P0001' then null; end;
  r := public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now());
  assert r->>'purpose' = 'check_in' and r->>'status' = 'inside', format('arrival: %s', r);
  r := public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now());
  assert r->>'purpose' = 'presence', format('second scan is presence: %s', r);
  r := public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now(), 'check_out');
  assert r->>'purpose' = 'check_out', format('leaving: %s', r);
  assert not exists (select 1 from public.duty_sessions where profile_id = auth.uid()), 'office staff are not put on a shift';
  r := public.scan_duty_location(loc, code, 6.50027, 3.3500, 15, now(), 'shift');
  assert r->>'purpose' = 'shift_check_in' and exists (select 1 from public.duty_sessions where profile_id = auth.uid()), 'covering a shift';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.flags where kind = 'duty_scan_suspect') = 2, 'two doubtful scans flagged';
  assert (select count(*) from public.duty_scans where profile_id = '00000000-0000-0000-0000-0000000000b2') = 3, 'all scans recorded with server time';
end $$;
rollback;
