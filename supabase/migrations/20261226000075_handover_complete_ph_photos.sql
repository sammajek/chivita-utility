-- Shift handover: every figure is required before it can be submitted, and each pH reading carries a live photo of the
-- pH meter. The phone reads the number from the photo (OCR) and locks it; if it can't, the person types it and the photo
-- stays with the handover as the reference.

create table public.handover_photos (
  id              uuid primary key default gen_random_uuid(),
  duty_session_id uuid not null references public.duty_sessions (id),
  field           text not null check (field in ('ph_raw', 'ph_treated')),
  path            text not null,
  sha256          text not null unique,
  dhash           text,
  ocr_value       text,
  width           int,
  height          int,
  device_time     timestamptz,
  recorded_by_type text not null default 'person' check (recorded_by_type in ('person', 'logger')),
  recorded_by_id  uuid,
  recorded_at     timestamptz not null default now(),
  reading_for     timestamptz
);
create index handover_photos_session_idx on public.handover_photos (duty_session_id, field);
create trigger handover_photos_stamp before insert on public.handover_photos for each row execute function public.stamp_recorded();
alter table public.handover_photos enable row level security;
revoke all on public.handover_photos from anon;
create policy handover_photos_read on public.handover_photos for select to authenticated using (public.is_active_user());

-- registers a photo taken in the handover (the person must be on duty); a photo used before is refused
create or replace function public.add_handover_photo(p_field text, p_path text, p_sha256 text, p_dhash text, p_ocr text,
                                                     p_width int, p_height int, p_device_time timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r public.duty_sessions; v uuid;
begin
  select * into r from duty_sessions where profile_id = auth.uid() and checked_out_at is null order by checked_in_at desc limit 1;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'You are not checked in.'); end if;
  if p_field not in ('ph_raw', 'ph_treated') then return jsonb_build_object('ok', false, 'reason', 'Unknown reading.'); end if;
  if position(auth.uid()::text || '/handover/' in coalesce(p_path, '')) <> 1 then return jsonb_build_object('ok', false, 'reason', 'Bad photo path.'); end if;
  if exists (select 1 from handover_photos where sha256 = p_sha256) then
    return jsonb_build_object('ok', false, 'reason', 'This photo was used before. Take a new photo of the pH meter now.');
  end if;
  insert into handover_photos (duty_session_id, field, path, sha256, dhash, ocr_value, width, height, device_time, reading_for)
  values (r.id, p_field, p_path, p_sha256, p_dhash, nullif(trim(p_ocr), ''), p_width, p_height, p_device_time, now())
  returning id into v;
  return jsonb_build_object('ok', true, 'id', v);
end;
$$;
revoke execute on function public.add_handover_photo(text, text, text, text, text, int, int, timestamptz) from public, anon;

