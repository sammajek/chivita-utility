"use server";

import { headers } from "next/headers";
import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type LocState = { ok?: string; error?: string; label?: { name: string; area: string; svg: string } };
const n = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); return s === "" ? null : Number(s); };

export async function saveLocation(_p: LocState, f: FormData): Promise<LocState> {
  const name = String(f.get("name") ?? "").trim();
  if (name.length < 3) return { error: "Name the location." };
  const row = { name, area: String(f.get("area")), lat: n(f.get("lat")), lng: n(f.get("lng")), radius_m: n(f.get("radius_m")) ?? 100, active: f.get("active") !== null ? f.get("active") === "on" : true };
  if ((row.lat === null) !== (row.lng === null)) return { error: "Give both latitude and longitude, or neither." };
  const supabase = await createClient();
  const id = String(f.get("id") ?? "");
  const { error } = id ? await supabase.from("duty_locations").update(row as never).eq("id", id) : await supabase.from("duty_locations").insert(row as never);
  if (error) return { error: error.message };
  revalidatePath("/duty/locations");
  return { ok: id ? "Saved." : "Location added. Issue its QR code and print the label." };
}

export async function issueLocationCode(_p: LocState, f: FormData): Promise<LocState> {
  const supabase = await createClient();
  const id = String(f.get("id"));
  const { data, error } = await supabase.rpc("issue_duty_location_code", { p_location: id } as never);
  if (error) return { error: error.message };
  const { data: loc } = await supabase.from("duty_locations").select("name, area").eq("id", id).single();
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const svg = await QRCode.toString(`${base}/duty/scan/${id}?k=${data as string}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });
  revalidatePath("/duty/locations");
  const l = loc as { name: string; area: string };
  return { ok: "New code issued: print this label now (it is shown once). Older labels for this location stop working.", label: { name: l.name, area: l.area, svg } };
}

export async function scanLocation(id: string, k: string, pos: { lat: number; lng: number; accuracy: number } | null, deviceTime: string,
  action: "auto" | "check_out" | "shift" = "auto") {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("scan_duty_location", {
    p_location: id, p_secret: k, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_accuracy: pos?.accuracy ?? null, p_device_time: deviceTime, p_action: action,
  } as never);
  if (error) return { error: error.message };
  revalidatePath("/duty");
  revalidatePath("/");
  return { result: data as { status: string; distance_m: number | null; radius_m: number; location: string; checked_in: boolean; scanned_at: string; shift: string; shift_date: string; purpose: "check_in" | "check_out" | "presence" | "shift_check_in"; arrived_at: string | null } };
}
