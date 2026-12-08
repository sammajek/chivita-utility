"use server";

import { headers } from "next/headers";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";

export type PointLabels = { error?: string; labels?: { id: string; code: string; asset: string; name: string; area: string | null; svg: string }[] };

/** Managers: issue new secret QR codes for the points shown and return printable labels (old labels stop working). */
export async function issuePointLabels(_p: PointLabels, f: FormData): Promise<PointLabels> {
  const ids = f.getAll("point").map(String);
  if (!ids.length) return { error: "No maintenance points shown." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_point_codes", { p_points: ids } as never);
  if (error) return { error: error.message };
  const codes = new Map(((data ?? []) as { point_id: string; code: string }[]).map((r) => [r.point_id, r.code]));
  const { data: pts } = await supabase.from("maint_points").select("id, name, asset:assets(code, area)").in("id", [...codes.keys()]);
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const rows = (pts ?? []) as unknown as { id: string; name: string; asset: { code: string; area: string | null } }[];
  rows.sort((a, b) => a.asset.code.localeCompare(b.asset.code) || a.name.localeCompare(b.name));
  const labels = await Promise.all(rows.map(async (p) => ({
    id: p.id, code: codes.get(p.id)!, asset: p.asset.code, name: p.name, area: p.asset.area,
    svg: await QRCode.toString(`${base}/p/${p.id}?k=${codes.get(p.id)}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } }),
  })));
  return { labels };
}
