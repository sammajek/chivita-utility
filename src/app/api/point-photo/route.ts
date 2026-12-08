import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { dHashHex, looksLikeSavedPhoto, sha256Hex } from "@/lib/photo-fingerprint";

export const runtime = "nodejs";

/**
 * Receives one live-camera photo of a maintenance-point check (BEFORE or AFTER).
 * Refuses saved/gallery pictures, re-encodes the image (strips metadata), fingerprints it, stores it under the person's
 * folder and registers it (the database refuses reused or near-identical photos and flags the attempt).
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, reason: "Sign in again." }, { status: 401 });

  const form = await req.formData();
  const session = String(form.get("session") ?? "");
  const stage = String(form.get("stage") ?? "");
  const device = String(form.get("device_time") ?? "");
  const file = form.get("photo");
  if (!/^[0-9a-f-]{36}$/.test(session) || !["before", "after"].includes(stage) || !(file instanceof Blob)) {
    return NextResponse.json({ ok: false, reason: "Incomplete photo upload. Try again." }, { status: 400 });
  }
  if (file.size > 8 * 1024 * 1024) return NextResponse.json({ ok: false, reason: "Photo too large." }, { status: 400 });

  const { data: s } = await supabase.from("maint_point_sessions").select("id, opened_by, expires_at, completed_at").eq("id", session).maybeSingle();
  if (!s || s.opened_by !== user.id) return NextResponse.json({ ok: false, reason: "Scan the label again to start a check." }, { status: 403 });
  if (s.completed_at || new Date(s.expires_at) < new Date()) return NextResponse.json({ ok: false, reason: "This check has expired or is finished. Scan the label again." }, { status: 400 });

  const raw = Buffer.from(await file.arrayBuffer());
  let jpeg: Buffer, width = 0, height = 0;
  try {
    if (await looksLikeSavedPhoto(raw)) {
      return NextResponse.json({ ok: false, reason: "Only photos taken with the live camera in this check are accepted." }, { status: 400 });
    }
    const out = await sharp(raw).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
    jpeg = out.data; width = out.info.width; height = out.info.height;
  } catch {
    return NextResponse.json({ ok: false, reason: "That is not a readable photo." }, { status: 400 });
  }
  const [sha, dhash] = [sha256Hex(raw), await dHashHex(jpeg)];

  const path = `${user.id}/points/${session}/${stage}-${randomUUID().slice(0, 8)}.jpg`;
  const up = await supabase.storage.from("evidence").upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
  if (up.error) return NextResponse.json({ ok: false, reason: `Could not store the photo: ${up.error.message}` }, { status: 500 });

  const { data, error } = await supabase.rpc("add_point_photo", {
    p_session: session, p_stage: stage, p_path: path, p_sha256: sha, p_dhash: dhash, p_width: width, p_height: height,
    p_device_time: /^\d{4}-\d{2}-\d{2}T/.test(device) ? device : null,
  } as never);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 400 });
  const r = data as { ok: boolean; reason?: string; id?: string };
  if (!r.ok) return NextResponse.json(r, { status: 409 });
  const { data: signed } = await supabase.storage.from("evidence").createSignedUrl(path, 3600);
  return NextResponse.json({ ok: true, id: r.id, url: signed?.signedUrl ?? null });
}
