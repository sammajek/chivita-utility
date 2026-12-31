-- Backup pages, backup record closing the "backup due" flag, usage meter and its flags.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'bkadmin@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', 'bkop@test.local');
update public.profiles set role = 'admin', active = true where email = 'bkadmin@test.local';
update public.profiles set role = 'operator', active = true where email = 'bkop@test.local';

-- no backup yet: the hourly job raises one "backup due" flag; a tiny limit raises a usage flag
update public.app_settings set value = '1' where key = 'plan_db_limit_mb';
select public.run_platform_flags();
select public.run_platform_flags();
do $$ begin
  assert (select count(*) from public.flags where kind = 'backup_due' and resolved_at is null) = 1, 'one backup-due flag';
  assert (select count(*) from public.flags where kind = 'usage_high' and resolved_at is null) = 1, 'database usage flag at 1 MB limit';
end $$;

set local role authenticated;
do $$
declare page jsonb; total bigint := 0; nxt text; t text; u jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  begin perform public.backup_table_page('profiles'); raise exception 'operator must be refused';
  exception when sqlstate 'P0001' then null; end;
  begin perform public.platform_usage(); raise exception 'operator must be refused usage';
  exception when sqlstate 'P0001' then null; end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  assert (select count(*) from public.backup_tables() where table_name in ('profiles', 'readings', 'audit_log')) = 3, 'tables listed';
  begin perform public.backup_table_page('pg_authid'); raise exception 'unknown table must be refused';
  exception when sqlstate 'P0001' then null; end;
  -- page through registers 7 rows at a time and get every row exactly once
  loop
    page := public.backup_table_page('registers', nxt, 7);
    exit when (page ->> 'count')::int = 0;
    total := total + (page ->> 'count')::int;
    nxt := page ->> 'next';
  end loop;
  assert total = (select count(*) from public.registers), format('paged %s rows', total);
  assert not (public.backup_table_page('registers', null, 1) -> 'rows' -> 0 ? '_ctid'), 'row position not exported';

  begin perform public.record_backup('x.json.gz', 0, 0, 0, 'bad'); raise exception 'bad record refused';
  exception when sqlstate 'P0001' then null; end;
  perform public.record_backup('chi-utility-backup.json.gz', 80, 1234, 5678, repeat('a', 64));
  u := public.platform_usage();
  assert (u ->> 'db_bytes')::bigint > 0 and jsonb_array_length(u -> 'tables') > 0, 'usage reported';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.flags where kind = 'backup_due' and resolved_at is null) = 0, 'backup closes the flag';
end $$;
select public.run_platform_flags();
do $$ begin
  assert (select count(*) from public.flags where kind = 'backup_due' and resolved_at is null) = 0, 'no new flag right after a backup';
end $$;
rollback;
