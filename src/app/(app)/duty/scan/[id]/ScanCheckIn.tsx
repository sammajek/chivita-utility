"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { scanLocation } from "../../locations/actions";

type Result = Awaited<ReturnType<typeof scanLocation>>;
const lagos = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Gets the phone's GPS position, then records the scan. The position is needed to prove the scan was made on site. */
export function ScanCheckIn({ id, code, name }: { id: string; code: string; name: string }) {
  const [step, setStep] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [secret] = useState(code);

  // keep the code out of the address bar (it stays in memory for this check-in)
  useEffect(() => { window.history.replaceState(null, "", window.location.pathname); }, []);

  async function send(pos: { lat: number; lng: number; accuracy: number } | null) {
    setStep("Recording your check-in…");
    setRes(await scanLocation(id, secret, pos, new Date().toISOString()));
    setStep(null);
  }
  function checkIn() {
    if (!navigator.geolocation) { void send(null); return; }
    setStep("Getting your position…");
    navigator.geolocation.getCurrentPosition(
      (p) => void send({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => void send(null),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  const r = res && "result" in res ? res.result : null;
  return (
    <div className="mx-auto max-w-md space-y-3">
      <h1 className="page-title">On-duty Check-in</h1>
      {!secret && <p className="card text-sm text-crit">Scan the QR label at the location to check in.</p>}
      {secret && !res && (
        <div className="card space-y-2">
          <button type="button" onClick={checkIn} disabled={!!step} className="btn-primary w-full">{step ?? "Check in now"}</button>
          <p className="text-xs text-gray-500">Allow location when your phone asks: it proves the scan was made on site.</p>
        </div>
      )}
      {res && "error" in res && res.error && <p className="card text-sm text-crit">{res.error}</p>}
      {r && (
        <div className={`card space-y-1 ${r.status === "inside" ? "border-green-300" : "border-amber-300"}`}>
          <p className={`text-lg font-semibold ${r.status === "inside" ? "text-ok" : "text-warn"}`}>
            {r.status === "inside" ? "✓ Checked in at " : "Recorded at "}{r.location}</p>
          <p className="text-sm">{name} · {lagos.format(new Date(r.scanned_at))} (server time, Lagos) · {r.shift} shift {r.shift_date}</p>
          {r.checked_in && <p className="text-sm">You are now checked in for this shift.</p>}
          {r.status === "outside" && <p className="text-sm text-warn">Your phone was {r.distance_m} m from this location (allowed {r.radius_m} m). The scan is flagged for the engineer on duty.</p>}
          {r.status === "no_gps" && <p className="text-sm text-warn">No GPS position was shared, so the scan is flagged. Turn on location and scan again.</p>}
          {r.status === "low_accuracy" && <p className="text-sm text-warn">The GPS position was not precise enough, so the scan is flagged. Step outside or wait a moment and scan again.</p>}
          {r.status === "no_site_position" && <p className="text-sm text-gray-600">This location’s position is not set yet, so it could not be checked.</p>}
        </div>
      )}
      <Link href="/duty" className="text-sm text-brand">Go to On Duty →</Link>
    </div>
  );
}
