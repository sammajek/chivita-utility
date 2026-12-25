"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type State = { ok?: string; error?: string };
const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

/** Create or edit a meeting template and its members. */
export async function saveTemplate(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const title = t(f, "title");
  if (!title || title.length < 3) return { error: "Give the meeting a title." };
  const row = {
    title, frequency: t(f, "frequency") ?? "daily", area: t(f, "area"), venue: t(f, "venue"),
    usual_time: t(f, "usual_time"), agenda: t(f, "agenda"), chair_id: t(f, "chair_id"), active: f.get("active") !== null ? f.get("active") === "on" : true,
  };
  const id = t(f, "id");
  let tid = id;
  if (id) {
    const { error } = await supabase.from("meeting_templates").update(row as never).eq("id", id);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await supabase.from("meeting_templates").insert(row as never).select("id").single();
    if (error) return { error: error.message };
    tid = (data as { id: string }).id;
  }
  const members = f.getAll("member").map(String);
  const { data: cur } = await supabase.from("meeting_template_members").select("profile_id").eq("template_id", tid!);
  const have = new Set(((cur ?? []) as { profile_id: string }[]).map((r) => r.profile_id));
  const add = members.filter((m) => !have.has(m)).map((profile_id) => ({ template_id: tid, profile_id }));
  const del = [...have].filter((m) => !members.includes(m));
  if (add.length) { const { error } = await supabase.from("meeting_template_members").insert(add as never); if (error) return { error: error.message }; }
  if (del.length) { const { error } = await supabase.from("meeting_template_members").delete().eq("template_id", tid!).in("profile_id", del); if (error) return { error: error.message }; }
  revalidatePath("/meetings");
  return { ok: id ? "Template saved." : "Template created. Use “Start” on the Meetings page to hold it." };
}

export async function startMeeting(f: FormData) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_meeting", { p_template: String(f.get("template_id")), p_date: t(f, "date") } as never);
  if (error) redirect(`/meetings?error=${encodeURIComponent(error.message)}`);
  redirect(`/meetings/${data as string}`);
}

/** Ad-hoc meeting without a template. */
export async function newMeeting(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const title = t(f, "title");
  if (!title) return { error: "Give the meeting a title." };
  const { data, error } = await supabase.from("meetings").insert({ title, meeting_date: t(f, "date"), venue: t(f, "venue"), recorded_by_type: "person" } as never).select("id").single();
  if (error) return { error: error.message };
  redirect(`/meetings/${(data as { id: string }).id}`);
}

/** Save minutes, guests and attendance (draft). Finalise when asked. */
export async function saveMeeting(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const id = String(f.get("id"));
  const finalise = f.get("finalise") === "1";
  const { error } = await supabase.from("meetings").update({
    title: t(f, "title"), venue: t(f, "venue"), start_time: t(f, "start_time"), chair_id: t(f, "chair_id"),
    agenda: t(f, "agenda"), minutes: t(f, "minutes"), guests: t(f, "guests"),
  } as never).eq("id", id);
  if (error) return { error: error.message };
  // attendance: one select per person (present / apology / absent); people can be added
  const people = f.getAll("person").map(String);
  for (const pid of people) {
    const status = String(f.get(`att_${pid}`) ?? "absent");
    const { error: e } = await supabase.from("meeting_attendance").upsert({ meeting_id: id, profile_id: pid, status, marked_at: new Date().toISOString() } as never, { onConflict: "meeting_id,profile_id" });
    if (e) return { error: e.message };
  }
  const extra = t(f, "add_person");
  if (extra) await supabase.from("meeting_attendance").upsert({ meeting_id: id, profile_id: extra, status: "present", marked_at: new Date().toISOString() } as never, { onConflict: "meeting_id,profile_id" });
  if (finalise) {
    const { error: e } = await supabase.from("meetings").update({ status: "final" } as never).eq("id", id);
    if (e) return { error: e.message };
  }
  revalidatePath(`/meetings/${id}`);
  return { ok: finalise ? "Minutes finalised and locked." : "Saved." };
}

export async function reopenMeeting(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_meeting", { p_id: String(f.get("id")), p_reason: String(f.get("reason") ?? "") } as never);
  if (error) return { error: error.message };
  revalidatePath(`/meetings/${String(f.get("id"))}`);
  return { ok: "Reopened for changes." };
}

export async function addAction(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const description = t(f, "description"), owner_id = t(f, "owner_id"), due_date = t(f, "due_date");
  if (!description || !owner_id || !due_date) return { error: "Fill in the action, the responsible person and the date of closure." };
  const { error } = await supabase.from("meeting_actions").insert({ meeting_id: String(f.get("meeting_id")), description, owner_id, due_date, priority: t(f, "priority") ?? "normal", recorded_by_type: "person" } as never);
  if (error) return { error: error.message };
  revalidatePath(`/meetings/${String(f.get("meeting_id"))}`);
  revalidatePath("/meetings/actions");
  return { ok: "Action added. The responsible person is notified in their Inbox." };
}

export async function closeAction(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_meeting_action", { p_id: String(f.get("id")), p_status: String(f.get("status") ?? "done"), p_note: String(f.get("note") ?? "") } as never);
  if (error) return { error: error.message };
  revalidatePath("/meetings/actions");
  if (f.get("meeting_id")) revalidatePath(`/meetings/${String(f.get("meeting_id"))}`);
  return { ok: "Action updated." };
}

export async function moveAction(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.from("meeting_actions").update({ owner_id: t(f, "owner_id"), due_date: t(f, "due_date") } as never).eq("id", String(f.get("id")));
  if (error) return { error: error.message };
  revalidatePath("/meetings/actions");
  return { ok: "Saved." };
}
