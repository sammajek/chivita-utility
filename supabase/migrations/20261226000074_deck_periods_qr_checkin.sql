-- (1) Saved presentation templates may use every report period (week, month, quarter, year, rolling days).
alter table public.deck_templates drop constraint if exists deck_templates_period_check;
alter table public.deck_templates add constraint deck_templates_period_check check (period in (
  'today', 'yesterday', 'this_week', 'last_week', 'last_7_days', 'last_30_days', 'last_90_days', 'month_to_date', 'last_month',
  'quarter_to_date', 'last_quarter', 'year_to_date', 'last_year', 'last_12_months'));

-- (2) QR-only duty check-in. Shift staff check in only by scanning a site location label; office-hours staff
--     (8am–5pm) scan on arrival and again when leaving. The old "I'm on duty" button is off unless an admin
--     turns on the emergency fallback (duty_manual_checkin = 1, e.g. if labels are damaged).
insert into public.app_settings (key, value, description) values
  ('duty_manual_checkin', '0', 'Emergency fallback: 1 lets people check in with the on-screen button instead of a site QR scan'),
  ('office_scan_grace_min', '30', 'Office-hours staff: minutes after office start before a missing arrival scan is flagged')
on conflict (key) do nothing;

alter table public.duty_scans add column if not exists purpose text not null default 'check_in'
  check (purpose in ('check_in', 'check_out', 'presence', 'shift_check_in'));
create index if not exists duty_scans_day_idx on public.duty_scans (profile_id, purpose, scanned_at);

-- the check-in itself, callable only from the scan (and the fallback below)
do $$
declare d text := pg_get_functiondef('public.check_in(public.area_code[])'::regprocedure);
begin
  execute replace(d, 'FUNCTION public.check_in(', 'FUNCTION public.duty_check_in_internal(');
end $$;
revoke execute on function public.duty_check_in_internal(public.area_code[]) from public, anon, authenticated;

-- the older control-room QR (verify_presence) is a scan too: it keeps checking people in
do $$
declare d text := pg_get_functiondef('public.verify_presence(public.area_code, text)'::regprocedure);
begin
  execute replace(d, 'public.check_in(', 'public.duty_check_in_internal(');
end $$;

create or replace function public.check_in(p_areas public.area_code[])
returns public.duty_sessions
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.setting_num('duty_manual_checkin', 0) <> 1 then
    raise exception 'Check in by scanning the QR label at your location with your phone camera.' using errcode = 'P0001';
  end if;
  return public.duty_check_in_internal(p_areas);
end;
$$;
revoke execute on function public.check_in(public.area_code[]) from public, anon;

drop function if exists public.scan_duty_location(uuid, text, double precision, double precision, double precision, timestamptz);
create or replace function public.scan_duty_location(p_location uuid, p_secret text, p_lat double precision, p_lng double precision,
                                                     p_accuracy double precision, p_device_time timestamptz, p_action text default 'auto')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare loc public.duty_locations; me public.profiles; cs record; s public.duty_sessions; d double precision; st text;
        maxacc numeric := public.setting_num('duty_scan_max_accuracy_m', 150); skew int; v uuid; checked boolean := false;
        v_purpose text; lnow timestamp := public.lagos_now(); office_day boolean; arrived timestamptz;
