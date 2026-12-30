-- Pre-approval also applies when it reaches someone who signed up FIRST (owner, 2026-12-30: Isah Ibrahim signed up before
-- his email was on the Staff tab, so he stayed Viewer / inactive after his email and Engineer role were added).
-- When a Staff row is linked to an account, or its pre-approved role is set or changed, an account that was never
-- approved (inactive Viewer) gets that role and is activated. Accounts an admin has already set are left alone.
create or replace function public.staff_apply_preapproval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.profile_id is not null and new.app_role is not null and new.active
     and (new.profile_id is distinct from old.profile_id or new.app_role is distinct from old.app_role) then
    perform public.set_change_reason('Pre-approval on the Staff tab applied');
    update profiles set role = new.app_role, active = true
     where id = new.profile_id and not active and role = 'viewer';
  end if;
  return null;
end;
$$;
revoke execute on function public.staff_apply_preapproval() from public, anon, authenticated;
create trigger staff_apply_preapproval after update on public.staff
  for each row execute function public.staff_apply_preapproval();

-- people already caught by this (linked and pre-approved, but still an unapproved Viewer)
do $$
begin
  perform public.set_change_reason('Pre-approval on the Staff tab applied (signed up before the email was added)');
  update public.profiles p set role = s.app_role, active = true
    from public.staff s
   where s.profile_id = p.id and s.active and s.app_role is not null and not p.active and p.role = 'viewer';
end $$;
