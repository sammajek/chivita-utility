-- Pilot safeguards on the free plans (owner, 2026-12-31): weekly full backup downloaded by an admin, and a usage meter
-- against the free-plan limits, each with a flag when it needs attention.

insert into public.app_settings (key, value, description) values
  ('backup_interval_days', '7', 'Days allowed between full backups before a "Backup due" flag is raised'),
  ('plan_db_limit_mb', '500', 'Database size limit of the hosting plan, in MB (free plan: 500)'),
  ('plan_storage_limit_mb', '1024', 'File storage (photos) limit of the hosting plan, in MB (free plan: 1024)'),
  ('usage_warn_pct', '80', 'Raise a flag when database or file storage use reaches this % of the plan limit')
on conflict (key) do nothing;

alter table public.flags drop constraint flags_kind_check;
alter table public.flags add constraint flags_kind_check check (kind in (
  'reading_missing', 'reading_early', 'out_of_spec', 'critical', 'no_checkin', 'downtime_open', 'rca_overdue',
  'pm_overdue', 'pm_followup', 'amc_past_due', 'water_alert', 'water_action', 'calibration_due',
  'followup_overdue', 'hours_service_due', 'training_unconfirmed', 'patrol_missed', 'patrol_issue',
  'handover_missing', 'handover_unack', 'pm_photo_missing', 'pm_spot_check', 'pm_early_failure', 'hours_check',
  'photo_reuse', 'meeting_action_overdue', 'adhoc_overdue', 'duty_scan_suspect', 'duty_not_scanned', 'office_no_scan',
  'backup_due', 'usage_high'));

-- one row per backup downloaded (the file itself stays with the admin, off this platform)
create table public.backup_log (
  id         uuid primary key default gen_random_uuid(),
  taken_by   uuid not null references public.profiles (id),
  taken_at   timestamptz not null default now(),
  file_name  text not null,
  tables     int not null,
  row_count  bigint not null,
  bytes      bigint not null,
  sha256     text not null
);
alter table public.backup_log enable row level security;
revoke all on public.backup_log from anon;
revoke insert, update, delete on public.backup_log from authenticated;
create policy backup_log_read on public.backup_log for select to authenticated
  using (public.has_role('section_manager', 'admin'));

-- tables included in a backup: every table in the app's schema
create or replace function public.backup_tables()
returns table (table_name text, approx_rows bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_role('section_manager', 'admin') then
    raise exception 'Only the section manager or an admin can take a backup.' using errcode = 'P0001';
  end if;
  return query
    select c.relname::text, greatest(c.reltuples, 0)::bigint
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
     order by c.relname;
end;
$$;
revoke execute on function public.backup_tables() from public, anon;

-- one page of a table, in physical order, resumed after the last row position returned
create or replace function public.backup_table_page(p_table text, p_after text default null, p_limit int default 2000)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare rows jsonb; last tid; n int;
begin
  if not public.has_role('section_manager', 'admin') then
    raise exception 'Only the section manager or an admin can take a backup.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
                  where s.nspname = 'public' and c.relname = p_table and c.relkind in ('r', 'p')) then
    raise exception 'Unknown table %', p_table using errcode = 'P0001';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t) - ''_ctid'' order by t._ctid), ''[]''::jsonb), max(t._ctid), count(*)
       from (select x.*, x.ctid as _ctid from public.%I x where x.ctid > $1 order by x.ctid limit $2) t', p_table)
    into rows, last, n
    using coalesce(p_after, '(0,0)')::tid, least(greatest(coalesce(p_limit, 2000), 1), 5000);
  return jsonb_build_object('rows', rows, 'next', case when n > 0 then last::text end, 'count', n);
end;
$$;
revoke execute on function public.backup_table_page(text, text, int) from public, anon;

