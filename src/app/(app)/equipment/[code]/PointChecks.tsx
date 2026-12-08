import { createClient } from "@/lib/supabase/server";
import { formatLagos } from "@/lib/time";
import { namesFor } from "@/lib/data/pm";

/** A machine's maintenance points (QR photo checks) and the latest checks with their before/after photos. */
export async function PointChecks({ assetId }: { assetId: string }) {
  const supabase = await createClient();
  const { data: pts } = await supabase.from("maint_points").select("id, name, photo_mode, active, code_issued_at").eq("asset_id", assetId).eq("active", true).order("name");
  const points = (pts ?? []) as { id: string; name: string; photo_mode: string; code_issued_at: string | null }[];
  if (!points.length) return null;
  const { data: cs } = await supabase.from("maint_point_checks")
    .select("id, point_id, result, note, minutes_taken, recorded_at, recorded_by_id, before:maint_point_photos!maint_point_checks_before_photo_id_fkey(path), after:maint_point_photos!maint_point_checks_after_photo_id_fkey(path)")
    .in("point_id", points.map((p) => p.id)).is("voided_at", null).order("recorded_at", { ascending: false }).limit(8);
  const checks = (cs ?? []) as unknown as { id: string; point_id: string; result: string; note: string | null; minutes_taken: number | null; recorded_at: string; recorded_by_id: string | null;
    before: { path: string } | null; after: { path: string } | null }[];
  const paths = checks.flatMap((c) => [c.before?.path, c.after?.path]).filter((x): x is string => !!x);
  const { data: urls } = paths.length ? await supabase.storage.from("evidence").createSignedUrls(paths, 3600) : { data: [] };
  const url = (p?: string) => (p ? (urls ?? []).find((u) => u.path === p)?.signedUrl ?? null : null);
  const names = Object.fromEntries(await namesFor(checks.map((c) => c.recorded_by_id)));

  return (
    <section className="card space-y-2">
      <h2 className="font-semibold">Component Checks (QR + Live Photos)</h2>
      <ul className="flex flex-wrap gap-2 text-xs">
        {points.map((p) => (
          <li key={p.id} className="rounded bg-gray-50 px-2 py-1">{p.name} · {p.code_issued_at ? "label issued" : <span className="text-warn">no label yet</span>}</li>
        ))}
      </ul>
      {checks.length === 0 ? <p className="text-sm text-gray-500">No checks recorded yet.</p> : (
        <ul className="space-y-3">
          {checks.map((c) => (
            <li key={c.id} className="border-t pt-2 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span><b className={c.result === "done_ok" ? "text-ok" : "text-crit"}>{c.result === "done_ok" ? "√" : "X"}</b> {points.find((p) => p.id === c.point_id)?.name}</span>
                <span className="text-xs text-gray-500">{c.recorded_by_id ? names[c.recorded_by_id] ?? "—" : "—"} · {formatLagos(c.recorded_at)}{c.minutes_taken !== null ? ` · ${c.minutes_taken} min` : ""}</span>
              </div>
              {c.note && <p className="text-xs text-gray-600">“{c.note}”</p>}
              <div className="mt-1 grid max-w-md grid-cols-2 gap-2">
                {([["Before", c.before?.path], ["After", c.after?.path]] as const).map(([l, p]) => p && (
                  <a key={l} href={url(p) ?? "#"} target="_blank" rel="noreferrer" className="text-center text-xs text-gray-500">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                    {url(p) ? <img src={url(p)!} alt={`${l} photo`} className="mb-0.5 w-full rounded border" /> : null}{l}
                  </a>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
