-- On-duty QR check-in at site locations (owner, 2026-12-25).
-- A printed QR code can be photographed and scanned anywhere, so a scan alone is not proof. Each scan therefore records:
--  * the server time (the phone clock is only noted; a big difference is shown),
--  * the phone's GPS position and its accuracy, and the distance from the location's set position.
-- A scan outside the location's radius, without GPS, or with poor accuracy is still recorded but raises a
-- "check-in scan doubtful" flag for the engineer/manager. A shift worker who checked in but has not scanned a location
-- code within duty_scan_within_min (60) raises "on duty but not scanned at site". Codes can be reissued at any time
-- (old printouts stop working). Fake-GPS apps can defeat the GPS check; the flags and code reissue make it visible.

insert into public.app_settings (key, value, description) values
  ('duty_scan_within_min', '60', 'On-duty QR: minutes after check-in within which a shift worker must scan a site location code'),
  ('duty_scan_max_accuracy_m', '150', 'On-duty QR: GPS accuracy worse than this (metres) makes a scan doubtful')
on conflict (key) do nothing;

create table public.duty_locations (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) >= 3),
  area            public.area_code not null,
  lat             double precision check (lat between -90 and 90),
  lng             double precision check (lng between -180 and 180),
  radius_m        int not null default 100 check (radius_m between 10 and 2000),
  code_hash       text,
  code_issued_at  timestamptz,
  code_issued_by  uuid references auth.users (id),
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);
select public.enable_audit('public.duty_locations', false);

create table public.duty_scans (
  id              uuid primary key default gen_random_uuid(),
  location_id     uuid not null references public.duty_locations (id),
  profile_id      uuid not null references public.profiles (id),
  duty_session_id uuid references public.duty_sessions (id),
  scanned_at      timestamptz not null default now(),
  lat             double precision,
  lng             double precision,
  accuracy_m      double precision,
  distance_m      double precision,
  gps_status      text not null check (gps_status in ('inside', 'outside', 'low_accuracy', 'no_gps', 'no_site_position')),
  device_time     timestamptz,
  clock_skew_s    int
);
create index duty_scans_idx on public.duty_scans (profile_id, scanned_at desc);
create index duty_scans_session_idx on public.duty_scans (duty_session_id);

