"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type State = { ok?: string; error?: string };
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function addRotation(_prev: State, f: FormData): Promise<State> {
  const person = String(f.get("person") ?? ""), pattern = String(f.get("pattern") ?? "");
  const from = String(f.get("from") ?? ""), to = String(f.get("to") ?? "");
  if (!person) return { error: "Choose a person." };
  if (!isDate(from) || !isDate(to)) return { error: "Give the start and end dates." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_work_rotation", { p_profile: person, p_pattern: pattern, p_from: from, p_to: to, p_note: String(f.get("note") ?? "") } as never);
  if (error) return { error: error.message };
  revalidatePath("/duty/rotation"); revalidatePath("/duty");
  return { ok: "Rotation saved." };
}

export async function cancelRotation(_prev: State, f: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_work_rotation", { p_id: String(f.get("id")), p_reason: String(f.get("reason") ?? "") } as never);
  if (error) return { error: error.message };
  revalidatePath("/duty/rotation"); revalidatePath("/duty");
  return { ok: "Cancelled." };
}
