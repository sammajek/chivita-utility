-- Meetings (owner, 2026-12-25): daily/weekly meetings with minutes, attendance and action plans.
--  * A meeting template holds the title, how often it runs, the default agenda and its members (registered users).
--    "Start meeting" copies them into a new meeting, so nothing is typed from scratch each day.
--  * Attendance: every member is listed and ticked present / apology; guests can be typed in.
--  * Action items: what, responsible person (a registered user), due date, status, closure note. Overdue actions raise
--    a flag; the responsible person gets an Inbox notice when an action is assigned.
--  * Minutes are drafted, then finalised (locked). Reopening finalised minutes needs a reason (audit trail).

create table public.meeting_templates (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) >= 3),
  frequency     text not null default 'daily' check (frequency in ('daily', 'weekly', 'monthly', 'ad_hoc')),
  area          public.area_code,
  venue         text,
  usual_time    time,
  agenda        text,
  chair_id      uuid references public.profiles (id),
  active        boolean not null default true,
  created_by    uuid references auth.users (id) default auth.uid(),
  created_at    timestamptz not null default now()
);
select public.enable_audit('public.meeting_templates', false);

create table public.meeting_template_members (
  template_id uuid not null references public.meeting_templates (id),
  profile_id  uuid not null references public.profiles (id),
  primary key (template_id, profile_id)
);

create table public.meetings (
  id               uuid primary key default gen_random_uuid(),
  template_id      uuid references public.meeting_templates (id),
  title            text not null,
  meeting_date     date not null,
  start_time       time,
  venue            text,
  chair_id         uuid references public.profiles (id),
  agenda           text,
  minutes          text,
  guests           text,
  status           text not null default 'draft' check (status in ('draft', 'final')),
  finalised_at     timestamptz,
  finalised_by     uuid references auth.users (id),
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid,
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  voided_at        timestamptz,
  void_reason      text,
  is_demo          boolean not null default false
);
create index meetings_date_idx on public.meetings (meeting_date desc);
create trigger meetings_stamp before insert on public.meetings for each row execute function public.stamp_recorded();
select public.enable_audit('public.meetings', false);

create table public.meeting_attendance (
  meeting_id uuid not null references public.meetings (id),
  profile_id uuid not null references public.profiles (id),
  status     text not null default 'absent' check (status in ('present', 'apology', 'absent')),
  marked_at  timestamptz,
  primary key (meeting_id, profile_id)
);

create table public.meeting_actions (
  id               uuid primary key default gen_random_uuid(),
  meeting_id       uuid not null references public.meetings (id),
  description      text not null check (length(trim(description)) >= 3),
  owner_id         uuid not null references public.profiles (id),
  due_date         date not null,
  priority         text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status           text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  closed_at        timestamptz,
  closed_by        uuid references auth.users (id),
  closure_note     text,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id   uuid,
  recorded_at      timestamptz not null default now(),
  reading_for      timestamptz,
  is_demo          boolean not null default false,
  check (status = 'open' or closed_at is not null)
);
create index meeting_actions_owner_idx on public.meeting_actions (owner_id, status, due_date);
create trigger meeting_actions_stamp before insert on public.meeting_actions for each row execute function public.stamp_recorded();
select public.enable_audit('public.meeting_actions', false);

alter table public.flags add column if not exists meeting_action_id uuid references public.meeting_actions (id);

-- Start a meeting from a template: copies title, venue, chair, agenda and the members (to be ticked).
create or replace function public.start_meeting(p_template uuid, p_date date)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare t public.meeting_templates; m uuid;
begin
  if not public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin') then
    raise exception 'Your role cannot record meetings.' using errcode = 'P0001';
  end if;
  select * into t from meeting_templates where id = p_template and active;
  if t.id is null then raise exception 'Meeting template not found.' using errcode = 'P0001'; end if;
  select id into m from meetings where template_id = t.id and meeting_date = coalesce(p_date, public.lagos_now()::date) and voided_at is null and not is_demo;
  if m is not null then return m; end if;   -- already started: open it
  insert into meetings (template_id, title, meeting_date, start_time, venue, chair_id, agenda, minutes, recorded_by_type, reading_for)
  values (t.id, t.title, coalesce(p_date, public.lagos_now()::date), t.usual_time, t.venue, t.chair_id, t.agenda, null, 'person', now())
  returning id into m;
  insert into meeting_attendance (meeting_id, profile_id)
  select m, tm.profile_id from meeting_template_members tm join profiles p on p.id = tm.profile_id and p.active where tm.template_id = t.id;
  return m;
end;
$$;
revoke execute on function public.start_meeting(uuid, date) from public, anon;

-- Edits are allowed while the minutes are a draft; finalised minutes are locked until reopened with a reason.
create or replace function public.meetings_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'final' and new.status = 'final' and (new.minutes, new.agenda, new.guests, new.title, new.meeting_date, new.chair_id, new.venue)
     is distinct from (old.minutes, old.agenda, old.guests, old.title, old.meeting_date, old.chair_id, old.venue) then
    raise exception 'These minutes are finalised. Reopen them (with a reason) to change them.' using errcode = 'P0001';
  end if;
  if new.status = 'final' and old.status = 'draft' then new.finalised_at := now(); new.finalised_by := auth.uid(); end if;
  return new;
end;
$$;
revoke execute on function public.meetings_lock() from public, anon, authenticated;
create trigger meetings_lock before update on public.meetings for each row execute function public.meetings_lock();

