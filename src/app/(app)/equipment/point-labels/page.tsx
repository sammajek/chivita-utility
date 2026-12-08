import Link from "next/link";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/components/PrintButton";
import { IssueLabels } from "./IssueLabels";

export const dynamic = "force-dynamic";

/** Printable QR labels for maintenance points (components such as strainers and filters). */
export default async function PointLabelsPage({ searchParams }: { searchParams: Promise<{ area?: string; asset?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("maint_points").select("id, name, active, code_issued_at, asset:assets(code, name, area)").eq("active", true);
  let pts = (data ?? []) as unknown as { id: string; name: string; code_issued_at: string | null; asset: { code: string; name: string; area: string | null } }[];
  if (sp.area === "U1" || sp.area === "U2") pts = pts.filter((p) => p.asset.area === sp.area);
  const assets = [...new Set(pts.map((p) => p.asset.code))].sort();
  if (sp.asset) pts = pts.filter((p) => p.asset.code === sp.asset);
  pts.sort((a, b) => a.asset.code.localeCompare(b.asset.code) || a.name.localeCompare(b.name));
  const canIssue = can(profile, "shift_manager_tasks");

  return (
    <div className="space-y-4 bg-white">
      <div className="no-print">
        <h1 className="page-title">Maintenance-Point Labels</h1>
        <p className="page-sub">QR labels for components (strainers, filters, traps…). Fix each label on or next to its component.
          <Link href="/equipment/labels" className="ml-2 text-brand-blue">Machine labels →</Link></p>
      </div>
      <form className="no-print flex flex-wrap items-end gap-2">
        <select name="area" defaultValue={sp.area ?? ""} className="input max-w-[10rem] py-2"><option value="">Both areas</option><option value="U1">Utility 1</option><option value="U2">Utility 2</option></select>
        <select name="asset" defaultValue={sp.asset ?? ""} className="input max-w-[12rem] py-2"><option value="">All machines</option>{assets.map((a) => <option key={a}>{a}</option>)}</select>
        <button className="btn-secondary min-h-10">Show</button>
        <PrintButton />
      </form>
      {canIssue
        ? <IssueLabels ids={pts.map((p) => p.id)} labelled={pts.filter((p) => p.code_issued_at).length} />
        : <p className="card text-sm text-gray-600">A shift manager or above issues and prints these labels.</p>}
      <div className="no-print table-wrap">
        <table className="data-table text-sm">
          <thead><tr><th>Machine</th><th>Component / job</th><th>Label</th></tr></thead>
          <tbody>{pts.map((p) => (
            <tr key={p.id}><td className="whitespace-nowrap"><b>{p.asset.code}</b></td><td>{p.name}</td>
              <td className="whitespace-nowrap">{p.code_issued_at ? <span className="text-ok">✓ issued {p.code_issued_at.slice(0, 10)}</span> : <span className="text-gray-400">not yet</span>}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
