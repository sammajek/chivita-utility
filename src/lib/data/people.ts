import { createClient } from "@/lib/supabase/server";

export interface Person { id: string; full_name: string; role: string; areas: string[] }

/** Active users who can be given work (everyone except viewers), by name. */
export async function loadPeople(): Promise<Person[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, role, areas").eq("active", true).neq("role", "viewer").order("full_name");
  return (data ?? []) as Person[];
}
