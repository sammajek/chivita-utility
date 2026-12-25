-- PM assignment and ad-hoc tasks (owner, 2026-12-25).
--  * A manager assigns each PM task to a registered user (pm_tasks.assigned_to). Once assigned, only that person can
--    record the PM result: the person who does the maintenance confirms it. To let someone else do it, reassign it.
--    The assignee gets an Inbox notice. Unassigned tasks work as before (anyone who can enter records).
--  * Ad-hoc tasks: one-off maintenance jobs outside the PM schedule. Engineers and above create them and assign them to
--    a registered user with a due date; only the assignee completes them (√ done / X done with issue + note, photos
--    optional). Overdue ad-hoc tasks raise flags.

alter table public.pm_tasks add column if not exists assigned_to uuid references public.profiles (id);
alter table public.pm_tasks add column if not exists assigned_at timestamptz;
alter table public.pm_tasks add column if not exists assigned_by uuid references auth.users (id);

create or replace function public.assign_pm_tasks(p_tasks uuid[], p_assignee uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int; who text;
begin
  if not public.has_role('shift_manager', 'section_manager', 'admin') then
    raise exception 'Only managers can assign PM tasks.' using errcode = 'P0001';
  end if;
  if p_assignee is not null and not exists (select 1 from profiles where id = p_assignee and active and role <> 'viewer') then
    raise exception 'Assign to an active user who can enter records.' using errcode = 'P0001';
  end if;
  perform public.set_change_reason(case when p_assignee is null then 'PM tasks unassigned' else 'PM tasks assigned' end);
  update pm_tasks set assigned_to = p_assignee, assigned_at = now(), assigned_by = auth.uid()
   where id = any (p_tasks) and assigned_to is distinct from p_assignee;
  get diagnostics n = row_count;
  if p_assignee is not null and n > 0 then
    select full_name into who from profiles where id = auth.uid();
    insert into notifications (dedupe_key, recipient_id, channel, kind, subject, body, link)
    values ('pmassign:' || p_assignee || ':' || to_char(now(), 'YYYYMMDDHH24MISS'), p_assignee, 'in_app', 'alert',
            format('%s PM task(s) assigned to you', n), format('Assigned by %s. Open Preventive Maintenance → My tasks.', coalesce(who, 'a manager')), '/pm?mine=1')
    on conflict (dedupe_key) do nothing;
  end if;
  return n;
end;
$$;
revoke execute on function public.assign_pm_tasks(uuid[], uuid) from public, anon;

-- Only the assignee records an assigned PM task.
create or replace function public.pm_completions_assignee()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare t public.pm_tasks; who text;
begin
  if new.is_demo then return new; end if;
  select * into t from pm_tasks where id = new.task_id;
  if t.assigned_to is not null and coalesce(auth.uid(), new.recorded_by_id) is distinct from t.assigned_to and not new.is_demo then
    select full_name into who from profiles where id = t.assigned_to;
    raise exception 'This PM task is assigned to %. Only they can record it (ask a manager to reassign it).', coalesce(who, 'someone else')
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.pm_completions_assignee() from public, anon, authenticated;
drop trigger if exists pm_completions_assignee on public.pm_completions;
create trigger pm_completions_assignee before insert on public.pm_completions for each row execute function public.pm_completions_assignee();

-- ---------------------------------------------------------------- ad-hoc tasks
create table public.adhoc_tasks (
  id               uuid primary key default gen_random_uuid(),
  task_no          text unique,
  asset_id         uuid references public.assets (id),
  area             public.area_code,
  title            text not null check (length(trim(title)) >= 3),
  details          text,
  priority         text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to      uuid not null references public.profiles (id),
  due_date         date not null,
  status           text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  result           text check (result in ('done_ok', 'done_not_ok')),
  completion_note  text,
  completed_at     timestamptz,
  completed_by     uuid references auth.users (id),
  cancel_reason    text,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid,
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  is_demo          boolean not null default false,
  check (status <> 'done' or (result is not null and completed_at is not null)),
  check (result is distinct from 'done_not_ok' or coalesce(length(trim(completion_note)), 0) >= 3)
);
create index adhoc_tasks_assignee_idx on public.adhoc_tasks (assigned_to, status, due_date);
create sequence public.adhoc_task_seq;
create trigger adhoc_tasks_stamp before insert on public.adhoc_tasks for each row execute function public.stamp_recorded();
select public.enable_audit('public.adhoc_tasks', false);

create or replace function public.adhoc_tasks_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_engineer_or_above() and auth.uid() is not null then
      raise exception 'Only engineers and managers can create ad-hoc tasks.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from profiles where id = new.assigned_to and active and role <> 'viewer') then
      raise exception 'Assign the task to an active user who can enter records.' using errcode = 'P0001';
    end if;
    new.task_no := 'AH-' || to_char(public.lagos_now(), 'YYYY') || '-' || lpad(nextval('public.adhoc_task_seq')::text, 4, '0');
    if new.asset_id is not null and new.area is null then select area into new.area from assets where id = new.asset_id; end if;
    new.status := 'open'; new.result := null; new.completed_at := null; new.completed_by := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.adhoc_tasks_before_write() from public, anon, authenticated;
create trigger adhoc_tasks_before_write before insert on public.adhoc_tasks for each row execute function public.adhoc_tasks_before_write();

create or replace function public.adhoc_tasks_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text;
begin
  if new.is_demo or new.status <> 'open' or (tg_op = 'UPDATE' and new.assigned_to = old.assigned_to) then return null; end if;
  select full_name into who from profiles where id = new.recorded_by_id;
  insert into notifications (dedupe_key, recipient_id, channel, kind, subject, body, link)
  values ('adhoc:' || new.id || ':' || new.assigned_to, new.assigned_to, 'in_app', 'alert',
          format('Ad-hoc task %s assigned to you: due %s', new.task_no, to_char(new.due_date, 'DD Mon YYYY')),
          format('%s%s (from %s)', new.title, coalesce(' – ' || new.details, ''), coalesce(who, 'a manager')), '/pm/adhoc')
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;
revoke execute on function public.adhoc_tasks_notify() from public, anon, authenticated;
create trigger adhoc_tasks_notify after insert or update of assigned_to on public.adhoc_tasks
  for each row execute function public.adhoc_tasks_notify();

-- The assignee completes the task.
create or replace function public.complete_adhoc_task(p_id uuid, p_result text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare t public.adhoc_tasks;
begin
  select * into t from adhoc_tasks where id = p_id;
  if t.id is null then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if t.status <> 'open' then raise exception 'This task is already closed.' using errcode = 'P0001'; end if;
  if auth.uid() is distinct from t.assigned_to then
    raise exception 'Only the person the task is assigned to can complete it (ask a manager to reassign it).' using errcode = 'P0001';
  end if;
  if p_result not in ('done_ok', 'done_not_ok') then raise exception 'Choose the result.' using errcode = 'P0001'; end if;
  if p_result = 'done_not_ok' and coalesce(length(trim(p_note)), 0) < 3 then raise exception 'Describe the issue found.' using errcode = 'P0001'; end if;
  perform public.set_change_reason('Ad-hoc task completed');
  update adhoc_tasks set status = 'done', result = p_result, completion_note = nullif(trim(p_note), ''), completed_at = now(), completed_by = auth.uid()
   where id = p_id;
  update flags set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Ad-hoc task completed'
   where ref_key = 'adhoc:' || p_id and resolved_at is null;
end;
$$;
revoke execute on function public.complete_adhoc_task(uuid, text, text) from public, anon;

-- Reassign, change the due date, or cancel (the creator, or engineers/managers).
create or replace function public.update_adhoc_task(p_id uuid, p_assignee uuid, p_due date, p_cancel_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare t public.adhoc_tasks;
begin
  select * into t from adhoc_tasks where id = p_id;
  if t.id is null or t.status <> 'open' then raise exception 'Only open tasks can be changed.' using errcode = 'P0001'; end if;
  if not (public.is_engineer_or_above() or auth.uid() = t.recorded_by_id) then
    raise exception 'Only the creator or an engineer/manager can change this task.' using errcode = 'P0001';
  end if;
  if p_cancel_reason is not null and length(trim(p_cancel_reason)) > 0 then
    if length(trim(p_cancel_reason)) < 5 then raise exception 'Give a reason to cancel (5+ characters).' using errcode = 'P0001'; end if;
    perform public.set_change_reason('Ad-hoc task cancelled: ' || trim(p_cancel_reason));
    update adhoc_tasks set status = 'cancelled', cancel_reason = trim(p_cancel_reason), completed_at = now(), completed_by = auth.uid() where id = p_id;
    update flags set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Ad-hoc task cancelled' where ref_key = 'adhoc:' || p_id and resolved_at is null;
    return;
  end if;
  if p_assignee is not null and not exists (select 1 from profiles where id = p_assignee and active and role <> 'viewer') then
    raise exception 'Assign to an active user who can enter records.' using errcode = 'P0001';
  end if;
  perform public.set_change_reason('Ad-hoc task reassigned / due date changed');
  update adhoc_tasks set assigned_to = coalesce(p_assignee, assigned_to), due_date = coalesce(p_due, due_date) where id = p_id;
end;
$$;
revoke execute on function public.update_adhoc_task(uuid, uuid, date, text) from public, anon;

alter table public.adhoc_tasks enable row level security;
revoke all on public.adhoc_tasks from anon;
create policy adhoc_tasks_read on public.adhoc_tasks for select to authenticated using (public.is_active_user());
create policy adhoc_tasks_insert on public.adhoc_tasks for insert to authenticated with check (public.is_engineer_or_above());
-- changes go through complete_adhoc_task / update_adhoc_task

alter table public.attachments drop constraint attachments_entity_type_check;
alter table public.attachments add constraint attachments_entity_type_check check (entity_type in (
  'downtime', 'followup', 'pm_completion', 'pm_affirmation', 'cleaning', 'rca', 'asset', 'water_result', 'calibration',
  'instrument', 'job_request', 'external_report', 'training', 'outage', 'patrol_visit', 'adhoc_task', 'meeting'));
