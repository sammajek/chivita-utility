import Link from "next/link";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatLagos, lagosDate, lagosInstant, SHIFT_LABELS, shiftAt } from "@/lib/time";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import { DemoBadge } from "@/components/StatusBadge";
import { CheckInForm, VerifyPresenceForm } from "./DutyForms";
import { QrScanner } from "@/components/QrScanner";
import { PreviousHandover } from "../handover/PreviousHandover";

export const dynamic = "force-dynamic";

interface Session {
  id: string;
  profile_id: string;
  shift_date: string;
  shift: "day" | "night";
  areas: string[];
  checked_in_at: string;
  checked_out_at: string | null;
  handover_note: string | null;
  open_flags_at_checkout: number | null;
  is_demo: boolean;
  presence_verified_at: string | null;
  presence_area: string | null;
  profile: { full_name: string; role: Role } | null;
}

export default async function DutyPage({ searchParams }: { searchParams: Promise<{ room?: string; code?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  const cur = shiftAt(new Date());
  const [{ data: sessions }, { count: openFlags }, { data: officeTeam }, { data: hours }] = await Promise.all([
    supabase
      .from("duty_sessions")
      .select("id, profile_id, shift_date, shift, areas, checked_in_at, checked_out_at, handover_note, open_flags_at_checkout, is_demo, presence_verified_at, presence_area, profile:profiles(full_name, role)")
      .order("checked_in_at", { ascending: false })
      .limit(30),
    supabase.from("flags").select("id", { count: "exact", head: true }).is("resolved_at", null),
    supabase.from("profiles").select("id, full_name, role, areas").eq("active", true).eq("work_pattern", "office").order("full_name"),
    supabase.from("app_settings").select("key, value").in("key", ["office_start_hour", "office_end_hour", "duty_manual_checkin"]),
  ]);
  const hourOf = (k: string, d: number) => Number((hours ?? []).find((h) => h.key === k)?.value ?? d);
  const [oStart, oEnd] = [hourOf("office_start_hour", 8), hourOf("office_end_hour", 17)];
  const officeLabel = `Mon–Fri ${String(oStart).padStart(2, "0")}:00–${String(oEnd).padStart(2, "0")}:00`;
  const lagosNow = new Date(new Date().getTime() + 3600e3); // Lagos is UTC+1, no daylight saving
  const officeOpen = lagosNow.getUTCDay() >= 1 && lagosNow.getUTCDay() <= 5 && lagosNow.getUTCHours() >= oStart && lagosNow.getUTCHours() < oEnd;
  const manualOn = (hours ?? []).find((h) => h.key === "duty_manual_checkin")?.value === "1";
  const today = lagosDate(new Date());
  // QR check-in applies in an area once its check-in labels are issued; until then the normal check-in is used there
  const { data: locs } = await supabase.from("duty_locations").select("area").eq("active", true).not("code_issued_at", "is", null);
  const labelAreas = new Set(((locs ?? []) as { area: string }[]).map((l) => l.area));
  const myLabelled = profile.areas.filter((a) => labelAreas.has(a));
  const noLabelsYet = myLabelled.length === 0;
  const { data: scanData } = await supabase.from("duty_scans").select("profile_id, purpose, scanned_at, gps_status, location:duty_locations(name)")
    .in("purpose", ["check_in", "check_out"]).gte("scanned_at", lagosInstant(today, 0).toISOString()).order("scanned_at");
  const scans = (scanData ?? []) as unknown as { profile_id: string; purpose: string; scanned_at: string; gps_status: string; location: { name: string } | null }[];
  const officeDay = (id: string) => {
    const mine = scans.filter((x) => x.profile_id === id);
    const arrived = mine.find((x) => x.purpose === "check_in");
    const lastOut = mine.filter((x) => x.purpose === "check_out").at(-1);
    return { arrived, left: lastOut };
  };
  const team = (officeTeam ?? []) as { id: string; full_name: string; role: keyof typeof ROLE_LABELS; areas: string[] }[];
  const list = (sessions ?? []) as unknown as Session[];
  const mine = list.find((s) => s.profile_id === profile.id && !s.checked_out_at);
  const onNow = list.filter((s) => !s.checked_out_at && s.shift_date === cur.shiftDate && s.shift === cur.shift);
  const handovers = list.filter((s) => s.handover_note).slice(0, 10);
  const canCheckIn = can(profile, "enter_records") && profile.active;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">On Duty</h1>
        <p className="page-sub">Current shift: {SHIFT_LABELS[cur.shift]}, {cur.shiftDate} · <Link href="/handover" className="text-brand">Handover Notes</Link> · <Link href="/duty/locations" className="text-brand">Check-In Locations &amp; Attendance</Link> · <Link href="/duty/rotation" className="text-brand">Work Rotation</Link></p>
      </div>

      {canCheckIn && (sp.room === "U1" || sp.room === "U2") && sp.code && <VerifyPresenceForm room={sp.room} code={sp.code} />}

      {canCheckIn && (
        <section className="card space-y-3">
          {mine ? (
            <>
              <p>
                You checked in at <b>{formatLagos(mine.checked_in_at)}</b> for{" "}
                {mine.areas.map((a) => (a === "U1" ? "Utility 1" : "Utility 2")).join(" & ")}.
              </p>
              <PreviousHandover profileId={profile.id} />
              <p className="text-sm text-gray-600">At the end of the shift, one person on duty writes the shift handover report (equipment, fuel, water treatment plant, checklist); the others check out “covered” by it.</p>
              <div className="flex flex-wrap gap-2">
                <Link href="/handover/new" className="btn-primary">Shift Handover &amp; Check Out</Link>
                <Link href="/flags" className="btn-secondary">Review Open Flags ({openFlags ?? 0})</Link>
              </div>
            </>
          ) : profile.work_pattern === "office" ? (
            <>
              {(() => { const o = officeDay(profile.id); return o.arrived
                ? <p className="font-semibold text-ok">✓ Arrived today at {formatLagos(o.arrived.scanned_at).slice(-5)} ({o.arrived.location?.name}){o.left ? ` · left at ${formatLagos(o.left.scanned_at).slice(-5)}` : ""}</p>
                : <p className="font-semibold text-warn">You have not checked in today.</p>; })()}
              {noLabelsYet ? (
                <p className="text-sm text-gray-600">You work office hours ({officeLabel}). Arrival and leaving scans start once the check-in QR labels are put up in your area. Covering a shift now? Use the check-in below.</p>
              ) : (
                <>
                  <p className="text-sm text-gray-600">You work office hours ({officeLabel}). Tap the button when you arrive and again when you leave, and point the camera at the check-in QR label.</p>
                  <QrScanner label={officeDay(profile.id).arrived ? "Scan to Check Out (Leaving)" : "I'm On Duty"} />
                </>
              )}
            </>
          ) : noLabelsYet ? null : (
            <>
              <p className="text-sm text-gray-600">Tap the button at the start of your shift and point the camera at the check-in QR label at your location. It records the server time and checks your position. If nobody checks in within 30 minutes of shift start, the section manager is alerted.</p>
              <QrScanner />
            </>
          )}
          {!mine && noLabelsYet && (
            <div className="space-y-2">
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-warn">Check-in QR labels are not up in your area yet, so check in here for now. Once the labels are put up, the button opens the camera to scan them instead.{can(profile, "shift_manager_tasks") && <> <Link href="/duty/locations" className="font-semibold underline">Set Up &amp; Print Labels</Link></>}</p>
              <CheckInForm defaultAreas={profile.areas} />
            </div>
          )}
          {!mine && manualOn && !noLabelsYet && (
            <details className="rounded-lg border border-amber-300 bg-amber-50 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-warn">Emergency Check-In (QR Labels Unavailable)</summary>
              <p className="my-2 text-xs text-gray-600">Turned on by an admin while labels are damaged or missing. Turn it off in Admin → Settings (duty_manual_checkin = 0) once labels are back.</p>
              <CheckInForm defaultAreas={profile.areas} />
            </details>
          )}
        </section>
      )}

      <section>
        <h2 className="mb-2 font-semibold">On Duty Now</h2>
        {onNow.length === 0 ? (
          <p className="card text-sm text-gray-500">Nobody has checked in for this shift yet.</p>
        ) : (
          <ul className="space-y-2">
            {onNow.map((s) => (
              <li key={s.id} className="card flex justify-between text-sm">
                <span><b>{s.profile?.full_name}</b> · {s.profile ? ROLE_LABELS[s.profile.role] : ""}</span>
                <span className="flex items-center gap-2 text-gray-500">{s.areas.join(" + ")} since {formatLagos(s.checked_in_at).slice(-5)}
                  {s.presence_verified_at
                    ? <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-ok" title={`Scanned a ${s.presence_area} site QR code at ${formatLagos(s.presence_verified_at)}`}>✓ Verified on Site</span>
                    : <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">not verified</span>}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {team.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Office Hours Team ({officeLabel})</h2>
          <p className="mb-2 text-xs text-gray-500">{officeOpen ? "Office hours now: reach them for maintenance and management matters." : "Outside office hours now: contact the people on shift above."}</p>
          <ul className="space-y-2">
            {team.map((t) => (
              <li key={t.id} className="card flex justify-between text-sm">
                <span><b>{t.full_name}</b> · {ROLE_LABELS[t.role]}</span>
                {(() => { const o = officeDay(t.id); return o.arrived
                  ? <span className="flex items-center gap-2 text-gray-500">in {formatLagos(o.arrived.scanned_at).slice(-5)}{o.left ? ` · out ${formatLagos(o.left.scanned_at).slice(-5)}` : ""}
                      <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${o.arrived.gps_status === "inside" ? "bg-green-100 text-ok" : "bg-amber-100 text-warn"}`}>{o.arrived.gps_status === "inside" ? "✓ on site" : "check scan"}</span></span>
                  : <span className="text-gray-500">{t.areas.join(" + ")} · not scanned in today</span>; })()}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-semibold">Recent Handovers</h2>
        <ul className="space-y-2">
          {handovers.map((s) => (
            <li key={s.id} className="card text-sm">
              <div className="flex justify-between gap-2 text-xs text-gray-500">
                <span>{s.profile?.full_name} · {SHIFT_LABELS[s.shift]} {s.shift_date} {s.is_demo && <DemoBadge />}</span>
                <span>{s.checked_out_at ? formatLagos(s.checked_out_at) : ""} · {s.open_flags_at_checkout ?? 0} open flags</span>
              </div>
              <p className="mt-1 whitespace-pre-line">{s.handover_note}</p>
            </li>
          ))}
          {handovers.length === 0 && <li className="card text-sm text-gray-500">No handovers yet.</li>}
        </ul>
      </section>
    </div>
  );
}
