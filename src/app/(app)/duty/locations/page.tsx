import Link from "next/link";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatLagos } from "@/lib/time";
import { IssueCode, LocationForm } from "./LocationForms";

export const dynamic = "force-dynamic";

const ST: Record<string, { t: string; c: string }> = {
  inside: { t: "✓ at location", c: "bg-green-100 text-ok" }, outside: { t: "Outside location", c: "bg-red-100 text-crit" },
  low_accuracy: { t: "GPS poor", c: "bg-amber-100 text-warn" }, no_gps: { t: "No GPS", c: "bg-amber-100 text-warn" }, no_site_position: { t: "Location position not set", c: "bg-gray-100 text-gray-600" },
};

/** Duty check-in locations: QR labels on site, GPS position and radius, and the latest scans. */
export default async function DutyLocations() {
  const profile = await requireProfile();
  const supabase = await createClient();
  const [{ data: locs }, { data: scans }] = await Promise.all([
    supabase.from("duty_locations").select("id, name, area, lat, lng, radius_m, code_issued_at, active").order("area").order("name"),
    supabase.from("duty_scans").select("id, scanned_at, gps_status, distance_m, accuracy_m, clock_skew_s, location:duty_locations(name), person:profiles(full_name)").order("scanned_at", { ascending: false }).limit(60),
  ]);
  const locations = (locs ?? []) as { id: string; name: string; area: string; lat: number | null; lng: number | null; radius_m: number; code_issued_at: string | null; active: boolean }[];
  const rows = (scans ?? []) as unknown as { id: string; scanned_at: string; gps_status: string; distance_m: number | null; accuracy_m: number | null; clock_skew_s: number | null; location: { name: string }; person: { full_name: string } }[];
  const isAdmin = can(profile, "manager_tasks");
  const canIssue = can(profile, "shift_manager_tasks");

  return (
    <div className="space-y-4">
      <div>
        <p className="no-print text-sm"><Link href="/duty" className="text-brand">← On Duty</Link></p>
        <h1 className="page-title">Check-in Locations</h1>
        <p className="page-sub">QR labels fixed on site. Scanning one records who, where and when, with the phone’s GPS position.</p>
      </div>
      <details className="no-print card text-sm">
        <summary className="cursor-pointer font-semibold">How forging is caught</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-700">
          <li>The time is the server’s, not the phone’s; a phone clock that was changed is noted.</li>
          <li>Each scan carries the phone’s GPS position: a photo of the label scanned elsewhere shows as <b>Outside location</b> and raises a flag.</li>
          <li>Scans without GPS or with poor accuracy are flagged too, so turning location off does not hide it.</li>
          <li>Shift workers who check in but never scan at site within 60 minutes are flagged.</li>
          <li>Issue a new code at any time; old printouts (or photos of them) stop working.</li>
          <li>Limit: a fake-GPS app can fool the position. Reissuing codes, spot checks and the scan log make repeated abuse visible.</li>
        </ul>
      </details>

      {locations.map((l) => (
        <section key={l.id} className={`no-print card space-y-2 ${l.active ? "" : "opacity-60"}`}>
          <div className="flex flex-wrap justify-between gap-2 text-sm"><b>{l.name}</b>
            <span className="text-gray-500">{l.area} · radius {l.radius_m} m · {l.lat !== null ? `${l.lat.toFixed(5)}, ${l.lng?.toFixed(5)}` : <span className="text-warn">position not set</span>} · {l.code_issued_at ? `label issued ${formatLagos(l.code_issued_at)}` : <span className="text-warn">no label yet</span>}</span></div>
          {isAdmin && <details><summary className="cursor-pointer text-sm text-gray-500">Edit</summary><div className="mt-2"><LocationForm loc={l} /></div></details>}
          {canIssue && l.active && <IssueCode id={l.id} issued={!!l.code_issued_at} />}
        </section>
      ))}
      {isAdmin && (
        <details className="no-print card" open={locations.length === 0}>
          <summary className="cursor-pointer font-semibold">Add a Location</summary>
          <div className="mt-3"><LocationForm /></div>
          <p className="mt-2 text-xs text-gray-500">Stand at the spot with your phone and tap “Use my current position”. A radius of 50–150 m suits most areas (GPS is less precise indoors).</p>
        </details>
      )}

      <section className="no-print card">
        <h2 className="mb-2 font-semibold">Latest Scans</h2>
        {rows.length === 0 ? <p className="text-sm text-gray-500">No scans yet.</p> : (
          <div className="table-wrap">
            <table className="data-table text-sm">
              <thead><tr><th>Time (server)</th><th>Person</th><th>Location</th><th>Check</th><th className="num">Distance</th><th className="num">GPS accuracy</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{formatLagos(r.scanned_at)}{r.clock_skew_s !== null && Math.abs(r.clock_skew_s) > 600 ? <span className="ml-1 text-xs text-warn">phone clock {Math.round(r.clock_skew_s / 60)} min off</span> : null}</td>
                  <td>{r.person.full_name}</td><td>{r.location.name}</td>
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
