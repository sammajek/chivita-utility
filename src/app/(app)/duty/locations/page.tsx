import Link from "next/link";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatLagos, lagosDate, lagosInstant } from "@/lib/time";
import { PeriodPicker } from "@/components/PeriodPicker";
import { periodParams, resolvePeriod } from "@/lib/period";
import { IssueCode, LocationForm } from "./LocationForms";

export const dynamic = "force-dynamic";

const ST: Record<string, { t: string; c: string }> = {
  inside: { t: "✓ at location", c: "bg-green-100 text-ok" }, outside: { t: "Outside location", c: "bg-red-100 text-crit" },
  low_accuracy: { t: "GPS poor", c: "bg-amber-100 text-warn" }, no_gps: { t: "No GPS", c: "bg-amber-100 text-warn" }, no_site_position: { t: "Location position not set", c: "bg-gray-100 text-gray-600" },
};

/** Duty check-in locations: QR labels on site, GPS position and radius, and the latest scans. */
const PURPOSE: Record<string, string> = { check_in: "Arrived", check_out: "Left", presence: "Presence", shift_check_in: "Shift check-in" };

export default async function DutyLocations({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string; who?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const today = lagosDate(new Date());
  const per = resolvePeriod(sp, today, "last_7_days");
  const supabase = await createClient();
  let sq = supabase.from("duty_scans").select("id, profile_id, purpose, scanned_at, gps_status, distance_m, accuracy_m, clock_skew_s, location:duty_locations(name), person:profiles(full_name, work_pattern)")
    .gte("scanned_at", lagosInstant(per.from, 0).toISOString()).lt("scanned_at", lagosInstant(addDays(per.to, 1), 0).toISOString())
    .order("scanned_at", { ascending: false }).limit(5000);
  if (sp.who) sq = sq.eq("profile_id", sp.who);
  const [{ data: locs }, { data: scans }] = await Promise.all([
    supabase.from("duty_locations").select("id, name, area, lat, lng, radius_m, code_issued_at, active").order("area").order("name"),
    sq,
  ]);
  const { data: hrs } = await supabase.from("app_settings").select("key, value").in("key", ["office_start_hour", "office_scan_grace_min"]);
  const setting = (k: string, d: number) => Number((hrs ?? []).find((h) => h.key === k)?.value ?? d);
  const lateAfterMin = setting("office_start_hour", 8) * 60 + setting("office_scan_grace_min", 30);
  const locations = (locs ?? []) as { id: string; name: string; area: string; lat: number | null; lng: number | null; radius_m: number; code_issued_at: string | null; active: boolean }[];
  const rows = (scans ?? []) as unknown as { id: string; profile_id: string; purpose: string; scanned_at: string; gps_status: string; distance_m: number | null; accuracy_m: number | null; clock_skew_s: number | null; location: { name: string }; person: { full_name: string; work_pattern: string } }[];
  // per person: days checked in, late office arrivals, doubtful scans
  const minOfDay = (iso: string) => { const t = formatLagos(iso).slice(-5); return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); };
  const summary = [...rows.reduce((m, r) => {
    const x = m.get(r.profile_id) ?? { name: r.person.full_name, officeDays: new Set<string>(), shiftDays: new Set<string>(), days: new Set<string>(), late: 0, doubtful: 0, scans: 0 };
    x.scans++;
    if (r.gps_status !== "inside" && r.gps_status !== "no_site_position") x.doubtful++;
    if (r.purpose === "check_in" || r.purpose === "shift_check_in") {
      const day = lagosDate(new Date(r.scanned_at));
      if (!x.days.has(day)) { x.days.add(day); if (r.purpose === "check_in" && minOfDay(r.scanned_at) > lateAfterMin) x.late++; }
      (r.purpose === "check_in" ? x.officeDays : x.shiftDays).add(day);
    }
    return m.set(r.profile_id, x);
  }, new Map<string, { name: string; officeDays: Set<string>; shiftDays: Set<string>; days: Set<string>; late: number; doubtful: number; scans: number }>()).entries()]
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const exportQs = new URLSearchParams({ ...periodParams(per), ...(sp.who ? { who: sp.who } : {}) });
  const isAdmin = can(profile, "manager_tasks");
  const canIssue = can(profile, "shift_manager_tasks");

  return (
    <div className="space-y-4">
      <div>
        <p className="no-print text-sm"><Link href="/duty" className="text-brand">← On Duty</Link></p>
        <h1 className="page-title">Check-In Locations &amp; Attendance</h1>
        <p className="page-sub">Staff check in by scanning the QR label fixed at their location. Scanning one records who, where and when, with the phone’s GPS position.</p>
      </div>
      {isAdmin && (
        <section className={`card text-sm ${locations.some((l) => l.code_issued_at) ? "" : "border-brand"}`}>
          <h2 className="section-title mb-2">How to Set Up and Print Check-In Labels</h2>
          <ol className="list-decimal space-y-1 pl-5 text-gray-700">
            <li><b>Add a location</b> (form below): stand at the spot, e.g. the Utility 1 control room, and tap “Use my current position”.</li>
            <li>On the location’s card, tap <b>Issue Code &amp; Print Label</b>, then <b>Print Label</b>. The label is shown only once, so print it straight away (or keep it on a screen).</li>
            <li>Fix the label at the location. From then on, QR check-in is required in that area: staff tap <b>I’m On Duty</b> and scan it.</li>
          </ol>
          {locations.length === 0 && <p className="mt-2 font-medium text-warn">No locations yet: start with step 1 below.</p>}
        </section>
      )}
      <details className="no-print card text-sm">
        <summary className="cursor-pointer font-semibold">How Forging Is Caught</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-700">
          <li>The time is the server’s, not the phone’s; a phone clock that was changed is noted.</li>
          <li>Each scan carries the phone’s GPS position: a photo of the label scanned elsewhere shows as <b>Outside location</b> and raises a flag.</li>
          <li>Scans without GPS or with poor accuracy are flagged too, so turning location off does not hide it.</li>
          <li>Shift workers whose scan was not at the location get a “not scanned at site” flag after 60 minutes; office-hours staff without an arrival scan 30 minutes after office start are flagged.</li>
          <li>Issue a new code at any time; old printouts (or photos of them) stop working.</li>
          <li>Limit: a fake-GPS app can fool the position. Reissuing codes, spot checks and the scan log make repeated abuse visible.</li>
        </ul>
      </details>

      {locations.map((l) => (
        <section key={l.id} className={`no-print card space-y-2 ${l.active ? "" : "opacity-60"}`}>
          <div className="flex flex-wrap justify-between gap-2 text-sm"><b>{l.name}</b>
            <span className="text-gray-500">{l.area} · Radius {l.radius_m} m · {l.lat !== null ? `${l.lat.toFixed(5)}, ${l.lng?.toFixed(5)}` : <span className="text-warn">Position Not Set</span>} · {l.code_issued_at ? `Label Issued ${formatLagos(l.code_issued_at)}` : <span className="text-warn">No Label Yet</span>}</span></div>
          {isAdmin && <details><summary className="cursor-pointer text-sm text-gray-500">Edit</summary><div className="mt-2"><LocationForm loc={l} /></div></details>}
          {canIssue && l.active && <IssueCode id={l.id} issued={!!l.code_issued_at} />}
        </section>
      ))}
      {isAdmin && (
        <details className="no-print card" open={locations.length === 0}>
          <summary className="cursor-pointer font-semibold">Step 1 · Add a Location</summary>
          <div className="mt-3"><LocationForm /></div>
          <p className="mt-2 text-xs text-gray-500">Stand at the spot with your phone and tap “Use my current position”. A radius of 50–150 m suits most areas (GPS is less precise indoors).</p>
        </details>
      )}

      <PeriodPicker preset={per.preset} from={per.from} to={per.to} today={today} keep={{ who: sp.who }} />
      <section className="card">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Attendance · {per.label}</h2>
          <span className="flex gap-2">{sp.who && <Link href={`/duty/locations?${new URLSearchParams(periodParams(per))}`} className="btn-secondary btn-sm">Everyone</Link>}
            <a href={`/duty/locations/csv?${exportQs}`} className="btn-secondary btn-sm">Download CSV (Excel)</a></span>
        </div>
        {summary.length === 0 ? <p className="text-sm text-gray-500">No scans in this period.</p> : (
          <div className="table-wrap">
            <table className="data-table text-sm">
              <thead><tr><th>Person</th><th>Pattern (Days)</th><th className="num">Days Checked In</th><th className="num">Late Arrivals</th><th className="num">Doubtful Scans</th><th className="num">All Scans</th></tr></thead>
              <tbody>{summary.map(([id, x]) => (
                <tr key={id}>
                  <td><Link href={`/duty/locations?${new URLSearchParams({ ...periodParams(per), who: id })}`} className="text-brand">{x.name}</Link></td>
                  <td>{[x.officeDays.size ? `Office Hours (${x.officeDays.size})` : "", x.shiftDays.size ? `Shift (${x.shiftDays.size})` : ""].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="num">{x.days.size}</td>
                  <td className={`num ${x.late ? "text-warn" : ""}`}>{x.officeDays.size ? x.late : "–"}</td>
                  <td className={`num ${x.doubtful ? "text-crit" : ""}`}>{x.doubtful}</td>
                  <td className="num">{x.scans}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-gray-500">Late arrival = office-hours arrival scan after {String(Math.floor(lateAfterMin / 60)).padStart(2, "0")}:{String(lateAfterMin % 60).padStart(2, "0")}. Shift check-ins are tracked by the “nobody checked in” flag.</p>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Scans ({rows.length})</h2>
        {rows.length === 0 ? <p className="text-sm text-gray-500">No scans in this period.</p> : (
          <div className="table-wrap">
            <table className="data-table text-sm">
              <thead><tr><th>Time (Server)</th><th>Person</th><th>Scan</th><th>Location</th><th>GPS Check</th><th className="num">Distance</th><th className="num">GPS Accuracy</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{formatLagos(r.scanned_at)}{r.clock_skew_s !== null && Math.abs(r.clock_skew_s) > 600 ? <span className="ml-1 text-xs text-warn">phone clock {Math.round(r.clock_skew_s / 60)} min off</span> : null}</td>
                  <td>{r.person.full_name}</td><td>{PURPOSE[r.purpose] ?? r.purpose}</td><td>{r.location.name}</td>
                  <td><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${ST[r.gps_status]?.c}`}>{ST[r.gps_status]?.t ?? r.gps_status}</span></td>
                  <td className="num">{r.distance_m !== null ? `${Math.round(r.distance_m)} m` : "–"}</td>
                  <td className="num">{r.accuracy_m !== null ? `±${Math.round(r.accuracy_m)} m` : "–"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
