import Link from "next/link";
import { PeriodPicker } from "@/components/PeriodPicker";
import { resolvePeriod } from "@/lib/period";
import { addDays as _addDays, lagosDate as _lagosDate, lagosInstant as _lagosInstant } from "@/lib/time";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatLagos } from "@/lib/time";
import { DemoBadge } from "@/components/StatusBadge";
import { FlagActions } from "./FlagActions";

export const dynamic = "force-dynamic";

interface FlagRow {
  id: string;
  kind: string;
  severity: "info" | "warning" | "critical";
  area: string | null;
  title: string;
  detail: string | null;
  raised_at: string;
  escalation_level: number;
  acknowledged_at: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  is_demo: boolean;
}

const KIND: Record<string, string> = {
  reading_missing: "Missing Reading",
  reading_early: "Early Entry",
  out_of_spec: "Out of Spec",
  critical: "Critical Value",
  no_checkin: "No Check-in",
  downtime_open: "Downtime Open",
  rca_overdue: "RCA Overdue",
  pm_overdue: "PM Not Recorded",
  pm_followup: "PM Follow-Up",
  amc_past_due: "AMC Past Due",
  water_alert: "Water Alert",
  water_action: "Water Out of Spec",
  calibration_due: "Calibration Due",
  followup_overdue: "Further Action Overdue",
  hours_service_due: "Running-Hours Service",
  training_unconfirmed: "Training Not Confirmed",
  patrol_missed: "Patrol Round Missed",
  patrol_issue: "Patrol Issue",
  handover_missing: "Handover Not Written",
  handover_unack: "Handover Not Acknowledged",
  pm_photo_missing: "PM Photo Missing",
  pm_spot_check: "PM Spot-Checks Not Done",
  pm_early_failure: "Breakdown Soon After PM",
  hours_check: "Running-Hours Data",
  photo_reuse: "Reused Photo Refused",
  meeting_action_overdue: "Meeting Action Overdue",
  adhoc_overdue: "Ad-hoc Task Overdue",
  duty_scan_suspect: "Check-in Scan Doubtful",
  duty_not_scanned: "On Duty, Not Scanned at Site",
  office_no_scan: "No Arrival Scan (Office Hours)", backup_due: "Weekly Backup Due", usage_high: "Plan Limit Nearly Reached",
};
const SEV: Record<string, string> = { critical: "border-l-crit", warning: "border-l-warn", info: "border-l-gray-300" };
const LEVEL = ["Reminder", "Escalated to on-duty engineer", "Escalated to shift manager"];

export default async function FlagsPage({ searchParams }: { searchParams: Promise<{ show?: string; period?: string; from?: string; to?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const { show } = sp;
  const per = resolvePeriod(sp, _lagosDate(new Date()), "last_30_days");
  const closed = show === "closed";
  const supabase = await createClient();
  let q = supabase
    .from("flags")
    .select("id, kind, severity, area, title, detail, raised_at, escalation_level, acknowledged_at, resolved_at, resolution_note, is_demo")
    .order("raised_at", { ascending: false })
    .limit(1000);
  q = closed
    ? q.not("resolved_at", "is", null).gte("raised_at", _lagosInstant(per.from, 0).toISOString()).lt("raised_at", _lagosInstant(_addDays(per.to, 1), 0).toISOString())
    : q.is("resolved_at", null);
  const { data } = await q;
  const flags = (data ?? []) as FlagRow[];
  const canResolve = can(profile, "engineer_tasks");

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="page-title">Flags</h1>
          <p className="page-sub">Raised automatically every 5 minutes: missing or late readings, out-of-spec values, no check-in, open downtime, overdue RCAs.</p>
        </div>
        <Link href={closed ? "/flags" : "/flags?show=closed"} className="text-sm text-brand">{closed ? "Open Flags" : "Closed Flags"}</Link>
      </div>
      {closed && <PeriodPicker preset={per.preset} from={per.from} to={per.to} today={_lagosDate(new Date())} keep={{ show: "closed" }} />}
      <ul className="space-y-2">
        {flags.map((f) => (
          <li key={f.id} className={`card border-l-4 ${SEV[f.severity]}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
              <span className="font-semibold uppercase">{KIND[f.kind] ?? f.kind}{f.area ? ` · ${f.area}` : ""} {f.is_demo && <DemoBadge />}</span>
              <span>{formatLagos(f.raised_at)}</span>
            </div>
            <div className="mt-1 font-medium">{f.title}</div>
            {f.detail && <div className="text-sm text-gray-600">{f.detail}</div>}
            <div className="mt-1 text-xs text-gray-500">
              {f.resolved_at ? `Closed: ${f.resolution_note ?? ""}` : f.acknowledged_at ? "Acknowledged" : LEVEL[f.escalation_level] ?? ""}
            </div>
            {!f.resolved_at && can(profile, "enter_records") && (
              <FlagActions id={f.id} acknowledged={!!f.acknowledged_at} canResolve={canResolve} />
            )}
          </li>
        ))}
        {flags.length === 0 && <li className="card text-sm text-gray-500">No {closed ? "closed" : "open"} flags.</li>}
      </ul>
    </div>
  );
}