create or replace function public.record_backup(p_file text, p_tables int, p_rows bigint, p_bytes bigint, p_sha256 text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v uuid;
begin
  if not public.has_role('section_manager', 'admin') then
    raise exception 'Only the section manager or an admin can take a backup.' using errcode = 'P0001';
  end if;
  if p_tables < 1 or p_rows < 0 or p_bytes < 1 or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'The backup file looks incomplete; try again.' using errcode = 'P0001';
  end if;
  insert into backup_log (taken_by, file_name, tables, row_count, bytes, sha256)
  values (auth.uid(), left(p_file, 200), p_tables, p_rows, p_bytes, p_sha256) returning id into v;
  update flags set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Backup downloaded: ' || left(p_file, 200)
   where kind = 'backup_due' and resolved_at is null;
  return v;
end;
$$;
revoke execute on function public.record_backup(text, int, bigint, bigint, text) from public, anon;

-- photo storage used (0 where there is no storage schema, e.g. the local test database)
create or replace function public.storage_usage(out bytes bigint, out files bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  bytes := 0; files := 0;
  if to_regclass('storage.objects') is not null then
    execute 'select coalesce(sum((metadata ->> ''size'')::bigint), 0), count(*) from storage.objects' into bytes, files;
  end if;
end;
$$;
revoke execute on function public.storage_usage() from public, anon, authenticated;

-- database and file-storage use against the plan limits, with the biggest tables
create or replace function public.platform_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare db bigint := pg_database_size(current_database()); st bigint; files bigint;
begin
  if not public.has_role('section_manager', 'admin') then
    raise exception 'Only the section manager or an admin can see platform usage.' using errcode = 'P0001';
  end if;
  select u.bytes, u.files into st, files from public.storage_usage() u;
  return jsonb_build_object(
    'db_bytes', db, 'storage_bytes', st, 'files', files,
    'db_limit_bytes', (public.setting_num('plan_db_limit_mb', 500) * 1048576)::bigint,
    'storage_limit_bytes', (public.setting_num('plan_storage_limit_mb', 1024) * 1048576)::bigint,
    'warn_pct', public.setting_num('usage_warn_pct', 80),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('name', relname, 'bytes', b) order by b desc), '[]'::jsonb)
                 from (select c.relname, pg_total_relation_size(c.oid) b from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relkind = 'r' order by 2 desc limit 8) t));
end;
$$;
revoke execute on function public.platform_usage() from public, anon;

-- hourly: backup overdue, and database / storage use near the plan limit
create or replace function public.run_platform_flags()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int := 0; k int; last_at timestamptz; db bigint := pg_database_size(current_database()); st bigint;
        warn numeric := public.setting_num('usage_warn_pct', 80);
        dbl numeric := public.setting_num('plan_db_limit_mb', 500) * 1048576;
        stl numeric := public.setting_num('plan_storage_limit_mb', 1024) * 1048576;
begin
  select max(taken_at) into last_at from backup_log;
  if last_at is null or last_at < now() - make_interval(days => public.setting_num('backup_interval_days', 7)::int) then
    insert into flags (ref_key, kind, severity, title, detail, due_at)
    values ('backup_due:' || coalesce(to_char(last_at, 'YYYYMMDDHH24MISS'), 'never'), 'backup_due', 'warning',
            'Weekly backup due',
            case when last_at is null then 'No full backup has been downloaded yet.'
                 else 'Last full backup: ' || to_char(last_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || '.' end
            || ' Admin → Backup & Usage → Download Backup Now, then keep the file somewhere safe (not only on this phone).',
            coalesce(last_at + make_interval(days => public.setting_num('backup_interval_days', 7)::int), now()))
    on conflict (ref_key) do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;

  select u.bytes into st from public.storage_usage() u;
  -- one flag per 10% step, so a closed flag comes back if use keeps growing
  if dbl > 0 and db >= dbl * warn / 100 then
    insert into flags (ref_key, kind, severity, title, detail)
    values ('usage_high:db:' || (floor(db * 10 / dbl) * 10)::int, 'usage_high', case when db >= dbl * 0.95 then 'critical' else 'warning' end,
            format('Database %s%% full', round(db * 100 / dbl)),
            format('%s MB of %s MB used. Take a backup, then move to a paid plan or archive old records before it fills (the app stops saving when full).',
                   round(db / 1048576.0), round(dbl / 1048576)))
    on conflict (ref_key) do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  if stl > 0 and st >= stl * warn / 100 then
    insert into flags (ref_key, kind, severity, title, detail)
    values ('usage_high:storage:' || (floor(st * 10 / stl) * 10)::int, 'usage_high', case when st >= stl * 0.95 then 'critical' else 'warning' end,
            format('Photo storage %s%% full', round(st * 100 / stl)),
            format('%s MB of %s MB used by photos. Move to a paid plan before it fills (new photos are refused when full).',
                   round(st / 1048576.0), round(stl / 1048576)))
    on conflict (ref_key) do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end;
$$;
revoke execute on function public.run_platform_flags() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chi-platform-job', '23 * * * *', 'select public.run_platform_flags()');
  end if;
end $$;
