"use server";

import { createClient } from "@/lib/supabase/server";

export type FinishState = { ok?: string; error?: string };

export async function finishPointCheck(_p: FinishState, f: FormData): Promise<FinishState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_point_check", {
    p_session: String(f.get("session")), p_result: String(f.get("result") ?? ""), p_note: String(f.get("note") ?? ""),
  } as never);
  if (error) return { error: error.message };
  // no revalidation: re-rendering this page would try to open a new check without the label code
  return { ok: "Check recorded. You can now tick the PM for this job on the Preventive Maintenance page." };
}
