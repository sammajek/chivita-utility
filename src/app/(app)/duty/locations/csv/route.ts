import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { csvResponse } from "@/lib/csv";
import { resolvePeriod } from "@/lib/period";
import { addDays, formatLagos, lagosDate, lagosInstant } from "@/lib/time";

/** CSV of check-in scans (attendance) for the chosen period and person. */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in first.", { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const per = resolvePeriod(sp, lagosDate(new Date()), "last_7_days");
  let q = supabase.from("duty_scans").select("scanned_at, purpose, gps_status, distance_m, accuracy_m, clock_skew_s, location:duty_locations(name, area), person:profiles(full_name, work_pattern)")
    .gte("scanned_at", lagosInstant(per.from, 0).toISOString()).lt("scanned_at", lagosInstant(addDays(per.to, 1), 0).toISOString()).order("scanned_at").limit(20000);
  if (sp.who) q = q.eq("profile_id", sp.who);
  const { data } = await q;
  const rows = (data ?? []) as unknown as { scanned_at: string; purpose: string; gps_status: string; distance_m: number | null; accuracy_m: number | null; clock_skew_s: number | null; location: { name: string; area: string }; person: { full_name: string; work_pattern: string } }[];
  return csvResponse(`attendance_${per.from}_${per.to}.csv`,
    ["Time (Lagos, server)", "Person", "Work pattern", "Scan", "Location", "Area", "GPS check", "Distance (m)", "GPS accuracy (m)", "Phone clock off (min)"],
    rows.map((r) => [formatLagos(r.scanned_at), r.person.full_name, r.person.work_pattern, r.purpose, r.location.name, r.location.area, r.gps_status,
      r.distance_m === null ? "" : Math.round(r.distance_m), r.accuracy_m === null ? "" : Math.round(r.accuracy_m),
      r.clock_skew_s === null ? "" : Math.round(r.clock_skew_s / 60)]));
}
