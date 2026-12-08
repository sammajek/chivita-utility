"use client";

import { useRef, useState } from "react";
import { adaptiveForOcr, enhanceForOcr } from "@/lib/ocr-image";
import { matchOcr, rowsFromWords, type MatchResult, type OcrField, type OcrWord } from "@/lib/ocr-match";

export interface CaptureResult extends MatchResult {
  photoPath: string | null;
  previewUrl: string;
  text: string;
}

/**
 * Shrinks the photo for storage and makes two high-contrast versions for OCR: the global contrast stretch, and a local
 * (adaptive) threshold at higher resolution that copes better with glare and LCD screens. Both are read and combined.
 */
async function prepare(file: File): Promise<{ ocr: HTMLCanvasElement[]; jpeg: Blob }> {
  const bmp = await createImageBitmap(file);
  const canvasAt = (max: number) => {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  };
  const photo = canvasAt(1600);
  const jpeg = await new Promise<Blob>((res) => photo.toBlob((b) => res(b!), "image/jpeg", 0.75));

  const global = canvasAt(1600);
  const g = global.getContext("2d")!;
  const gi = g.getImageData(0, 0, global.width, global.height);
  enhanceForOcr(gi.data);
  g.putImageData(gi, 0, 0);

  // upscaled (not just shrunk) so small HMI digits get enough pixels
  const local = document.createElement("canvas");
  const up = 2400 / Math.max(bmp.width, bmp.height);
  local.width = Math.round(bmp.width * up);
  local.height = Math.round(bmp.height * up);
  const l = local.getContext("2d")!;
  l.drawImage(bmp, 0, 0, local.width, local.height);
  const li = l.getImageData(0, 0, local.width, local.height);
  adaptiveForOcr(li.data, local.width, local.height, 20, 10);
  l.putImageData(li, 0, 0);
  return { ocr: [local, global], jpeg };
}

/**
 * "Snap HMI" button. Text recognition runs on the phone (Tesseract.js); the photo itself is only
 * uploaded to the company's own Supabase storage, as evidence for the readings.
 */
export function HmiCapture({ fields, folder, onResult }: {
  fields: OcrField[];
  folder: string; // e.g. "<userId>/<register>/<date>"
  onResult: (r: CaptureResult) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(file: File) {
    setError(null);
    try {
      setBusy("Preparing photo…");
      const { ocr, jpeg } = await prepare(file);
      const previewUrl = URL.createObjectURL(jpeg);

      setBusy("Uploading photo…");
      let photoPath: string | null = null;
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const path = `${folder}/${Date.now()}.jpg`;
        const { error: upErr } = await supabase.storage.from("hmi-photos").upload(path, jpeg, { contentType: "image/jpeg" });
        if (!upErr) photoPath = path;
      } catch {
        // keep going without the photo; the values can still be read and checked
      }

      setBusy("Reading the screen…");
      // engine and English model are served by this app (public/tesseract), nothing is fetched from elsewhere
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        workerPath: "/tesseract/worker.min.js",
        corePath: "/tesseract",
        langPath: "/tesseract",
        gzip: true,
      });
      await worker.setParameters({ tessedit_pageseg_mode: "11" as never }); // sparse text: HMI labels and values
      type Block = { paragraphs: { lines: { words: OcrWord[] }[] }[] };
      const rows: string[] = [];
      const lines: string[] = [];
      for (const [i, canvas] of ocr.entries()) {
        setBusy(`Reading the screen… (${i + 1}/${ocr.length})`);
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        const words = ((data.blocks ?? []) as unknown as Block[]).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
        // label and value usually sit far apart on an HMI; rows rebuilt from positions keep them together
        rows.push(...rowsFromWords(words));
        lines.push(...(data.text ?? "").split(/\r?\n/));
      }
      await worker.terminate();
      const byRows = matchOcr(rows, fields);
      const byLines = matchOcr(lines, fields);
      const best = Object.keys(byLines.suggestions).length > Object.keys(byRows.suggestions).length ? byLines : byRows;
      onResult({ ...best, photoPath, previewUrl, text: rows.join("\n") || lines.join("\n") });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the photo. Enter the values by hand.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(e) => e.target.files?.[0] && handle(e.target.files[0])} />
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-brand-blue bg-blue-50 px-4 py-3 text-sm font-semibold text-brand-blue disabled:opacity-60">
        <span aria-hidden>📷</span> {busy ?? "Snap the HMI screen to fill values"}
      </button>
      {error && <p className="mt-1 text-xs text-crit">{error}</p>}
    </div>
  );
}