-- all figures present and sensible; pH photos taken in this duty session; an OCR-read value cannot be changed
create or replace function public.handover_problems(p_content jsonb, p_session uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare out text[] := '{}'; g record; it jsonb; f text; v numeric; ph record; txt text;
  num_or_null text;
begin
  for g in select key, value from jsonb_each(coalesce(p_content -> 'groups', '{}'::jsonb)) loop
    if jsonb_array_length(coalesce(g.value -> 'items', '[]'::jsonb)) > 0 then
      if exists (select 1 from jsonb_array_elements(g.value -> 'items') i where coalesce(i ->> 'status', '') = '') then
        out := out || format('%s: tick a status for every machine', g.key);
      end if;
      if exists (select 1 from jsonb_array_elements(g.value -> 'items') i where i ->> 'status' = 'fault')
         and coalesce(trim(g.value ->> 'note'), '') = '' then
        out := out || format('%s: describe the maintenance / fault', g.key);
      end if;
    elsif coalesce(trim(g.value ->> 'running'), '') || coalesce(trim(g.value ->> 'standby'), '') || coalesce(trim(g.value ->> 'faults'), '') = '' then
      out := out || format('%s: fill in Running / Standby / Faults', g.key);
    end if;
  end loop;
  if jsonb_array_length(coalesce(p_content #> '{wtp,items}', '[]'::jsonb)) > 0
     and exists (select 1 from jsonb_array_elements(p_content #> '{wtp,items}') i where coalesce(i ->> 'status', '') = '') then
    out := out || 'Water treatment: tick a status for every machine'::text;
  end if;
  if coalesce(trim(p_content ->> 'fuel'), '') = '' then out := out || 'Fuel usage'::text; end if;
  if coalesce(trim(p_content ->> 'caustic'), '') = '' then out := out || 'Caustic mixing'::text; end if;
  foreach f in array array['raw_count', 'treated_count'] loop
    txt := trim(coalesce(p_content #>> array['wtp', f], ''));
    if txt !~ '^\d{1,2}$' then out := out || format('wtp %s (a whole number)', f); end if;
  end loop;
  foreach f in array array['raw_level', 'treated_level'] loop
    txt := trim(replace(coalesce(p_content #>> array['wtp', f], ''), '%', ''));
    if txt !~ '^\d+(\.\d+)?$' or txt::numeric > 100 then out := out || format('wtp %s (0–100 %%)', f); end if;
  end loop;
  foreach f in array array['ph_raw', 'ph_treated'] loop
    txt := trim(coalesce(p_content #>> array['wtp', f], ''));
    if txt !~ '^\d{1,2}(\.\d{1,2})?$' or txt::numeric <= 0 or txt::numeric > 14 then
      out := out || format('%s (0–14)', f);
    end if;
    select * into ph from handover_photos where id::text = coalesce(p_content #>> array['wtp', f || '_photo'], '') and duty_session_id = p_session and field = f;
    if ph.id is null then
      out := out || format('%s: photo of the pH meter', f);
    elsif p_content #>> array['wtp', f || '_source'] = 'ocr' and ph.ocr_value is distinct from txt then
      out := out || format('%s: the value read from the photo (%s) cannot be changed', f, ph.ocr_value);
    end if;
  end loop;
  return out;
end;
$$;
revoke execute on function public.handover_problems(jsonb, uuid) from public, anon;

create or replace function public.submit_handover(p_content jsonb, p_footnote text, p_summary text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare r public.duty_sessions; h uuid; n_open int; items jsonb; unanswered int; v_areas public.area_code[]; v_team uuid[]; who text; probs text[];
begin
  select * into r from duty_sessions where profile_id = auth.uid() and checked_out_at is null order by checked_in_at desc limit 1;
  if r.id is null then raise exception 'You are not checked in.' using errcode = 'P0001'; end if;
  select p.full_name into who from handovers x join profiles p on p.id = x.recorded_by_id
   where x.shift_date = r.shift_date and x.shift = r.shift and not x.is_demo;
  if who is not null then
    raise exception 'The handover for this shift was already written by %. Add a note to it or check out.', who using errcode = 'P0001';
  end if;
  probs := public.handover_problems(p_content, r.id);
  if cardinality(probs) > 0 then
    raise exception 'Complete the handover first: %.', array_to_string(probs, '; ') using errcode = 'P0001';
  end if;
  items := coalesce((select value from app_settings where key = 'handover_checklist'), '[]'::jsonb);
  select count(*) into unanswered from jsonb_array_elements_text(items) i
   where coalesce(p_content #>> array['checklist', i, 'answer'], '') not in ('yes', 'no', 'na');
  if unanswered > 0 then raise exception 'Answer every checklist item (% left).', unanswered using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements_text(items) i
              where p_content #>> array['checklist', i, 'answer'] = 'no'
                and coalesce(length(trim(p_content #>> array['checklist', i, 'note'])), 0) < 3) then
    raise exception 'Add a note for every checklist item answered "No".' using errcode = 'P0001';
  end if;
  select array_agg(distinct a order by a), array_agg(distinct s.profile_id)
    into v_areas, v_team
    from duty_sessions s cross join unnest(s.areas) a
   where s.shift_date = r.shift_date and s.shift = r.shift and not s.is_demo;
  select count(*) into n_open from flags where resolved_at is null and (area is null or area = any (v_areas));
  insert into handovers (duty_session_id, shift_date, shift, areas, on_duty, content, footnote, open_flags, recorded_by_type, reading_for)
  values (r.id, r.shift_date, r.shift, v_areas, v_team, p_content, nullif(trim(p_footnote), ''), n_open, 'person', now())
  returning id into h;
  update flags set resolved_at = now(), resolution_note = 'Handover written'
   where ref_key = 'handover-missing:' || r.shift_date || ':' || r.shift and resolved_at is null;
  perform public.check_out(trim('Handover report submitted. ' || coalesce(p_summary, '')));
  return h;
end;
$$;
revoke execute on function public.submit_handover(jsonb, text, text) from public, anon;
