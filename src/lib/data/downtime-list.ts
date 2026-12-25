import { createClient } from "@/lib/supabase/server";
import { resolvePeriod, type Period } from "@/lib/period";
import { addDays, lagosDate, lagosInstant } from "@/lib/time";

export interface DowntimeRow {
  id: string; event_no: string; start_at: string; end_at: string | null; override_hours: number | null; shift: string;
  downtime_type: string; failure_category: string; failure_mode: string; issue_description: string | null; immediate_action: string | null;
  status: string; rca_required: boolean; rca_reason: string | null; followup_stage: string | null; is_demo: boolean;
  asset: { code: string; name: string; area: string } | null; rcas: { id: string; rca_no: string }[];
}

export type DowntimeSearch = { period?: string; from?: string; to?: string; days?: string; open?: string; area?: string; type?: string; q?: string };

/** Downtime events for the log and its CSV: in the period (by start), or every open event; optional area / type / text filters. */
export async function loadDowntimeList(sp: DowntimeSearch): Promise<{ period: Period; rows: DowntimeRow[]; truncated: boolean }> {
  const period = resolvePeriod(sp, lagosDate(new Date()), "last_90_days");
  const supabase = await createClient();
  const LIMIT = 2000;
  let q = supabase
    .from("downtime_events")
    .select("id, event_no, start_at, end_at, override_hours, shift, downtime_type, failure_category, failure_mode, issue_description, immediate_action, status, rca_required, rca_reason, followup_stage, is_demo, asset:assets!inner(code, name, area), rcas(id, rca_no)")
    .is("voided_at", null)
    .order("start_at", { ascending: false })
    .limit(LIMIT + 1);
  if (sp.open) q = q.neq("status", "Closed");
  else q = q.gte("start_at", lagosInstant(period.from, 0).toISOString()).lt("start_at", lagosInstant(addDays(period.to, 1), 0).toISOString());
  if (sp.area === "U1" || sp.area === "U2") q = q.eq("asset.area", sp.area);
  if (sp.type) q = q.eq("downtime_type", sp.type);
  const { data } = await q;
  let rows = (data ?? []) as unknown as DowntimeRow[];
  const truncated = rows.length > LIMIT;
  rows = rows.slice(0, LIMIT);
  const text = sp.q?.trim().toLowerCase();
  if (text) rows = rows.filter((r) => [r.event_no, r.asset?.code, r.asset?.name, r.failure_mode, r.failure_category, r.issue_description].some((v) => v?.toLowerCase().includes(text)));
  return { period, rows, truncated };
}
