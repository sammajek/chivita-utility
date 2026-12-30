-- A pre-approval added after the person signed up still gives them their role.
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'late.signup@test.local');
do $$
declare p uuid := '00000000-0000-0000-0000-0000000000e1'; s uuid;
begin
  assert (select role::text = 'viewer' and not active from public.profiles where id = p), 'unknown signup is an inactive viewer';
  insert into public.staff (staff_id, surname, first_name) values ('T-LATE-1', 'Signup', 'Late') returning id into s;
  update public.staff set email = 'late.signup@test.local', profile_id = p where id = s;
  update public.staff set app_role = 'engineer' where id = s;
  assert (select role::text = 'engineer' and active from public.profiles where id = p), 'pre-approval applied after signup';
  -- an account the admin has set is not overridden
  update public.profiles set role = 'operator' where id = p;
  update public.staff set app_role = 'shift_manager' where id = s;
  assert (select role::text from public.profiles where id = p) = 'operator', 'approved account left alone';
end $$;
rollback;
