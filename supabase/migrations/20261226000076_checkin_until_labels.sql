-- QR check-in becomes compulsory in an area once its check-in labels are issued. Until then (no active location with an
-- issued code in any of the chosen areas) the plain check-in still works, so the team is not locked out before printing.
create or replace function public.check_in(p_areas public.area_code[])
returns public.duty_sessions
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.setting_num('duty_manual_checkin', 0) <> 1
     and exists (select 1 from duty_locations l where l.active and l.code_hash is not null and l.area = any (p_areas)) then
    raise exception 'Check in by tapping "I''m On Duty" and scanning the QR label at your location.' using errcode = 'P0001';
  end if;
  return public.duty_check_in_internal(p_areas);
end;
$$;
revoke execute on function public.check_in(public.area_code[]) from public, anon;
