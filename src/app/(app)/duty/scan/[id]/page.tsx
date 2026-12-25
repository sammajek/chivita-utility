import { requireProfile } from "@/lib/auth";
import { ScanCheckIn } from "./ScanCheckIn";

export const dynamic = "force-dynamic";

/** Opened by scanning a check-in location's QR label. */
export default async function ScanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const profile = await requireProfile();
  const { id } = await params;
  const { k } = await searchParams;
  return <ScanCheckIn id={id} code={k ?? ""} name={profile.full_name} />;
}
