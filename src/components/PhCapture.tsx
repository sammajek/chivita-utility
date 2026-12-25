"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Lock, RotateCcw } from "lucide-react";
import { adaptiveForOcr, enhanceForOcr } from "@/lib/ocr-image";
import { phFromOcr } from "@/lib/handover";

interface Props {
  /** form field prefix, e.g. "wtp:ph_raw" → value, "<prefix>_photo" (photo id), "<prefix>_source" (ocr | manual) */
  name: string;
  field: "ph_raw" | "ph_treated";
  label: string;
}

type Shot = { id: string; url: string | null; ocr: string | null };

/** Reads a pH value from the live camera's photo of the pH meter. A value read by OCR is locked; otherwise it is typed
 *  and the photo is kept underneath as the reference. Only the live camera can be used (no gallery). */
export function PhCapture({ name, field, label }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [typed, setTyped] = useState("");

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => stop, []);

  async function start() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      stream.current = s;
      setOpen(true);
      setTimeout(async () => { if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); } }, 0);
    } catch {
      setError("The camera could not be opened. Allow camera access for this site and try again.");
    }
  }

  async function readPh(full: HTMLCanvasElement): Promise<string | null> {
    // the meter display sits in the guide box in the middle of the frame
    const sx = full.width * 0.15, sy = full.height * 0.3, sw = full.width * 0.7, sh = full.height * 0.4;
    const crops: HTMLCanvasElement[] = [];
    for (const mode of ["adaptive", "stretch"] as const) {
      const c = document.createElement("canvas");
      const up = Math.max(1, 1600 / sw);
      c.width = Math.round(sw * up); c.height = Math.round(sh * up);
      const g = c.getContext("2d")!;
      g.drawImage(full, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height);
      if (mode === "adaptive") adaptiveForOcr(d.data, c.width, c.height, 20, 10); else enhanceForOcr(d.data);
      g.putImageData(d, 0, 0);
      crops.push(c);
    }
    // engine and model are served by this app (public/tesseract); the photo is not sent anywhere for reading
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, { workerPath: "/tesseract/worker.min.js", corePath: "/tesseract", langPath: "/tesseract", gzip: true });
    try {
      await worker.setParameters({ tessedit_char_whitelist: "0123456789.,", tessedit_pageseg_mode: "7" as never });
      for (const c of crops) {
        const { data } = await worker.recognize(c);
        const v = phFromOcr(data.text ?? "");
        if (v) return v;
      }
      await worker.setParameters({ tessedit_pageseg_mode: "11" as never });
      for (const c of crops) {
        const { data } = await worker.recognize(c);
        const v = phFromOcr(data.text ?? "");
        if (v) return v;
      }
      return null;
    } finally {
      await worker.terminate();
    }
  }

  async function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    setError(null);
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    stop(); setOpen(false);
    try {
      setBusy("Reading the pH value…");
      let ocr: string | null = null;
      try { ocr = await readPh(c); } catch { ocr = null; }
      setBusy("Saving the photo…");
      const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
      if (!blob) throw new Error("Could not take the photo. Try again.");
      const fd = new FormData();
      fd.set("field", field); fd.set("photo", blob, `${field}.jpg`); fd.set("device_time", new Date().toISOString());
      if (ocr) fd.set("ocr", ocr);
      const res = await fetch("/api/handover-photo", { method: "POST", body: fd });
      const j = (await res.json()) as { ok: boolean; reason?: string; id?: string; url?: string | null; ocr?: string | null };
      if (!j.ok || !j.id) throw new Error(j.reason ?? "Could not save the photo.");
      setShot({ id: j.id, url: j.url ?? null, ocr: j.ocr ?? null });
      setTyped("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the photo.");
    } finally {
      setBusy(null);
    }
  }

  const locked = !!shot?.ocr;
  const value = locked ? shot!.ocr! : typed;
  return (
    <div className="space-y-2 rounded-xl border border-gray-200 p-3 sm:col-span-1">
      <span className="text-xs font-medium text-gray-600">{label} *</span>
      <input type="hidden" name={`${name}_photo`} value={shot?.id ?? ""} />
      <input type="hidden" name={`${name}_source`} value={shot ? (locked ? "ocr" : "manual") : ""} />
      {shot && (
        <span className="relative block">
          <input name={name} value={value} readOnly={locked} required inputMode="decimal" pattern="\d{1,2}([.,]\d{1,2})?"
            onChange={(e) => setTyped(e.target.value)} placeholder="Type the pH shown in the photo"
            className={`input text-sm ${locked ? "bg-gray-100 pr-9 font-semibold" : ""}`} />
          {locked && <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ok" aria-hidden />}
        </span>
      )}
      {shot && <p className={`text-xs ${locked ? "text-ok" : "text-warn"}`}>{locked ? "Read from the photo and locked." : "The number could not be read: type it. The photo below is kept as the reference."}</p>}
      {!shot && !open && <input name={name} value="" readOnly hidden />}
      {open ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-lg bg-black">
            <video ref={video} playsInline muted className="aspect-[4/3] w-full object-cover" />
            <div aria-hidden className="pointer-events-none absolute inset-x-[15%] inset-y-[30%] rounded border-2 border-dashed border-accent" />
          </div>
          <p className="text-xs text-gray-500">Fit the meter’s number inside the dashed box, hold steady, then snap.</p>
          <div className="flex gap-2">
            <button type="button" onClick={snap} className="btn-primary flex-1"><Camera className="h-4 w-4" aria-hidden /> Snap</button>
            <button type="button" onClick={() => { stop(); setOpen(false); }} className="btn-secondary">Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={start} disabled={!!busy} className="btn-secondary w-full">
          {busy ?? (shot ? <><RotateCcw className="h-4 w-4" aria-hidden /> Retake Photo</> : <><Camera className="h-4 w-4" aria-hidden /> Snap the pH Meter</>)}
        </button>
      )}
      {error && <p role="alert" className="text-xs text-crit">{error}</p>}
      {shot?.url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shot.url} alt={`${label} photo`} className="mt-1 max-h-40 w-full rounded-lg border border-gray-200 object-contain" />
      )}
    </div>
  );
}
