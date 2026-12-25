import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { dHashHex, looksLikeSavedPhoto, sha256Hex } from "@/lib/photo-fingerprint";

export const runtime = "nodejs";

/**
 * Receives a live-camera photo of the pH meter for the shift handover (raw or treated water), with the value the phone
 * read from it (if any). Refuses saved/gallery pictures and reused photos, strips metadata and stores it.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, reason: "Sign in again." }, { status: 401 });

  const form = await req.formData();
  const field = String(form.get("field") ?? "");
  const ocr = String(form.get("ocr") ?? "").trim();
  const device = String(form.get("device_time") ?? "");
  const file = form.get("photo");
  if (!["ph_raw", "ph_treated"].includes(field) || !(file instanceof Blob)) {
    return NextResponse.json({ ok: false, reason: "Incomplete photo upload. Try again." }, { status: 400 });
  }
  if (file.size > 12 * 1024 * 1024) return NextResponse.json({ ok: false, reason: "Photo too large." }, { status: 400 });

  const raw = Buffer.from(await file.arrayBuffer());
  let jpeg: Buffer, width = 0, height = 0;
  try {
    if (await looksLikeSavedPhoto(raw)) {
      return NextResponse.json({ ok: false, reason: "Only a photo taken now with the camera is accepted. Tap the button and photograph the pH meter." }, { status: 400 });
    }
    const out = await sharp(raw).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
    jpeg = out.data; width = out.info.width; height = out.info.height;
  } catch {
    return NextResponse.json({ ok: false, reason: "That is not a readable photo." }, { status: 400 });
  }
  const [sha, dhash] = [sha256Hex(raw), await dHashHex(jpeg)];
  const path = `${user.id}/handover/${new Date().toISOString().slice(0, 10)}/${field}-${randomUUID().slice(0, 8)}.jpg`;
  const up = await supabase.storage.from("evidence").upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
  if (up.error) return NextResponse.json({ ok: false, reason: `Could not store the photo: ${up.error.message}` }, { status: 500 });

  const okOcr = /^\d{1,2}(\.\d{1,2})?$/.test(ocr) && Number(ocr) > 0 && Number(ocr) <= 14 ? ocr : null;
  const { data, error } = await supabase.rpc("add_handover_photo", {
    p_field: field, p_path: path, p_sha256: sha, p_dhash: dhash, p_ocr: okOcr, p_width: width, p_height: height,
    p_device_time: /^\d{4}-\d{2}-\d{2}T/.test(device) ? device : null,
  } as never);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 400 });
  const r = data as { ok: boolean; reason?: string; id?: string };
  if (!r.ok) {
    await supabase.storage.from("evidence").remove([path]);
    return NextResponse.json(r, { status: 409 });
  }
  const { data: signed } = await supabase.storage.from("evidence").createSignedUrl(path, 3600 * 12);
  return NextResponse.json({ ok: true, id: r.id, ocr: okOcr, url: signed?.signedUrl ?? null });
}
