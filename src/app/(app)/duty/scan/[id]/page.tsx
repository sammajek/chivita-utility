import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { lagosDate, lagosInstant, addDays } from "@/lib/time";
import { ScanCheckIn } from "./ScanCheckIn";

export const dynamic = "force-dynamic";

/** Opened by scanning a check-in location's QR label with the phone camera. */
export default async function ScanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const profile = await requireProfile();
  const { id } = await params;
  const { k } = await searchParams;
  let arrivedAt: string | null = null, leftAt: string | null = null;
  if (profile.work_pattern === "office") {
    const today = lagosDate(new Date());
    const supabase = await createClient();
    const { data } = await supabase.from("duty_scans").select("purpose, scanned_at").eq("profile_id", profile.id)
      .in("purpose", ["check_in", "check_out"]).gte("scanned_at", lagosInstant(today, 0).toISOString()).lt("scanned_at", lagosInstant(addDays(today, 1), 0).toISOString())
      .order("scanned_at");
    const rows = (data ?? []) as { purpose: string; scanned_at: string }[];
    arrivedAt = rows.find((r) => r.purpose === "check_in")?.scanned_at ?? null;
    leftAt = rows.filter((r) => r.purpose === "check_out").at(-1)?.scanned_at ?? null;
  }
  return <ScanCheckIn id={id} code={k ?? ""} name={profile.full_name} office={profile.work_pattern === "office"} arrivedAt={arrivedAt} leftAt={leftAt} />;
}