create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql
immutable
as $$
  select 2 * 6371000 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
                                 + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function public.issue_duty_location_code(p_location uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare k text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_role('admin', 'section_manager', 'shift_manager') then
    raise exception 'Only managers can issue location codes.' using errcode = 'P0001';
  end if;
  perform public.set_change_reason('Duty location QR code issued');
  update duty_locations set code_hash = encode(sha256(convert_to(k, 'UTF8')), 'hex'), code_issued_at = now(), code_issued_by = auth.uid()
   where id = p_location and active;
  if not found then raise exception 'Location not found.' using errcode = 'P0001'; end if;
  return k;
end;
$$;
revoke execute on function public.issue_duty_location_code(uuid) from public, anon;

-- Scan a location code: records the scan (with GPS check), checks a shift worker in if needed, and flags doubtful scans.
create or replace function public.scan_duty_location(p_location uuid, p_secret text, p_lat double precision, p_lng double precision,
                                                     p_accuracy double precision, p_device_time timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare loc public.duty_locations; me public.profiles; cs record; s public.duty_sessions; d double precision; st text;
        maxacc numeric := public.setting_num('duty_scan_max_accuracy_m', 150); skew int; v uuid; checked boolean := false;
begin
  if not public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin') then
    raise exception 'Your role cannot check in.' using errcode = 'P0001';
  end if;
  select * into loc from duty_locations where id = p_location and active;
  if loc.id is null then raise exception 'This location is not in use.' using errcode = 'P0001'; end if;
  if loc.code_hash is null or loc.code_hash <> encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex') then
    raise exception 'This QR code is not valid any more (it may have been replaced). Tell the section manager.' using errcode = 'P0001';
  end if;
  select * into me from profiles where id = auth.uid();

  if loc.lat is null or loc.lng is null then st := 'no_site_position';
  elsif p_lat is null or p_lng is null then st := 'no_gps';
  else
    d := public.distance_m(loc.lat, loc.lng, p_lat, p_lng);
    if coalesce(p_accuracy, 99999) > maxacc then st := 'low_accuracy';
    elsif d - least(coalesce(p_accuracy, 0), loc.radius_m) > loc.radius_m then st := 'outside';
    else st := 'inside'; end if;
  end if;
  skew := case when p_device_time is null then null else extract(epoch from (p_device_time - now()))::int end;

  -- shift workers are checked in for the location's area (office-hours staff: the scan is their attendance)
  select * into cs from public.current_shift();
  select * into s from duty_sessions where profile_id = auth.uid() and shift_date = cs.shift_date and shift = cs.shift;
  if me.work_pattern = 'shift' then
    if s.id is null or s.checked_out_at is not null then s := public.check_in(array[loc.area]); checked := true;
    elsif not (loc.area = any (s.areas)) then update duty_sessions set areas = array_append(areas, loc.area) where id = s.id returning * into s;
    end if;
    if st = 'inside' then update duty_sessions set presence_verified_at = now(), presence_area = loc.area where id = s.id returning * into s; end if;
  end if;

  insert into duty_scans (location_id, profile_id, duty_session_id, lat, lng, accuracy_m, distance_m, gps_status, device_time, clock_skew_s)
  values (loc.id, auth.uid(), s.id, p_lat, p_lng, p_accuracy, round(d::numeric, 1), st, p_device_time, skew)
  returning id into v;

  if st in ('outside', 'no_gps', 'low_accuracy') then
    insert into flags (ref_key, kind, severity, area, title, detail, due_at)
    values ('dutyscan:' || v, 'duty_scan_suspect', 'warning', loc.area,
            format('Check-in scan doubtful: %s at %s', me.full_name, loc.name),
            case st when 'outside' then format('Phone was %s m from the location (allowed %s m, GPS accuracy %s m).', round(d), loc.radius_m, round(coalesce(p_accuracy, 0)))
                    when 'no_gps' then 'No GPS position was shared with the scan.'
                    else format('GPS accuracy too poor (%s m).', round(coalesce(p_accuracy, 0))) end
            || case when abs(coalesce(skew, 0)) > 600 then format(' Phone clock was %s min off.', round(skew / 60.0)) else '' end,
            now())
    on conflict (ref_key) do nothing;
  end if;
  return jsonb_build_object('status', st, 'distance_m', round(d), 'radius_m', loc.radius_m, 'location', loc.name, 'checked_in', checked,
                            'scanned_at', now(), 'shift', cs.shift, 'shift_date', cs.shift_date);
end;
$$;
revoke execute on function public.scan_duty_location(uuid, text, double precision, double precision, double precision, timestamptz) from public, anon;

alter table public.duty_locations enable row level security;
alter table public.duty_scans enable row level security;
revoke all on public.duty_locations, public.duty_scans from anon;
create policy duty_locations_read on public.duty_locations for select to authenticated using (public.is_active_user());
create policy duty_locations_add on public.duty_locations for insert to authenticated with check (public.has_role('admin', 'section_manager'));
create policy duty_locations_update on public.duty_locations for update to authenticated using (public.has_role('admin', 'section_manager')) with check (public.has_role('admin', 'section_manager'));
revoke select on public.duty_locations from authenticated;
grant select (id, name, area, lat, lng, radius_m, code_issued_at, code_issued_by, active, created_at) on public.duty_locations to authenticated;
create policy duty_scans_read on public.duty_scans for select to authenticated using (public.is_active_user());
-- scans are written only by scan_duty_location

-- ---------------------------------------------------------------- flags for the new modules
alter table public.flags drop constraint flags_kind_check;
alter table public.flags add constraint flags_kind_check check (kind in (
  'reading_missing', 'reading_early', 'out_of_spec', 'critical', 'no_checkin', 'downtime_open', 'rca_overdue',
  'pm_overdue', 'pm_followup', 'amc_past_due', 'water_alert', 'water_action', 'calibration_due',
  'followup_overdue', 'hours_service_due', 'training_unconfirmed', 'patrol_missed', 'patrol_issue',
  'handover_missing', 'handover_unack', 'pm_photo_missing', 'pm_spot_check', 'pm_early_failure', 'hours_check',
  'photo_reuse', 'meeting_action_overdue', 'adhoc_overdue', 'duty_scan_suspect', 'duty_not_scanned'));

create or replace function public.run_team_flags()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int := 0; m int; within int := public.setting_num('duty_scan_within_min', 60)::int; today date := public.lagos_now()::date;
begin
  -- meeting actions past their due date
  insert into flags (ref_key, kind, severity, area, meeting_action_id, title, detail, due_at)
  select 'mact:' || a.id, 'meeting_action_overdue', 'warning', t.area, a.id,
         format('Meeting action overdue: %s (%s)', left(a.description, 80), p.full_name),
         format('From %s on %s, due %s.', m.title, to_char(m.meeting_date, 'DD Mon'), to_char(a.due_date, 'DD Mon YYYY')),
         public.lagos_ts(a.due_date + 1, time '00:00')
    from meeting_actions a join meetings m on m.id = a.meeting_id and m.voided_at is null
    left join meeting_templates t on t.id = m.template_id
    join profiles p on p.id = a.owner_id
   where a.status = 'open' and not a.is_demo and a.due_date < today
  on conflict (ref_key) do nothing;
  get diagnostics m = row_count; n := n + m;

  -- ad-hoc tasks past their due date
  insert into flags (ref_key, kind, severity, area, asset_id, title, detail, due_at)
  select 'adhoc:' || t.id, 'adhoc_overdue', case when t.priority in ('high', 'urgent') then 'critical' else 'warning' end, t.area, t.asset_id,
         format('Ad-hoc task overdue: %s %s (%s)', t.task_no, left(t.title, 70), p.full_name),
         format('Due %s.', to_char(t.due_date, 'DD Mon YYYY')), public.lagos_ts(t.due_date + 1, time '00:00')
    from adhoc_tasks t join profiles p on p.id = t.assigned_to
   where t.status = 'open' and not t.is_demo and t.due_date < today
  on conflict (ref_key) do nothing;
  get diagnostics m = row_count; n := n + m;

  -- shift workers on duty without a good site scan, once locations with codes exist for their area
  insert into flags (ref_key, kind, severity, area, title, detail, due_at)
  select 'dutynoscan:' || s.id, 'duty_not_scanned', 'warning', s.areas[1],
         format('On duty but not scanned at site: %s', p.full_name),
         format('Checked in %s; no site QR scan within %s min.', to_char(s.checked_in_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI'), within),
         s.checked_in_at + make_interval(mins => within)
    from duty_sessions s join profiles p on p.id = s.profile_id and p.work_pattern = 'shift'
   where s.checked_out_at is null and not s.is_demo and s.checked_in_at < now() - make_interval(mins => within)
     and s.checked_in_at > now() - interval '14 hours'
     and exists (select 1 from duty_locations l where l.active and l.code_hash is not null and l.area = any (s.areas))
     and not exists (select 1 from duty_scans x where x.duty_session_id = s.id and x.gps_status = 'inside')
  on conflict (ref_key) do nothing;
  get diagnostics m = row_count; n := n + m;

  update flags f set resolved_at = now(), resolution_note = 'Scanned at site'
   where f.kind = 'duty_not_scanned' and f.resolved_at is null
     and exists (select 1 from duty_scans x where 'dutynoscan:' || x.duty_session_id = f.ref_key and x.gps_status = 'inside');
  return n;
end;
$$;
revoke execute on function public.run_team_flags() from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.run_office_alerts()'::regprocedure);
begin
  if position('''adhoc_overdue''' in d) = 0 then
    execute replace(d, '''hours_check'',', '''hours_check'', ''adhoc_overdue'',');
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chi-flag-job', '*/5 * * * *',
      'select public.run_pm_flags(); select public.run_pm_verification_flags(); select public.run_pm_spot_checks(); select public.run_amc_flags(); select public.run_quality_flags(); select public.run_ops_flags(); select public.run_hours_crosscheck(); select public.run_training_flags(); select public.run_patrol_flags(); select public.run_handover_flags(); select public.run_team_flags(); select public.run_deck_schedules(); select public.run_flag_job(); select public.run_office_alerts()');
  end if;
end $$;
