"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type State = { ok?: string; error?: string };
const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

export async function createAdhoc(_p: State, f: FormData): Promise<State> {
  const title = t(f, "title"), assigned_to = t(f, "assigned_to"), due_date = t(f, "due_date");
  if (!title || !assigned_to || !due_date) return { error: "Fill in the task, who does it and the due date." };
  const supabase = await createClient();
  const { error } = await supabase.from("adhoc_tasks").insert({
    title, assigned_to, due_date, details: t(f, "details"), asset_id: t(f, "asset_id"), area: t(f, "area"), priority: t(f, "priority") ?? "normal", recorded_by_type: "person",
  } as never);
  if (error) return { error: error.message };
  revalidatePath("/pm/adhoc");
  return { ok: "Task created and assigned. The person is notified in their Inbox." };
}

export async function completeAdhoc(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_adhoc_task", { p_id: String(f.get("id")), p_result: String(f.get("result") ?? ""), p_note: String(f.get("note") ?? "") } as never);
  if (error) return { error: error.message };
  revalidatePath("/pm/adhoc");
  return { ok: "Task completed. Add photos of the work below if you have them." };
}

export async function changeAdhoc(_p: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_adhoc_task", {
    p_id: String(f.get("id")), p_assignee: t(f, "assigned_to"), p_due: t(f, "due_date"), p_cancel_reason: t(f, "cancel_reason"),
  } as never);
  if (error) return { error: error.message };
  revalidatePath("/pm/adhoc");
  return { ok: "Saved." };
}
