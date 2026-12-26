"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, QrCode, X } from "lucide-react";

/** Pulls the in-app path out of a scanned check-in label (only this app's own /duty/scan/<id>?k=… links are followed). */
export function scanPath(text: string, origin: string): string | null {
  try {
    const u = new URL(text.trim(), origin);
    if (!/^\/duty\/scan\/[0-9a-f-]{36}$/i.test(u.pathname) || !u.searchParams.get("k")) return null;
    if (u.origin !== origin && !/^https?:$/.test(u.protocol)) return null;
    return `${u.pathname}?k=${encodeURIComponent(u.searchParams.get("k")!)}`;
  } catch {
    return null;
  }
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** "I'm On Duty" button: opens the live camera and reads the check-in QR label right in the app (decoded on the phone). */
export function QrScanner({ label = "I'm On Duty" }: { label?: string }) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => stop, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let detector: Detector | null = null;
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector };
    if (W.BarcodeDetector) { try { detector = new W.BarcodeDetector({ formats: ["qr_code"] }); } catch { detector = null; } }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    let jsqr: typeof import("jsqr").default | null = null;
    let lastBad = "";

    async function tick() {
      if (!alive) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        let text: string | null = null;
        try {
          if (detector) {
            const found = await detector.detect(v);
            text = found[0]?.rawValue ?? null;
          } else {
            const scale = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
            canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            jsqr ??= (await import("jsqr")).default;
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            text = jsqr(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
          }
        } catch { text = null; }
        if (text) {
          const path = scanPath(text, window.location.origin);
          if (path) {
            alive = false; stop(); setMsg("Label read. Opening check-in…");
            router.push(path);
            return;
          }
          if (text !== lastBad) { lastBad = text; setMsg("That is not a check-in label. Point the camera at the On-Duty Check-In QR label."); }
        }
      }
      setTimeout(tick, 200);
    }
    tick();
    return () => { alive = false; };
  }, [open, router]);

  async function start() {
    setError(null); setMsg(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      stream.current = s;
      setOpen(true);
      setTimeout(async () => { if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); } }, 0);
    } catch {
      setError("The camera could not be opened. Allow camera access for this site in your browser settings and try again.");
    }
  }

  if (!open) {
    return (
      <div className="space-y-2">
        <button type="button" onClick={start} className="btn-primary w-full gap-2 py-4 text-base sm:w-auto sm:px-8">
          <QrCode className="h-5 w-5" aria-hidden /> {label}
        </button>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative mx-auto max-w-md overflow-hidden rounded-2xl bg-black">
        <video ref={video} playsInline muted className="aspect-square w-full object-cover" />
        <div aria-hidden className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-accent/90" />
        <button type="button" onClick={() => { stop(); setOpen(false); }} aria-label="Close camera"
          className="absolute right-2 top-2 rounded-full bg-black/60 p-2 text-white"><X className="h-5 w-5" /></button>
      </div>
      <p className="flex items-center justify-center gap-1.5 text-center text-sm text-gray-600"><Camera className="h-4 w-4" aria-hidden /> Point the camera at the On-Duty Check-In QR label at your location.</p>
      {msg && <p role="status" className="text-center text-sm font-medium text-warn">{msg}</p>}
    </div>
  );
}
