"use client";

import { useActionState, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { issueLocationCode, saveLocation, type LocState } from "./actions";

export function LocationForm({ loc }: { loc?: { id: string; name: string; area: string; lat: number | null; lng: number | null; radius_m: number; active: boolean } }) {
  const [s, action, pending] = useActionState<LocState, FormData>(saveLocation, {});
  const lat = useRef<HTMLInputElement>(null), lng = useRef<HTMLInputElement>(null);
  const [gps, setGps] = useState<string | null>(null);
  function here() {
    setGps("Getting position…");
    navigator.geolocation.getCurrentPosition(
      (p) => { lat.current!.value = p.coords.latitude.toFixed(6); lng.current!.value = p.coords.longitude.toFixed(6); setGps(`Position set (accuracy ${Math.round(p.coords.accuracy)} m). Save to keep it.`); },
      () => setGps("Could not get the position: allow location for this site."), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-4">
      {loc && <input type="hidden" name="id" value={loc.id} />}
      <input name="name" defaultValue={loc?.name} className="input py-2 sm:col-span-2" placeholder="Location, e.g. Utility 1 control room" required minLength={3} />
      <select name="area" defaultValue={loc?.area ?? "U1"} className="input py-2"><option value="U1">Utility 1</option><option value="U2">Utility 2</option></select>
      <label className="block"><span className="sr-only">Radius</span><input name="radius_m" inputMode="numeric" defaultValue={loc?.radius_m ?? 100} className="input py-2" placeholder="Radius (m)" /></label>
      <input ref={lat} name="lat" inputMode="decimal" defaultValue={loc?.lat ?? ""} className="input py-2" placeholder="Latitude" />
      <input ref={lng} name="lng" inputMode="decimal" defaultValue={loc?.lng ?? ""} className="input py-2" placeholder="Longitude" />
      <button type="button" onClick={here} className="btn-secondary sm:col-span-2">📍 Use My Current Position (Stand at the Location)</button>
      {loc && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={loc.active} /> In use</label>}
      <div className="flex items-center gap-3 sm:col-span-4">
        <button className="btn-primary" disabled={pending}>{pending ? "…" : loc ? "Save" : "Add location"}</button>
        {gps && <span className="text-xs text-gray-600">{gps}</span>}
        {s.ok && <span className="text-xs text-ok">{s.ok}</span>}
        {s.error && <span className="text-xs text-crit">{s.error}</span>}
      </div>
    </form>
  );
}

export function IssueCode({ id, issued }: { id: string; issued: boolean }) {
  const [s, action, pending] = useActionState<LocState, FormData>(issueLocationCode, {});
  return (
    <div className="space-y-2">
      <form action={action} onSubmit={(e) => { if (issued && !confirm("The current label for this location will stop working. Continue?")) e.preventDefault(); }}>
        <input type="hidden" name="id" value={id} />
        <button className="btn-secondary btn-sm" disabled={pending}>{pending ? "…" : issued ? "Issue new code and print label" : "Issue code and print label"}</button>
      </form>
      {s.error && <p className="text-xs text-crit">{s.error}</p>}
      {s.label && (
        <>
          <p className="no-print text-xs text-ok">{s.ok}</p>
          <div className="flex w-80 break-inside-avoid items-center gap-3 rounded border-2 border-brand p-3">
            <div className="h-28 w-28 shrink-0" dangerouslySetInnerHTML={{ __html: s.label.svg }} />
            <div className="text-sm"><Logo height={16} /><b className="mt-1 block">{s.label.name}</b>
              <span className="text-xs text-gray-600">Scan to check in on duty · {s.label.area}</span></div>
          </div>
          <button type="button" onClick={() => window.print()} className="no-print btn-secondary btn-sm">Print</button>
        </>
      )}
    </div>
  );
}
