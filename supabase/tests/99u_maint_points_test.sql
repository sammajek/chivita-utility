-- Maintenance points, worked example on Trane Chiller 1 (CHT-01) "Cleaning of pump strainers" (quarterly PM):
--  wrong label refused; BEFORE then AFTER photo; same photo as AFTER refused; a reused photo from an earlier check refused
--  and flagged; too quick (< 2 min) refused; PM tick blocked until the check exists, then allowed.
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a7', 'mpmgr@test.local'),
                                          ('00000000-0000-0000-0000-0000000000a8', 'mpop@test.local');
update public.profiles set role = 'section_manager', active = true where email = 'mpmgr@test.local';
update public.profiles set role = 'operator', active = true where email = 'mpop@test.local';
create temp table t_mp (k text primary key, v text);
grant all on t_mp to authenticated;

do $$
begin
  assert (select count(*) from public.maint_points) >= 100, format('seeded points: %s', (select count(*) from public.maint_points));
  assert exists (select 1 from public.maint_points p join public.assets a on a.id = p.asset_id
                  where a.code = 'CHT-01' and p.name = 'Cleaning of pump strainers'), 'CHT-01 pump strainers';
  assert not exists (select 1 from public.maint_points where name ~* 'gasket|leak'), 'no gasket/leak checks';
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a7', true);
insert into t_mp select 'point', p.id from public.maint_points p join public.assets a on a.id = p.asset_id where a.code = 'CHT-01' and p.name = 'Cleaning of pump strainers';
insert into t_mp select 'code', code from public.issue_point_codes(array[(select v::uuid from t_mp where k = 'point')]);
do $$ begin
  perform code_hash from public.maint_points limit 1;
  raise exception 'code_hash must not be readable';
exception when insufficient_privilege then null;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a8', true);
do $$
declare pt uuid := (select v::uuid from t_mp where k = 'point'); code text := (select v from t_mp where k = 'code');
        s uuid; r jsonb; t uuid;
begin
  begin perform public.open_point_session(pt, 'wrong'); raise exception 'wrong label must fail';
  exception when sqlstate 'P0001' then null; end;
  select session_id into s from public.open_point_session(pt, code);
  -- PM tick blocked before the check
  select mt.pm_task_id into t from public.maint_point_tasks mt where mt.point_id = pt limit 1;
  begin
    insert into public.pm_completions (task_id, period_start, result) values (t, public.log_date_of(now()), 'done_ok');
    raise exception 'PM tick must be blocked';
  exception when sqlstate 'P0001' then null; end;
  r := public.add_point_photo(s, 'after', auth.uid() || '/points/' || s || '/after.jpg', 'sha-a', '00000000000000ff', 800, 600, now());
  assert not (r->>'ok')::boolean and r->>'reason' like '%BEFORE photo first%', format('after before before: %s', r);
  r := public.add_point_photo(s, 'before', auth.uid() || '/points/' || s || '/before.jpg', 'sha-b', 'ffffffff00000000', 800, 600, now());
  assert (r->>'ok')::boolean, format('before ok: %s', r);
  r := public.add_point_photo(s, 'after', auth.uid() || '/points/' || s || '/after.jpg', 'sha-a2', 'ffffffff00000001', 800, 600, now());
  assert not (r->>'ok')::boolean and r->>'reason' like '%looks the same%', format('after = before refused: %s', r);
  r := public.add_point_photo(s, 'after', auth.uid() || '/points/' || s || '/after.jpg', 'sha-a', '0f0f0f0f0f0f0f0f', 800, 600, now());
  assert (r->>'ok')::boolean, format('after ok: %s', r);
  begin perform public.complete_point_check(s, 'done_ok', null); raise exception 'too quick must fail';
  exception when sqlstate 'P0001' then null; end;
  insert into t_mp values ('s1', s), ('task', t);
end $$;

reset role;
update public.maint_point_photos set recorded_at = recorded_at + interval '5 minutes' where stage = 'after';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a8', true);
do $$
declare pt uuid := (select v::uuid from t_mp where k = 'point'); code text := (select v from t_mp where k = 'code');
        s1 uuid := (select v::uuid from t_mp where k = 's1'); t uuid := (select v::uuid from t_mp where k = 'task'); s2 uuid; r jsonb;
begin
  perform public.complete_point_check(s1, 'done_ok', null);
  assert (select minutes_taken >= 2 from public.maint_point_checks where session_id = s1), 'check recorded with minutes';
  -- PM tick now allowed
  insert into public.pm_completions (task_id, period_start, result) values (t, public.log_date_of(now()), 'done_ok');
  -- a new check reusing the earlier BEFORE photo (near-copy fingerprint, 1 bit different) is refused and flagged
  select session_id into s2 from public.open_point_session(pt, code);
  r := public.add_point_photo(s2, 'before', auth.uid() || '/points/' || s2 || '/before.jpg', 'sha-new', 'ffffffff00000002', 800, 600, now());
  assert not (r->>'ok')::boolean and r->>'reason' like '%matches an earlier photo%', format('reuse refused: %s', r);
end $$;

reset role;
do $$ begin
  assert exists (select 1 from public.flags where kind = 'photo_reuse'), 'reuse flagged';
end $$;
rollback;