create or replace function public.reopen_meeting(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_engineer_or_above() then raise exception 'Only engineers and managers can reopen finalised minutes.' using errcode = 'P0001'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Give a reason (5+ characters).' using errcode = 'P0001'; end if;
  perform public.set_change_reason('Minutes reopened: ' || trim(p_reason));
  update meetings set status = 'draft', finalised_at = null, finalised_by = null where id = p_id and status = 'final';
end;
$$;
revoke execute on function public.reopen_meeting(uuid, text) from public, anon;

-- Inbox notice to the responsible person when an action is assigned to them.
create or replace function public.meeting_actions_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare m public.meetings;
begin
  if new.is_demo or (tg_op = 'UPDATE' and new.owner_id = old.owner_id) or new.status <> 'open' then return null; end if;
  select * into m from meetings where id = new.meeting_id;
  insert into notifications (dedupe_key, recipient_id, channel, kind, subject, body, link)
  values ('mact:' || new.id || ':' || new.owner_id, new.owner_id, 'in_app', 'alert',
          format('Action from %s (%s): due %s', m.title, to_char(m.meeting_date, 'DD Mon'), to_char(new.due_date, 'DD Mon YYYY')),
          new.description, '/meetings/actions')
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;
revoke execute on function public.meeting_actions_notify() from public, anon, authenticated;
create trigger meeting_actions_notify after insert or update of owner_id on public.meeting_actions
  for each row execute function public.meeting_actions_notify();

-- Close an action (the responsible person, the meeting chair, or an engineer/manager).
create or replace function public.close_meeting_action(p_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare a public.meeting_actions; m public.meetings;
begin
  select * into a from meeting_actions where id = p_id;
  if a.id is null then raise exception 'Action not found.' using errcode = 'P0001'; end if;
  select * into m from meetings where id = a.meeting_id;
  if not (auth.uid() = a.owner_id or auth.uid() = m.chair_id or public.is_engineer_or_above()) then
    raise exception 'Only the responsible person, the chair or an engineer/manager can close this action.' using errcode = 'P0001';
  end if;
  if p_status not in ('done', 'cancelled', 'open') then raise exception 'Unknown status.' using errcode = 'P0001'; end if;
  if p_status <> 'open' and coalesce(length(trim(p_note)), 0) < 3 then raise exception 'Say what was done (closure note).' using errcode = 'P0001'; end if;
  perform public.set_change_reason(format('Action %s: %s', p_status, coalesce(trim(p_note), '')));
  update meeting_actions
     set status = p_status,
         closed_at = case when p_status = 'open' then null else now() end,
         closed_by = case when p_status = 'open' then null else auth.uid() end,
         closure_note = nullif(trim(p_note), '')
   where id = p_id;
  update flags set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Action closed'
   where meeting_action_id = p_id and resolved_at is null and p_status <> 'open';
end;
$$;
revoke execute on function public.close_meeting_action(uuid, text, text) from public, anon;

alter table public.meeting_templates enable row level security;
alter table public.meeting_template_members enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_attendance enable row level security;
alter table public.meeting_actions enable row level security;
revoke all on public.meeting_templates, public.meeting_template_members, public.meetings, public.meeting_attendance, public.meeting_actions from anon;
-- read: any active user; write: people who can enter records (templates: engineers and above)
create policy meeting_templates_read on public.meeting_templates for select to authenticated using (public.is_active_user());
create policy meeting_templates_write on public.meeting_templates for insert to authenticated with check (public.is_engineer_or_above());
create policy meeting_templates_update on public.meeting_templates for update to authenticated using (public.is_engineer_or_above()) with check (public.is_engineer_or_above());
create policy meeting_template_members_read on public.meeting_template_members for select to authenticated using (public.is_active_user());
create policy meeting_template_members_add on public.meeting_template_members for insert to authenticated with check (public.is_engineer_or_above());
create policy meeting_template_members_remove on public.meeting_template_members for delete to authenticated using (public.is_engineer_or_above());
create policy meetings_read on public.meetings for select to authenticated using (public.is_active_user());
create policy meetings_insert on public.meetings for insert to authenticated
  with check (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'));
create policy meetings_update on public.meetings for update to authenticated
  using (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'))
  with check (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'));
create policy meeting_attendance_read on public.meeting_attendance for select to authenticated using (public.is_active_user());
create policy meeting_attendance_write on public.meeting_attendance for insert to authenticated
  with check (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin')
              and exists (select 1 from meetings m where m.id = meeting_id and m.status = 'draft'));
create policy meeting_attendance_update on public.meeting_attendance for update to authenticated
  using (exists (select 1 from meetings m where m.id = meeting_id and m.status = 'draft')
         and public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'))
  with check (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'));
create policy meeting_attendance_remove on public.meeting_attendance for delete to authenticated
  using (exists (select 1 from meetings m where m.id = meeting_id and m.status = 'draft')
         and public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'));
create policy meeting_actions_read on public.meeting_actions for select to authenticated using (public.is_active_user());
create policy meeting_actions_insert on public.meeting_actions for insert to authenticated
  with check (public.has_role('operator', 'engineer', 'shift_manager', 'section_manager', 'admin'));
-- action changes after creation go through close_meeting_action (owner/due date edits: engineers and above)
create policy meeting_actions_update on public.meeting_actions for update to authenticated
  using (public.is_engineer_or_above()) with check (public.is_engineer_or_above());
