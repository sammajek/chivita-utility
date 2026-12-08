-- Maintenance points with QR labels and live before/after photos (owner, 2026-12-08).
-- Problem: strainers and filters are ticked as cleaned on the PM log without being cleaned.
--  * A maintenance point = a component of a machine that is cleaned/replaced on PM (e.g. "CHT-01 · Cleaning of pump
--    strainers"). Each point has its own secret QR label (only a hash is stored) and is linked to the PM tasks that
--    include the job.
--  * Scanning the label opens a one-person, time-limited check session (default 60 min). The app then only offers the
--    live camera (no gallery): a BEFORE photo (dirty / opened) and an AFTER photo (cleaned / refitted), each stamped
--    with machine, component, person and server time. Photos are fingerprinted: an exact copy, or a near-copy of any
--    earlier photo of the same machine, is refused and flagged ("photo_reuse"); the after photo must differ from the
--    before photo; at least point_min_minutes (default 2) must pass between them.
--  * A PM task linked to maintenance points cannot be marked Completed (√ or X) until each point has a check in that
--    PM period. This applies to a point once its QR label has been issued (so PMs are not blocked before labels are up).
--  * Points are seeded from the PM library: cleaning/replacement jobs on strainers, filters, traps, screens, elements.

insert into public.app_settings (key, value, description) values
  ('point_session_minutes', '60', 'Maintenance points: minutes a check stays open after scanning the QR label'),
  ('point_min_minutes', '2', 'Maintenance points: minimum minutes between the before and after photos'),
  ('point_photo_match_bits', '6', 'Maintenance points: photos whose fingerprints differ by this many bits or fewer (of 64) count as the same picture')
on conflict (key) do nothing;

create table public.maint_points (
  id              uuid primary key default gen_random_uuid(),
  asset_id        uuid not null references public.assets (id),
  name            text not null check (length(trim(name)) >= 3),
  photo_mode      text not null default 'before_after' check (photo_mode in ('before_after', 'after_only')),
  active          boolean not null default true,
  code_hash       text,
  code_issued_at  timestamptz,
  code_issued_by  uuid references auth.users (id),
  note            text,
  created_at      timestamptz not null default now(),
  unique (asset_id, name)
);
select public.enable_audit('public.maint_points', false);

create table public.maint_point_tasks (
  point_id   uuid not null references public.maint_points (id),
  pm_task_id uuid not null references public.pm_tasks (id),
  primary key (point_id, pm_task_id)
);
create index maint_point_tasks_task_idx on public.maint_point_tasks (pm_task_id);

create table public.maint_point_sessions (
  id           uuid primary key default gen_random_uuid(),
  point_id     uuid not null references public.maint_points (id),
  opened_by    uuid not null references auth.users (id),
  opened_at    timestamptz not null default now(),
  expires_at   timestamptz not null,
  completed_at timestamptz
);

create table public.maint_point_photos (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.maint_point_sessions (id),
  point_id         uuid not null references public.maint_points (id),
  asset_id         uuid not null references public.assets (id),
  stage            text not null check (stage in ('before', 'after')),
  path             text not null unique,
  sha256           text not null,
  dhash            bit(64) not null,
  width            int,
  height           int,
  device_time      timestamptz,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid,
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  is_demo          boolean not null default false,
  unique (session_id, stage)
);
create index maint_point_photos_asset_idx on public.maint_point_photos (asset_id);
create index maint_point_photos_sha_idx on public.maint_point_photos (sha256);
create trigger maint_point_photos_stamp before insert on public.maint_point_photos for each row execute function public.stamp_recorded();

create table public.maint_point_checks (
  id               uuid primary key default gen_random_uuid(),
  point_id         uuid not null references public.maint_points (id),
  session_id       uuid not null unique references public.maint_point_sessions (id),
  result           text not null check (result in ('done_ok', 'done_not_ok')),
  note             text,
  before_photo_id  uuid references public.maint_point_photos (id),
  after_photo_id   uuid not null references public.maint_point_photos (id),
  minutes_taken    numeric,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid,
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  voided_at        timestamptz,
  voided_by        uuid references auth.users (id),
  void_reason      text,
  is_demo          boolean not null default false,
  check (result = 'done_ok' or coalesce(length(trim(note)), 0) >= 3)
);
create index maint_point_checks_idx on public.maint_point_checks (point_id, recorded_at desc);
create trigger maint_point_checks_stamp before insert on public.maint_point_checks for each row execute function public.stamp_recorded();
select public.enable_audit('public.maint_point_checks', true);

alter table public.flags add column if not exists maint_point_id uuid references public.maint_points (id);
alter table public.flags drop constraint flags_kind_check;
alter table public.flags add constraint flags_kind_check check (kind in (
  'reading_missing', 'reading_early', 'out_of_spec', 'critical', 'no_checkin', 'downtime_open', 'rca_overdue',
  'pm_overdue', 'pm_followup', 'amc_past_due', 'water_alert', 'water_action', 'calibration_due',
  'followup_overdue', 'hours_service_due', 'training_unconfirmed', 'patrol_missed', 'patrol_issue',
  'handover_missing', 'handover_unack', 'pm_photo_missing', 'pm_spot_check', 'pm_early_failure', 'hours_check',
  'photo_reuse'));

-- Seed points from the PM library: one per machine and job (strainers, filters, traps, screens, elements, filter bags).
create or replace function public.seed_maint_points()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  with frag as (
    select t.id as task_id, t.asset_id, trim(f) as f
      from pm_tasks t
      cross join lateral unnest(t.tasks) line
      cross join lateral regexp_split_to_table(line, '\s+-\s+') f
     where t.active and t.asset_id is not null
  ),
  jobs as (
    select task_id, asset_id,
           upper(left(x, 1)) || substr(x, 2) as name
      from (select task_id, asset_id, regexp_replace(regexp_replace(f, 'seperator', 'separator', 'gi'), 'ultracoolant', 'Ultra Coolant', 'gi') as x
              from frag
             where f ~* '(strainer|filter|trap|screen|element|separator|seperator)'
               and f ~* '^(clean|blow|replace|inspect|check for blockage|air filter)'
               and f !~* 'gasket') j
  ),
  ins as (
    insert into maint_points (asset_id, name)
    select distinct asset_id, name from jobs
    on conflict (asset_id, name) do nothing
    returning id
  )
  select count(*) into n from ins;
  insert into maint_point_tasks (point_id, pm_task_id)
  select distinct p.id, j.task_id
    from (select task_id, asset_id, upper(left(x, 1)) || substr(x, 2) as name
            from (select task_id, asset_id, regexp_replace(regexp_replace(f, 'seperator', 'separator', 'gi'), 'ultracoolant', 'Ultra Coolant', 'gi') as x
                    from (select t.id as task_id, t.asset_id, trim(f) as f
                            from pm_tasks t cross join lateral unnest(t.tasks) line cross join lateral regexp_split_to_table(line, '\s+-\s+') f
                           where t.active and t.asset_id is not null) fr
                   where f ~* '(strainer|filter|trap|screen|element|separator|seperator)'
                     and f ~* '^(clean|blow|replace|inspect|check for blockage|air filter)' and f !~* 'gasket') y) j
    join maint_points p on p.asset_id = j.asset_id and p.name = j.name
  on conflict do nothing;
  return n;
end;
$$;
revoke execute on function public.seed_maint_points() from public, anon, authenticated;
select public.seed_maint_points();

-- New QR codes for the given points (old labels stop working). Returns each code once, for printing.
create or replace function public.issue_point_codes(p_points uuid[])
returns table (point_id uuid, code text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.has_role('admin', 'section_manager', 'shift_manager') then
    raise exception 'Only managers can issue maintenance-point labels.' using errcode = 'P0001';
  end if;
  perform public.set_change_reason('Maintenance-point QR labels issued');
  return query
  with k as (select p.id, replace(gen_random_uuid()::text, '-', '') as c from maint_points p where p.id = any (p_points) and p.active),
  up as (
    update maint_points m set code_hash = encode(sha256(convert_to(k.c, 'UTF8')), 'hex'), code_issued_at = now(), code_issued_by = auth.uid()
      from k where m.id = k.id
    returning m.id
  )
  select k.id, k.c from k join up on up.id = k.id;
end;
$$;
revoke execute on function public.issue_point_codes(uuid[]) from public, anon;

-- Scanning a label opens a check session for the person scanning.
create or replace function public.open_point_session(p_point uuid, p_secret text)
returns table (session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare p public.maint_points; sid uuid; exp timestamptz;
begin
  if not public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin') then
    raise exception 'Your role cannot record maintenance checks.' using errcode = 'P0001';
  end if;
  select * into p from maint_points where id = p_point;
  if p.id is null or not p.active then raise exception 'This maintenance point is not in use.' using errcode = 'P0001'; end if;
  if p.code_hash is null or p.code_hash <> encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex') then
    raise exception 'This label is not valid any more. Ask a manager for a new label.' using errcode = 'P0001';
  end if;
  exp := now() + make_interval(mins => public.setting_num('point_session_minutes', 60)::int);
  insert into maint_point_sessions (point_id, opened_by, expires_at) values (p.id, auth.uid(), exp) returning id into sid;
  return query select sid, exp;
end;
$$;
revoke execute on function public.open_point_session(uuid, text) from public, anon;

-- A photo taken in a session. Called by the app's upload route after it has stored the picture and fingerprinted it.
-- Returns {ok: true, id} or {ok: false, reason}; a reused photo is refused and flagged.
create or replace function public.add_point_photo(p_session uuid, p_stage text, p_path text, p_sha256 text, p_dhash text,
                                                  p_width int, p_height int, p_device_time timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare s public.maint_point_sessions; p public.maint_points; a public.assets; h bit(64); lim int := public.setting_num('point_photo_match_bits', 6)::int;
        dup record; v uuid; who text;
begin
  select * into s from maint_point_sessions where id = p_session;
  if s.id is null or s.opened_by <> auth.uid() then return jsonb_build_object('ok', false, 'reason', 'Scan the label again to start a check.'); end if;
  if s.completed_at is not null then return jsonb_build_object('ok', false, 'reason', 'This check is already finished.'); end if;
  if now() > s.expires_at then return jsonb_build_object('ok', false, 'reason', 'This check has expired. Scan the label again.'); end if;
  select * into p from maint_points where id = s.point_id;
  select * into a from assets where id = p.asset_id;
  if p_stage not in ('before', 'after') or (p.photo_mode = 'after_only' and p_stage = 'before') then
    return jsonb_build_object('ok', false, 'reason', 'Unknown photo step.');
  end if;
  if p_stage = 'after' and p.photo_mode = 'before_after'
     and not exists (select 1 from maint_point_photos where session_id = s.id and stage = 'before') then
    return jsonb_build_object('ok', false, 'reason', 'Take the BEFORE photo first.');
  end if;
  if exists (select 1 from maint_point_photos where session_id = s.id and stage = p_stage) then
    return jsonb_build_object('ok', false, 'reason', format('The %s photo is already taken for this check.', upper(p_stage)));
  end if;
  if p_path not like auth.uid()::text || '/points/' || s.id::text || '/%' then
    return jsonb_build_object('ok', false, 'reason', 'Photo not stored correctly. Try again.');
  end if;
  if p_dhash !~ '^[0-9a-f]{16}$' then return jsonb_build_object('ok', false, 'reason', 'Photo could not be checked. Try again.'); end if;
  h := ('x' || p_dhash)::bit(64);

  -- the after photo must not be the before photo again
  if p_stage = 'after' and exists (select 1 from maint_point_photos b where b.session_id = s.id and b.stage = 'before'
                                      and (b.sha256 = p_sha256 or bit_count(b.dhash # h) <= least(lim, 3))) then
    return jsonb_build_object('ok', false, 'reason', 'The AFTER photo looks the same as the BEFORE photo. Photograph the cleaned or refitted part.');
  end if;
  -- an earlier photo of this machine used again (exact copy anywhere, or a near-copy of this machine)
  select x.recorded_at, x.recorded_by_id, x.stage into dup
    from maint_point_photos x
   where x.session_id <> s.id and (x.sha256 = p_sha256 or (x.asset_id = a.id and bit_count(x.dhash # h) <= lim))
   order by x.recorded_at desc limit 1;
  if found then
    select full_name into who from profiles where id = auth.uid();
    insert into flags (ref_key, kind, severity, area, asset_id, maint_point_id, title, detail, due_at)
    values ('photoreuse:' || s.id || ':' || p_stage, 'photo_reuse', 'warning', a.area, a.id, p.id,
            format('%s · %s: photo matches an earlier one', a.code, p.name),
            format('%s tried to use a %s photo that matches a photo from %s. It was refused.', coalesce(who, 'Someone'), upper(p_stage),
                   to_char(dup.recorded_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI')),
            now())
    on conflict (ref_key) do nothing;
    return jsonb_build_object('ok', false, 'reason', 'This photo matches an earlier photo and was refused. Take a new live photo of the part.');
  end if;

  insert into maint_point_photos (session_id, point_id, asset_id, stage, path, sha256, dhash, width, height, device_time, recorded_by_type, reading_for)
  values (s.id, p.id, a.id, p_stage, p_path, p_sha256, h, p_width, p_height, p_device_time, 'person', now())
  returning id into v;
  return jsonb_build_object('ok', true, 'id', v);
end;
$$;
revoke execute on function public.add_point_photo(uuid, text, text, text, text, int, int, timestamptz) from public, anon;

-- Finish the check: photos present, enough time between them.
create or replace function public.complete_point_check(p_session uuid, p_result text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare s public.maint_point_sessions; p public.maint_points; b public.maint_point_photos; af public.maint_point_photos;
        mins numeric; need numeric := public.setting_num('point_min_minutes', 2); v uuid;
begin
  select * into s from maint_point_sessions where id = p_session;
  if s.id is null or s.opened_by <> auth.uid() then raise exception 'Scan the label again to start a check.' using errcode = 'P0001'; end if;
  if s.completed_at is not null then raise exception 'This check is already finished.' using errcode = 'P0001'; end if;
  if now() > s.expires_at + interval '10 minutes' then raise exception 'This check has expired. Scan the label again.' using errcode = 'P0001'; end if;
  select * into p from maint_points where id = s.point_id;
  select * into b from maint_point_photos where session_id = s.id and stage = 'before';
  select * into af from maint_point_photos where session_id = s.id and stage = 'after';
  if p.photo_mode = 'before_after' and b.id is null then raise exception 'Take the BEFORE photo first.' using errcode = 'P0001'; end if;
  if af.id is null then raise exception 'Take the AFTER photo first.' using errcode = 'P0001'; end if;
  if b.id is not null then
    mins := extract(epoch from (af.recorded_at - b.recorded_at)) / 60.0;
    if mins < need then
      raise exception 'Only % min between the BEFORE and AFTER photos. The job takes at least % min: take the AFTER photo when the part is cleaned or refitted.',
        round(mins, 1), need using errcode = 'P0001';
    end if;
  end if;
  if p_result not in ('done_ok', 'done_not_ok') then raise exception 'Choose the result.' using errcode = 'P0001'; end if;
  if p_result = 'done_not_ok' and coalesce(length(trim(p_note)), 0) < 3 then
    raise exception 'Describe the issue found.' using errcode = 'P0001';
  end if;
  insert into maint_point_checks (point_id, session_id, result, note, before_photo_id, after_photo_id, minutes_taken, recorded_by_type, reading_for)
  values (p.id, s.id, p_result, nullif(trim(p_note), ''), b.id, af.id, round(mins, 1), 'person', now())
  returning id into v;
  update maint_point_sessions set completed_at = now() where id = s.id;
  return v;
end;
$$;
revoke execute on function public.complete_point_check(uuid, text, text) from public, anon;

create or replace function public.void_point_check(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_engineer_or_above() then raise exception 'Only engineers and managers can void a maintenance check.' using errcode = 'P0001'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Give a reason (5+ characters).' using errcode = 'P0001'; end if;
  perform public.set_change_reason(p_reason);
  update maint_point_checks set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_id and voided_at is null;
end;
$$;
revoke execute on function public.void_point_check(uuid, text) from public, anon;

-- PM tick blocked until each linked maintenance point has a check in the PM period.
create or replace function public.pm_completions_point_checks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare t public.pm_tasks; missing text;
begin
  if new.is_demo or new.result not in ('done_ok', 'done_not_ok') then return new; end if;
  if tg_op = 'UPDATE' and old.result in ('done_ok', 'done_not_ok') then return new; end if;
  select * into t from pm_tasks where id = new.task_id;
  select string_agg(p.name, '; ' order by p.name) into missing
    from maint_point_tasks mt join maint_points p on p.id = mt.point_id and p.active and p.code_hash is not null   -- label issued
   where mt.pm_task_id = new.task_id
     and not exists (select 1 from maint_point_checks c
                      where c.point_id = p.id and c.voided_at is null and not c.is_demo
                        and c.recorded_at >= public.lagos_ts(public.pm_period_start(t.frequency, coalesce(new.period_start, public.log_date_of(now()))), time '00:00'));
  if missing is not null then
    raise exception 'Do the QR photo check (scan the component label, BEFORE and AFTER photos) first for: %', missing using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.pm_completions_point_checks() from public, anon, authenticated;
drop trigger if exists pm_completions_point_checks on public.pm_completions;
create trigger pm_completions_point_checks before insert or update of result on public.pm_completions
  for each row execute function public.pm_completions_point_checks();

-- Points with their status for a PM period (PM page, equipment page, labels).
create or replace function public.maint_point_status(p_task_ids uuid[] default null)
returns table (point_id uuid, asset_id uuid, code text, asset_name text, area public.area_code, name text, photo_mode text, active boolean,
               has_code boolean, pm_task_id uuid, frequency text, period_start date, checked_at timestamptz, checked_by text, result text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, a.id, a.code, a.name, a.area, p.name, p.photo_mode, p.active, p.code_hash is not null, t.id, t.frequency,
         public.pm_period_start(t.frequency, public.log_date_of(now())),
         c.recorded_at, pr.full_name, c.result
    from maint_points p
    join assets a on a.id = p.asset_id
    left join maint_point_tasks mt on mt.point_id = p.id
    left join pm_tasks t on t.id = mt.pm_task_id and t.active
    left join lateral (select x.* from maint_point_checks x
                        where x.point_id = p.id and x.voided_at is null and not x.is_demo
                          and (t.id is null or x.recorded_at >= public.lagos_ts(public.pm_period_start(t.frequency, public.log_date_of(now())), time '00:00'))
                        order by x.recorded_at desc limit 1) c on true
    left join profiles pr on pr.id = c.recorded_by_id
   where public.is_active_user() and (p_task_ids is null or t.id = any (p_task_ids))
   order by a.code, p.name, t.frequency
$$;
revoke execute on function public.maint_point_status(uuid[]) from public, anon;

alter table public.maint_points enable row level security;
alter table public.maint_point_tasks enable row level security;
alter table public.maint_point_sessions enable row level security;
alter table public.maint_point_photos enable row level security;
alter table public.maint_point_checks enable row level security;
revoke all on public.maint_points, public.maint_point_tasks, public.maint_point_sessions, public.maint_point_photos, public.maint_point_checks from anon;
create policy maint_points_read on public.maint_points for select to authenticated using (public.is_active_user());
create policy maint_points_write on public.maint_points for update to authenticated using (public.has_role('admin', 'section_manager')) with check (public.has_role('admin', 'section_manager'));
create policy maint_points_add on public.maint_points for insert to authenticated with check (public.has_role('admin', 'section_manager'));
create policy maint_point_tasks_read on public.maint_point_tasks for select to authenticated using (public.is_active_user());
create policy maint_point_tasks_add on public.maint_point_tasks for insert to authenticated with check (public.has_role('admin', 'section_manager'));
create policy maint_point_sessions_read on public.maint_point_sessions for select to authenticated using (opened_by = auth.uid() or public.is_engineer_or_above());
create policy maint_point_photos_read on public.maint_point_photos for select to authenticated using (public.is_active_user());
create policy maint_point_checks_read on public.maint_point_checks for select to authenticated using (public.is_active_user());
create policy maint_point_tasks_remove on public.maint_point_tasks for delete to authenticated using (public.has_role('admin', 'section_manager'));
-- code_hash is never shown to the app (labels are printed from issue_point_codes)
revoke select on public.maint_points from authenticated;
grant select (id, asset_id, name, photo_mode, active, code_issued_at, code_issued_by, note, created_at) on public.maint_points to authenticated;
