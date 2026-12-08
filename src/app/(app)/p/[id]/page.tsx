import Link from "next/link";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LiveCheck } from "./LiveCheck";

export const dynamic = "force-dynamic";

/** Opened by scanning a maintenance point's QR label: starts a check session and opens the live camera. */
export default async function PointCheckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const profile = await requireProfile();
  const { id } = await params;
  const { k } = await searchParams;
  const supabase = await createClient();
  const { data: point } = await supabase.from("maint_points").select("id, name, photo_mode, asset:assets(code, name, area)").eq("id", id).maybeSingle();
  const p = point as unknown as { id: string; name: string; photo_mode: "before_after" | "after_only"; asset: { code: string; name: string; area: string } } | null;
  if (!p) return <Problem text="Maintenance point not found." />;

  const { data, error } = await supabase.rpc("open_point_session", { p_point: id, p_secret: k ?? "" } as never);
  const session = ((data ?? []) as { session_id: string; expires_at: string }[])[0];
  if (error || !session) return <Problem text={error?.message ?? "Scan the QR label on the component to start the check."} code={p.asset.code} />;

  return (
    <LiveCheck sessionId={session.session_id} expiresAt={session.expires_at} mode={p.photo_mode}
      assetCode={p.asset.code} assetName={p.asset.name} pointName={p.name} person={profile.full_name} />
  );
}

function Problem({ text, code }: { text: string; code?: string }) {
  return (
    <div className="mx-auto max-w-md space-y-3">
      <h1 className="page-title">Maintenance Check</h1>
      <p className="card text-sm text-crit">{text}</p>
      <p className="text-sm text-gray-600">A check can only be started by scanning the QR label fixed on the component with your phone camera.</p>
      {code && <Link href={`/equipment/${encodeURIComponent(code)}`} className="text-sm text-brand-blue">Open {code} →</Link>}
    </div>
  );
}
