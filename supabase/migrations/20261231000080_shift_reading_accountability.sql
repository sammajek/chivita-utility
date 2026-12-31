-- Shared shift accountability for register readings (owner, 2026-12-31):
-- several people can be on duty in a shift and split the equipment between them. Every reading keeps the name of
-- the person who entered it, but the shift's result (readings due vs recorded) counts for EVERYONE on duty in that
-- shift and area: all recorded = positive for all of them; anything not recorded = all of them are accountable.
--
-- Unit counted: one machine in one register section at one reading slot (the same unit the missing-reading flags use).
-- A slot belongs to the shift its due time falls in: Day 07:00–19:00, Night 19:00–07:00 (night dated by its 19:00 start).
-- Only monitored registers, slots due since reading_monitor_from, and slots whose grace time has passed are counted.
-- Machines down, under an outage or not available at the slot time are not expected (as for the flags).

create or replace function public.shift_reading_units(p_from date, p_to date)
returns table (shift_date date, shift text, area public.area_code, register_id uuid, section_id uuid, log_date date,
               slot_key text, asset_id uuid, due_at timestamptz, recorded boolean, on_time boolean, recorded_by uuid)
language sql
stable
security definer
set search_path = public
as $$
  with cfg as (
    select public.setting_num('reading_missing_after_min', 60) as grace,
           public.setting_num('reading_late_after_min', 30) as late_after,
           (select (value #>> '{}')::timestamptz from public.app_settings where key = 'reading_monitor_from') as monitor_from
  ),
  slots as (
    select rs.*, d::date as log_date, r.area
      from generate_series(p_from - 1, p_to + 1, interval '1 day') d
      cross join lateral public.register_slots(d::date) rs
      join public.registers r on r.id = rs.register_id
      cross join cfg
     where r.monitor
       and rs.due_at + make_interval(mins => cfg.grace::int) < now()
       and (cfg.monitor_from is null or rs.due_at >= cfg.monitor_from)
  ),
  placed as (
    select s.*, l::date - case when l::time < time '07:00' then 1 else 0 end as sd,
           case when l::time >= time '07:00' and l::time < time '19:00' then 'day' else 'night' end as sh
      from slots s cross join lateral (select s.due_at at time zone 'Africa/Lagos' as l) t
  )
  select p.sd, p.sh, p.area, p.register_id, p.section_id, p.log_date, p.slot_key, ea.asset_id, p.due_at,
         rd.first_at is not null, coalesce(rd.min_late <= (select late_after from cfg), false), rd.first_by
    from placed p
    cross join lateral public.slot_expected_assets(p.section_id, p.due_at) ea
    left join lateral (
      select min(x.recorded_at) as first_at, min(x.minutes_late) as min_late,
             (array_agg(x.recorded_by_id order by x.recorded_at))[1] as first_by
        from public.readings x join public.register_fields rf on rf.id = x.field_id
       where rf.section_id = p.section_id and x.log_date = p.log_date and x.slot_key = p.slot_key
         and x.asset_id = ea.asset_id and x.voided_at is null and not x.is_demo
    ) rd on true
   where p.sd between p_from and p_to
$$;
revoke execute on function public.shift_reading_units(date, date) from public, anon, authenticated;

-- one row per shift and area: due, recorded, on time, missing, who was on duty and who entered the readings
create or replace function public.shift_reading_accountability(p_from date, p_to date, p_area public.area_code default null)
returns table (shift_date date, shift text, area public.area_code, due bigint, recorded bigint, on_time bigint, missing bigint,
               on_duty jsonb, recorders jsonb, missing_detail jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_user() then raise exception 'Not signed in.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to 3 months.' using errcode = 'P0001';
  end if;
  return query
  with u as (select * from public.shift_reading_units(p_from, p_to) x where p_area is null or x.area = p_area),
  g as (
    select u.shift_date, u.shift, u.area, count(*) as due, count(*) filter (where u.recorded) as recorded,
           count(*) filter (where u.on_time) as on_time, count(*) filter (where not u.recorded) as missing
      from u group by 1, 2, 3
  )
  select g.shift_date, g.shift, g.area, g.due, g.recorded, g.on_time, g.missing,
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                     from public.duty_sessions d join public.profiles p on p.id = d.profile_id
                    where d.shift_date = g.shift_date and d.shift = g.shift and g.area = any (d.areas) and not d.is_demo), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('id', r.by, 'name', coalesce(p.full_name, 'Logger / unknown'), 'n', r.n) order by r.n desc)
                     from (select u.recorded_by as by, count(*) as n from u
                            where u.shift_date = g.shift_date and u.shift = g.shift and u.area = g.area and u.recorded group by 1) r
                     left join public.profiles p on p.id = r.by), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('register', m.title, 'doc', m.document_no, 'slot', m.slot_key, 'machines', m.codes) order by m.title, m.slot_key)
                     from (select rg.title, rg.document_no, u.slot_key, array_agg(distinct a.code order by a.code) as codes
                             from u join public.registers rg on rg.id = u.register_id join public.assets a on a.id = u.asset_id
                            where u.shift_date = g.shift_date and u.shift = g.shift and u.area = g.area and not u.recorded
                            group by 1, 2, 3) m), '[]'::jsonb)
    from g
   order by g.shift_date desc, g.shift desc, g.area;
