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
  // the label opens in its own window so only the label prints, large enough to fix on a wall (about 10 cm square code)
  function printLabel() {
    if (!s.label) return;
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) { window.print(); return; }
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const area = s.label.area === "U1" ? "Utility 1" : s.label.area === "U2" ? "Utility 2" : s.label.area;
    w.document.write(`<!doctype html><html><head><title>Check-In Label · ${esc(s.label.name)}</title><style>
      @page { size: A4; margin: 15mm; } body { font-family: Arial, sans-serif; margin: 0; display: flex; justify-content: center; }
      .label { width: 150mm; border: 3px solid #0f766e; border-radius: 6mm; padding: 10mm; text-align: center; margin-top: 10mm; }
      .label img { height: 14mm; } .qr svg { width: 100mm; height: 100mm; } h1 { font-size: 22pt; margin: 6mm 0 2mm; }
      .area { font-size: 14pt; color: #374151; } .how { font-size: 12pt; margin-top: 5mm; color: #111827; } .small { font-size: 9pt; color: #6b7280; margin-top: 4mm; }
    </style></head><body><div class="label">
      <img src="${window.location.origin}/chivita-logo.png" alt="Chivita | Hollandia" />
      <h1>On-Duty Check-In</h1><div class="area">${esc(s.label.name)} · ${esc(area)}</div>
      <div class="qr">${s.label.svg}</div>
      <div class="how">Open CHI Utility Ops → On Duty → tap <b>I'm On Duty</b> and point the camera here.</div>
      <div class="small">Do not copy or photograph this label. A new label replaces this one when it is reissued.</div>
    </div><script>window.onload = () => { setTimeout(() => window.print(), 300); };</script></body></html>`);
    w.document.close();
  }
  return (
    <div className="space-y-2">
      <form action={action} onSubmit={(e) => { if (issued && !confirm("The current label for this location will stop working. Continue?")) e.preventDefault(); }}>
        <input type="hidden" name="id" value={id} />
        <button className="btn-primary btn-sm" disabled={pending}>{pending ? "…" : issued ? "Issue New Code & Print Label" : "Issue Code & Print Label"}</button>
      </form>
      {s.error && <p className="text-xs text-crit">{s.error}</p>}
      {s.label && (
        <div className="space-y-2 rounded-xl border border-green-200 bg-green-50 p-3 dark:border-green-900 dark:bg-green-950/30">
          <p className="text-sm font-medium text-ok">{s.ok}</p>
          <div className="flex w-80 max-w-full items-center gap-3 rounded border-2 border-brand bg-white p-3 text-gray-900">
            <div className="h-28 w-28 shrink-0" dangerouslySetInnerHTML={{ __html: s.label.svg }} />
            <div className="text-sm"><Logo height={16} /><b className="mt-1 block">{s.label.name}</b>
              <span className="text-xs text-gray-600">Scan to check in on duty · {s.label.area}</span></div>
          </div>
          <button type="button" onClick={printLabel} className="btn-primary btn-sm">Print Label</button>
          <p className="text-xs text-gray-600">No printer yet? Keep this page open on a control-room tablet or screen: the camera reads it from a screen too. Print it later with “Issue New Code &amp; Print Label”.</p>
        </div>
      )}
    </div>
  );
}
