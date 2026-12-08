"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { finishPointCheck, type FinishState } from "./actions";

type Stage = "before" | "after";
interface Props { sessionId: string; expiresAt: string; mode: "before_after" | "after_only"; assetCode: string; assetName: string; pointName: string; person: string }

const lagos = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Live-camera check: no gallery or file picker. Each photo is a frame from the camera, stamped with machine, component,
 * step, person and time, then sent straight to the server (which refuses reused photos).
 */
export function LiveCheck({ sessionId, expiresAt, mode, assetCode, assetName, pointName, person }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [shots, setShots] = useState<Partial<Record<Stage, { url: string | null; at: number }>>>({});
  const [now, setNow] = useState(() => Date.now());
  const [state, action, pending] = useActionState<FinishState, FormData>(finishPointCheck, {});
  const [result, setResult] = useState<"done_ok" | "done_not_ok" | "">("");
  const stage: Stage | null = mode === "before_after" && !shots.before ? "before" : !shots.after ? "after" : null;
  const left = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 60000));

  // keep the secret out of the address bar after opening
  useEffect(() => { window.history.replaceState(null, "", window.location.pathname); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);

  const start = useCallback(async () => {
    setCamError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (video.current) { video.current.srcObject = stream; await video.current.play(); setReady(true); }
    } catch {
      setCamError("The camera could not be opened. Allow camera access for this site in your browser settings, then tap Open camera again.");
    }
  }, []);
  useEffect(() => {
    const v = video.current;
    return () => { (v?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop()); };
  }, []);

  async function snap() {
    const v = video.current;
    if (!v || !stage || !v.videoWidth) return;
    setBusy(true); setMsg(null);
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    const g = c.getContext("2d")!;
    g.drawImage(v, 0, 0, c.width, c.height);
    // stamp: burned into the picture
    const fs = Math.max(14, Math.round(c.width / 45));
    const lines = [`${stage.toUpperCase()} · ${assetCode} · ${pointName}`, `${person} · ${lagos.format(new Date())} (Lagos) · #${sessionId.slice(0, 8)}`];
    g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(0, c.height - fs * 2.9, c.width, fs * 2.9);
    g.fillStyle = "#fff"; g.font = `600 ${fs}px sans-serif`;
    lines.forEach((l, i) => g.fillText(l, fs * 0.6, c.height - fs * (1.9 - i * 1.25)));
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob) { setBusy(false); setMsg("Could not take the photo. Try again."); return; }
    const fd = new FormData();
    fd.set("session", sessionId); fd.set("stage", stage); fd.set("device_time", new Date().toISOString()); fd.set("photo", blob, `${stage}.jpg`);
    try {
      const res = await fetch("/api/point-photo", { method: "POST", body: fd });
      const j = (await res.json()) as { ok: boolean; reason?: string };
      if (!j.ok) setMsg(j.reason ?? "The photo was not accepted.");
      else setShots((s) => ({ ...s, [stage]: { url: URL.createObjectURL(blob), at: Date.now() } }));   // preview from the phone itself
    } catch {
      setMsg("No connection. Move to better signal and take the photo again.");
    }
    setBusy(false);
  }

  const done = !!state.ok;
  const sinceBefore = shots.before ? Math.floor((now - shots.before.at) / 60000) : null;

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <div>
        <h1 className="page-title">{assetCode} · {pointName}</h1>
        <p className="page-sub">{assetName} · {person} · {done ? "finished" : `${left} min left`}</p>
      </div>

      {!done && (
        <ol className="flex gap-2 text-xs font-semibold">
          {mode === "before_after" && <li className={`rounded px-2 py-1 ${shots.before ? "bg-green-100 text-ok" : stage === "before" ? "bg-brand-blue text-white" : "bg-gray-100"}`}>1 Before</li>}
          <li className={`rounded px-2 py-1 ${shots.after ? "bg-green-100 text-ok" : stage === "after" ? "bg-brand-blue text-white" : "bg-gray-100"}`}>{mode === "before_after" ? "2" : "1"} After</li>
          <li className={`rounded px-2 py-1 ${!stage ? "bg-brand-blue text-white" : "bg-gray-100"}`}>{mode === "before_after" ? "3" : "2"} Result</li>
        </ol>
      )}

      {stage && !done && (
        <section className="card space-y-2">
          <p className="text-sm font-semibold">
            {stage === "before" ? "BEFORE: photograph the component as found (opened, dirty) before you clean or replace it."
              : "AFTER: photograph the same component cleaned / replaced, before closing it up."}
          </p>
          {stage === "after" && sinceBefore !== null && <p className="text-xs text-gray-500">Before photo taken {sinceBefore} min ago.</p>}
          <div className="relative overflow-hidden rounded-lg bg-black">
            <video ref={video} playsInline muted className="aspect-[4/3] w-full object-cover" />
            {!ready && (
              <button type="button" onClick={start} className="absolute inset-0 m-auto h-14 w-48 rounded-lg bg-white text-base font-semibold text-gray-900">Open camera</button>
            )}
          </div>
          {camError && <p className="text-sm text-crit">{camError}</p>}
          <button type="button" onClick={snap} disabled={!ready || busy} className="btn-primary w-full">
            {busy ? "Checking photo…" : `Take ${stage.toUpperCase()} photo`}
          </button>
          <p className="text-xs text-gray-500">Only the live camera can be used. Each photo is stamped with the machine, component, your name and the time, and is checked against earlier photos.</p>
        </section>
      )}
      {msg && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-crit">{msg}</p>}

      {(shots.before || shots.after) && (
        <div className="grid grid-cols-2 gap-2">
          {(["before", "after"] as const).map((s) => shots[s] && (
            <figure key={s} className="card p-2 text-center text-xs font-semibold">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the photo just taken */}
              {shots[s]!.url ? <img src={shots[s]!.url!} alt={`${s} photo`} className="mb-1 w-full rounded" /> : null}
              ✓ {s.toUpperCase()}
            </figure>
          ))}
        </div>
      )}

      {!stage && !done && (
        <form action={action} className="card space-y-2">
          <input type="hidden" name="session" value={sessionId} />
          <p className="text-sm font-semibold">Result of the job</p>
          <div className="grid grid-cols-2 gap-2">
            {([["done_ok", "√ Done, no issue", "border-green-600 bg-green-50 text-ok"], ["done_not_ok", "X Done, issue found", "border-crit bg-red-50 text-crit"]] as const).map(([v, l, cls]) => (
              <label key={v} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-lg border-2 text-sm font-semibold ${result === v ? cls : "border-gray-200"}`}>
                <input type="radio" name="result" value={v} className="sr-only" onChange={() => setResult(v)} />{l}
              </label>
            ))}
          </div>
          <input name="note" className="input" required={result === "done_not_ok"} placeholder={result === "done_not_ok" ? "Issue found and action raised (required)" : "Note (optional)"} />
          <button className="btn-primary w-full" disabled={!result || pending}>{pending ? "Saving…" : "Finish check"}</button>
          {state.error && <p role="alert" className="text-sm text-crit">{state.error}</p>}
        </form>
      )}
      {done && <p className="card text-sm text-ok">✓ {state.ok}</p>}
    </div>
  );
}