end;
$$;
revoke execute on function public.shift_reading_accountability(date, date, public.area_code) from public, anon;

-- one row per person: the shifts they were on duty for and those shifts' shared result, plus what they entered themselves
create or replace function public.person_reading_accountability(p_from date, p_to date, p_profile uuid default null)
returns table (profile_id uuid, full_name text, shifts bigint, shifts_complete bigint, due bigint, recorded bigint,
               on_time bigint, missing bigint, entered_by_me bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_user() then raise exception 'Not signed in.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to 3 months.' using errcode = 'P0001';
  end if;
  return query
  with u as (select * from public.shift_reading_units(p_from, p_to)),
  g as (
    select u.shift_date, u.shift, u.area, count(*) as due, count(*) filter (where u.recorded) as recorded,
           count(*) filter (where u.on_time) as on_time from u group by 1, 2, 3
  ),
  -- a person on duty for both areas shares both areas' results for that shift
  duty as (
    select d.profile_id, g.* from public.duty_sessions d
      join g on g.shift_date = d.shift_date and g.shift = d.shift and g.area = any (d.areas)
     where not d.is_demo and d.shift_date between p_from and p_to and (p_profile is null or d.profile_id = p_profile)
  ),
  per as (
    select duty.profile_id, count(distinct (duty.shift_date, duty.shift)) as shifts,
           sum(duty.due)::bigint as due, sum(duty.recorded)::bigint as recorded, sum(duty.on_time)::bigint as on_time
      from duty group by 1
  ),
  complete as (
    select x.profile_id, count(*) as n from (
      select duty.profile_id, duty.shift_date, duty.shift from duty group by 1, 2, 3 having sum(duty.due) = sum(duty.recorded)) x
     group by 1
  ),
  mine as (
    select u.recorded_by as pid, count(*) as n from u where u.recorded and u.recorded_by is not null
       and (p_profile is null or u.recorded_by = p_profile) group by 1
  )
  select p.id, p.full_name, coalesce(per.shifts, 0), coalesce(c.n, 0), coalesce(per.due, 0), coalesce(per.recorded, 0),
         coalesce(per.on_time, 0), coalesce(per.due - per.recorded, 0), coalesce(m.n, 0)
    from public.profiles p
    left join per on per.profile_id = p.id
    left join complete c on c.profile_id = p.id
    left join mine m on m.pid = p.id
   where (per.profile_id is not null or m.pid is not null)
   order by p.full_name;
end;
$$;
revoke execute on function public.person_reading_accountability(date, date, uuid) from public, anon;
