import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadDowntimeList } from "@/lib/data/downtime-list";
import { hoursInPeriod } from "@/lib/kpi";
import { csvResponse } from "@/lib/csv";
import { formatLagos } from "@/lib/time";

/** CSV of the downtime log with the same filters as the page (opens in Excel). */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in first.", { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const { period, rows } = await loadDowntimeList(sp);
  return csvResponse(`downtime_${sp.open ? "open" : `${period.from}_${period.to}`}.csv`,
    ["Event", "Start (Lagos)", "End (Lagos)", "Shift", "Area", "Equipment code", "Equipment", "Downtime type", "Failure category", "Failure mode",
      "Issue", "Immediate action", "Hours", "Status", "Follow-up", "RCA", "Demo"],
    rows.map((e) => [e.event_no, formatLagos(e.start_at), e.end_at ? formatLagos(e.end_at) : "", e.shift, e.asset?.area, e.asset?.code, e.asset?.name,
      e.downtime_type, e.failure_category, e.failure_mode, e.issue_description, e.immediate_action,
      hoursInPeriod(e as never, new Date(0), new Date(8.64e15)).toFixed(2), e.status, e.followup_stage ?? "",
      e.rcas[0]?.rca_no ?? (e.rca_required ? "required" : ""), e.is_demo ? "DEMO" : ""]));
}