begin
  if not public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin') then
    raise exception 'Your role cannot check in.' using errcode = 'P0001';
  end if;
  if coalesce(p_action, 'auto') not in ('auto', 'check_out', 'shift') then raise exception 'Unknown action.' using errcode = 'P0001'; end if;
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
  select * into cs from public.current_shift();

  -- office-hours staff on a working day (from 2 h before office start to 2 h after it ends): attendance in / out
  office_day := me.work_pattern = 'office' and extract(isodow from lnow) between 1 and 5
    and extract(hour from lnow) >= public.setting_num('office_start_hour', 8) - 2
    and extract(hour from lnow) < public.setting_num('office_end_hour', 17) + 2;
  if office_day and coalesce(p_action, 'auto') <> 'shift' then
    select min(scanned_at) into arrived from duty_scans
     where profile_id = me.id and purpose = 'check_in' and (scanned_at at time zone 'Africa/Lagos')::date = lnow::date;
    if p_action = 'check_out' then
      if arrived is null then raise exception 'You have not checked in today: scan to check in first.' using errcode = 'P0001'; end if;
      v_purpose := 'check_out';
    elsif arrived is null then v_purpose := 'check_in';
    else v_purpose := 'presence';
    end if;
  else
    if p_action = 'check_out' then
      raise exception 'Shift staff check out with the shift handover (On Duty → Shift handover & check out).' using errcode = 'P0001';
    end if;
    v_purpose := 'shift_check_in';
    select * into s from duty_sessions where profile_id = auth.uid() and shift_date = cs.shift_date and shift = cs.shift;
    if s.id is null or s.checked_out_at is not null then s := public.duty_check_in_internal(array[loc.area]); checked := true;
    elsif not (loc.area = any (s.areas)) then update duty_sessions set areas = array_append(areas, loc.area) where id = s.id returning * into s;
    end if;
    if st = 'inside' then update duty_sessions set presence_verified_at = now(), presence_area = loc.area where id = s.id returning * into s; end if;
  end if;

  insert into duty_scans (location_id, profile_id, duty_session_id, lat, lng, accuracy_m, distance_m, gps_status, device_time, clock_skew_s, purpose)
  values (loc.id, auth.uid(), s.id, p_lat, p_lng, p_accuracy, round(d::numeric, 1), st, p_device_time, skew, v_purpose)
  returning id into v;

  if v_purpose = 'check_in' then
    update flags set resolved_at = now(), resolution_note = 'Arrival scanned'
     where ref_key = 'officescan:' || lnow::date || ':' || me.id and resolved_at is null;
  end if;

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
                            'purpose', v_purpose, 'scanned_at', now(), 'shift', cs.shift, 'shift_date', cs.shift_date,
                            'arrived_at', coalesce(arrived, case when v_purpose = 'check_in' then now() end));
end;
$$;
revoke execute on function public.scan_duty_location(uuid, text, double precision, double precision, double precision, timestamptz, text) from public, anon;

alter table public.flags drop constraint flags_kind_check;
alter table public.flags add constraint flags_kind_check check (kind in (
  'reading_missing', 'reading_early', 'out_of_spec', 'critical', 'no_checkin', 'downtime_open', 'rca_overdue',
  'pm_overdue', 'pm_followup', 'amc_past_due', 'water_alert', 'water_action', 'calibration_due',
  'followup_overdue', 'hours_service_due', 'training_unconfirmed', 'patrol_missed', 'patrol_issue',
  'handover_missing', 'handover_unack', 'pm_photo_missing', 'pm_spot_check', 'pm_early_failure', 'hours_check',
  'photo_reuse', 'meeting_action_overdue', 'adhoc_overdue', 'duty_scan_suspect', 'duty_not_scanned', 'office_no_scan'));

-- office-hours staff with no arrival scan by office start + grace on a working day (only where location labels are issued)
create or replace function public.run_office_attendance_flags()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int; lnow timestamp := public.lagos_now(); start_h numeric := public.setting_num('office_start_hour', 8);
begin
  if extract(isodow from lnow) > 5
     or lnow < lnow::date + make_interval(hours => start_h::int, mins => public.setting_num('office_scan_grace_min', 30)::int)
     or extract(hour from lnow) >= public.setting_num('office_end_hour', 17) then
    return 0;
  end if;
  insert into flags (ref_key, kind, severity, area, title, detail, due_at)
  select 'officescan:' || lnow::date || ':' || p.id, 'office_no_scan', 'info', p.areas[1],
         format('No arrival scan today: %s', p.full_name),
         format('Office hours start %s:00. No check-in QR scan yet today (on leave or off-site? close this flag with a note).', lpad(start_h::text, 2, '0')),
         public.lagos_ts(lnow::date, make_time(start_h::int, 0, 0))
    from profiles p
   where p.active and p.work_pattern = 'office' and p.role <> 'viewer'
     and exists (select 1 from duty_locations l where l.active and l.code_hash is not null and l.area = any (p.areas))
     and not exists (select 1 from duty_scans x where x.profile_id = p.id and x.purpose in ('check_in', 'shift_check_in')
                       and (x.scanned_at at time zone 'Africa/Lagos')::date = lnow::date)
  on conflict (ref_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.run_office_attendance_flags() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chi-flag-job', '*/5 * * * *',
      'select public.run_pm_flags(); select public.run_pm_verification_flags(); select public.run_pm_spot_checks(); select public.run_amc_flags(); select public.run_quality_flags(); select public.run_ops_flags(); select public.run_hours_crosscheck(); select public.run_training_flags(); select public.run_patrol_flags(); select public.run_handover_flags(); select public.run_team_flags(); select public.run_office_attendance_flags(); select public.run_deck_schedules(); select public.run_flag_job(); select public.run_office_alerts()');
  end if;
end $$;
