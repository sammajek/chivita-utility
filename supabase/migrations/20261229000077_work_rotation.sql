-- Staff rotate between shift work and office hours (owner, 2026-12-29). Each person keeps a USUAL pattern
-- (profiles.base_work_pattern, set on the Users / Staff tabs) and managers schedule rotations: "office hours from X to Y"
-- or "shift from X to Y". profiles.work_pattern is the pattern that applies TODAY; it follows the rotation schedule
-- automatically, so check-in scans, attendance flags, alerts and KPIs need no other change.

alter table public.profiles add column if not exists base_work_pattern text not null default 'shift'
  check (base_work_pattern in ('shift', 'office'));
update public.profiles set base_work_pattern = work_pattern;

create table public.work_rotations (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null references public.profiles (id),
  pattern          text not null check (pattern in ('shift', 'office')),
  from_date        date not null,
  to_date          date not null,
  note             text,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid references public.profiles (id),
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  voided_at        timestamptz,
  voided_by        uuid references public.profiles (id),
  void_reason      text,
  check (to_date >= from_date and to_date - from_date <= 366)
);
create index work_rotations_person_idx on public.work_rotations (profile_id, from_date) where voided_at is null;
create trigger work_rotations_stamp before insert on public.work_rotations for each row execute function public.stamp_recorded();
select public.enable_audit('public.work_rotations', false);
alter table public.work_rotations enable row level security;
revoke all on public.work_rotations from anon;
revoke insert, update, delete on public.work_rotations from authenticated;
create policy work_rotations_read on public.work_rotations for select to authenticated using (public.is_active_user());

-- the pattern a person works on a given day
create or replace function public.work_pattern_on(p_profile uuid, p_day date default (public.lagos_now())::date)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select r.pattern from work_rotations r
      where r.profile_id = p_profile and r.voided_at is null and p_day between r.from_date and r.to_date
      order by r.recorded_at desc limit 1),
    (select base_work_pattern from profiles where id = p_profile), 'shift')
$$;
revoke execute on function public.work_pattern_on(uuid, date) from public, anon;
grant execute on function public.work_pattern_on(uuid, date) to authenticated;

-- A change on the Users / Staff tabs sets the usual pattern; today's pattern still follows any rotation in force.
create or replace function public.profiles_pattern_rotation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare rot text;
begin
  -- fires whenever work_pattern is written (even to the same value), except by the rotation sync itself
  if coalesce(current_setting('chi.rotation_sync', true), '') <> '1' then
    new.base_work_pattern := new.work_pattern;
    if tg_op = 'UPDATE' then
      select r.pattern into rot from work_rotations r
       where r.profile_id = new.id and r.voided_at is null and (public.lagos_now())::date between r.from_date and r.to_date
       order by r.recorded_at desc limit 1;
      if rot is not null then new.work_pattern := rot; end if;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.profiles_pattern_rotation() from public, anon, authenticated;
drop trigger if exists profiles_pattern_rotation on public.profiles;
create trigger profiles_pattern_rotation before insert or update of work_pattern on public.profiles
  for each row execute function public.profiles_pattern_rotation();

-- brings every active person's pattern for today in line with the schedule (run by the 5-minute job and after edits)
create or replace function public.sync_work_patterns()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  perform set_config('chi.rotation_sync', '1', true);
  perform public.set_change_reason('Work rotation schedule');
  update profiles p set work_pattern = public.work_pattern_on(p.id)
   where p.work_pattern is distinct from public.work_pattern_on(p.id);
  get diagnostics n = row_count;
  perform set_config('chi.rotation_sync', '', true);
  return n;
end;
$$;
revoke execute on function public.sync_work_patterns() from public, anon, authenticated;

create or replace function public.add_work_rotation(p_profile uuid, p_pattern text, p_from date, p_to date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v uuid; clash text;
begin
  if not public.has_role('shift_manager', 'section_manager', 'admin') then
    raise exception 'Only managers can set work rotations.' using errcode = 'P0001';
  end if;
  if p_pattern not in ('shift', 'office') then raise exception 'Choose shift or office hours.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'The end date must be on or after the start date.' using errcode = 'P0001'; end if;
  if p_to - p_from > 366 then raise exception 'A rotation can cover at most one year.' using errcode = 'P0001'; end if;
  if not exists (select 1 from profiles where id = p_profile and active) then raise exception 'Unknown or inactive person.' using errcode = 'P0001'; end if;
  select format('%s to %s', from_date, to_date) into clash from work_rotations
   where profile_id = p_profile and voided_at is null and from_date <= p_to and to_date >= p_from limit 1;
  if clash is not null then
    raise exception 'This person already has a rotation from %. Cancel it first or choose other dates.', clash using errcode = 'P0001';
  end if;
  insert into work_rotations (profile_id, pattern, from_date, to_date, note, reading_for)
  values (p_profile, p_pattern, p_from, p_to, nullif(trim(p_note), ''), now())
  returning id into v;
  perform public.sync_work_patterns();
  return v;
end;
$$;
revoke execute on function public.add_work_rotation(uuid, text, date, date, text) from public, anon;

create or replace function public.void_work_rotation(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role('shift_manager', 'section_manager', 'admin') then
    raise exception 'Only managers can change work rotations.' using errcode = 'P0001';
  end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give a reason for cancelling.' using errcode = 'P0001'; end if;
  perform public.set_change_reason(trim(p_reason));
  update work_rotations set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = p_id and voided_at is null;
  if not found then raise exception 'Rotation not found or already cancelled.' using errcode = 'P0001'; end if;
  perform public.sync_work_patterns();
end;
$$;
revoke execute on function public.void_work_rotation(uuid, text) from public, anon;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chi-flag-job', '*/5 * * * *',
      'select public.sync_work_patterns(); select public.run_pm_flags(); select public.run_pm_verification_flags(); select public.run_pm_spot_checks(); select public.run_amc_flags(); select public.run_quality_flags(); select public.run_ops_flags(); select public.run_hours_crosscheck(); select public.run_training_flags(); select public.run_patrol_flags(); select public.run_handover_flags(); select public.run_team_flags(); select public.run_office_attendance_flags(); select public.run_deck_schedules(); select public.run_flag_job(); select public.run_office_alerts()');
  end if;
end $$;
