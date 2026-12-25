import Link from "next/link";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadPeople } from "@/lib/data/people";
import { formatLagos, lagosDate } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { EvidenceList } from "@/components/EvidenceList";
import { changeAdhoc, completeAdhoc, createAdhoc } from "./actions";

export const dynamic = "force-dynamic";

const PRIO: Record<string, string> = { low: "bg-gray-100 text-gray-600", normal: "bg-blue-50 text-brand", high: "bg-amber-50 text-warn", urgent: "bg-red-50 text-crit" };

/** Ad-hoc maintenance tasks: created by engineers/managers, assigned to a registered user, completed only by them. */
export default async function AdhocPage({ searchParams }: { searchParams: Promise<{ show?: string; mine?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from("adhoc_tasks")
    .select("id, task_no, title, details, priority, assigned_to, due_date, status, result, completion_note, completed_at, cancel_reason, recorded_by_id, recorded_at, asset:assets(code, name), assignee:profiles!adhoc_tasks_assigned_to_fkey(full_name)")
    .order("status").order("due_date");
  if (sp.show !== "closed") q = q.eq("status", "open"); else q = q.neq("status", "open");
  if (sp.mine) q = q.eq("assigned_to", profile.id);
  const [{ data }, people, { data: assets }] = await Promise.all([
    q.limit(200), loadPeople(), supabase.from("assets").select("id, code, name").neq("status", "retired").order("code"),
  ]);
  const rows = (data ?? []) as unknown as { id: string; task_no: string; title: string; details: string | null; priority: string; assigned_to: string; due_date: string; status: string; result: string | null;
    completion_note: string | null; completed_at: string | null; cancel_reason: string | null; recorded_by_id: string | null; recorded_at: string; asset: { code: string; name: string } | null; assignee: { full_name: string } }[];
  const today = lagosDate(new Date());
  const isEng = can(profile, "engineer_tasks");
  const qs = (o: Record<string, string>) => `/pm/adhoc?${new URLSearchParams({ ...(sp.mine ? { mine: "1" } : {}), ...(sp.show ? { show: sp.show } : {}), ...o })}`;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm"><Link href="/pm" className="text-brand">← Preventive Maintenance</Link></p>
        <h1 className="page-title">Ad-hoc Maintenance Tasks</h1>
        <p className="page-sub">One-off jobs outside the PM schedule. Only the person assigned can complete a task.</p>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link href={`/pm/adhoc?${new URLSearchParams(sp.show ? { show: sp.show } : {})}`} className={`tab ${!sp.mine ? "tab-on" : ""}`}>Everyone</Link>
        <Link href={qs({ mine: "1" })} className={`tab ${sp.mine ? "tab-on" : ""}`}>Assigned to Me</Link>
        <Link href={`/pm/adhoc?${new URLSearchParams(sp.mine ? { mine: "1" } : {})}`} className={`tab ${sp.show !== "closed" ? "tab-on" : ""}`}>Open</Link>
        <Link href={qs({ show: "closed" })} className={`tab ${sp.show === "closed" ? "tab-on" : ""}`}>Completed / Cancelled</Link>
      </div>

      {isEng && (
        <details className="card">
          <summary className="cursor-pointer font-semibold">New Ad-hoc Task</summary>
          <ActionForm action={createAdhoc} submit="Create and assign" className="mt-3 grid gap-2 sm:grid-cols-3">
            <input name="title" className="input py-2 sm:col-span-3" placeholder="Task, e.g. Replace leaking gasket on CW pump 2 strainer" required minLength={3} />
            <textarea name="details" rows={2} className="input sm:col-span-3" placeholder="Details / safety notes (optional)" />
            <select name="asset_id" className="input py-2" defaultValue=""><option value="">Equipment (Optional)</option>{((assets ?? []) as { id: string; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
            <select name="assigned_to" className="input py-2" required defaultValue=""><option value="">Assign to…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
            <label className="block"><span className="sr-only">Due date</span><input type="date" name="due_date" min={today} className="input py-2" required /></label>
            <select name="priority" className="input py-2" defaultValue="normal"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option><option value="low">Low</option></select>
            <select name="area" className="input py-2" defaultValue=""><option value="">Area (from Equipment)</option><option value="U1">Utility 1</option><option value="U2">Utility 2</option></select>
          </ActionForm>
        </details>
      )}

      {rows.length === 0 ? <p className="card text-sm text-gray-500">No tasks.</p> : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const late = r.status === "open" && r.due_date < today;
            const mine = r.assigned_to === profile.id;
            return (
              <li key={r.id} className={`card space-y-2 ${late ? "border-red-300" : ""}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold"><span className="mr-1 text-xs text-gray-400">{r.task_no}</span>{r.title}
                    <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${PRIO[r.priority]}`}>{r.priority}</span></span>
                  <span className={`text-sm ${late ? "font-semibold text-crit" : "text-gray-600"}`}>
                    {r.status === "open" ? `Due ${r.due_date}${late ? " · overdue" : ""}` : r.status === "done" ? `${r.result === "done_ok" ? "√ Done" : "X Done, issue found"} ${r.completed_at ? formatLagos(r.completed_at) : ""}` : "Cancelled"}</span>
                </div>
                <p className="text-xs text-gray-500">{r.asset ? `${r.asset.code} ${r.asset.name} · ` : ""}Assigned to <b>{mine ? "you" : r.assignee.full_name}</b> · created {formatLagos(r.recorded_at)}</p>
                {r.details && <p className="text-sm text-gray-700">{r.details}</p>}
                {r.completion_note && <p className="text-sm">“{r.completion_note}”</p>}
                {r.cancel_reason && <p className="text-sm text-gray-500">Cancelled: {r.cancel_reason}</p>}
                {r.status === "open" && mine && (
                  <ActionForm action={completeAdhoc} submit="Complete task" className="grid gap-2 border-t pt-2 sm:grid-cols-3">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="result" className="input py-2" required defaultValue=""><option value="">Result…</option><option value="done_ok">√ Done, No Issue</option><option value="done_not_ok">X Done, Issue Found</option></select>
                    <input name="note" className="input py-2 sm:col-span-2" placeholder="What was done / issue found (required for X)" />
                  </ActionForm>
                )}
                {r.status === "open" && !mine && <p className="text-xs text-gray-500">Only {r.assignee.full_name} can complete this task.</p>}
                {r.status === "open" && (isEng || r.recorded_by_id === profile.id) && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-gray-500">Reassign, New Due Date or Cancel</summary>
                    <ActionForm action={changeAdhoc} submit="Save" className="mt-2 grid gap-2 sm:grid-cols-3">
                      <input type="hidden" name="id" value={r.id} />
                      <select name="assigned_to" defaultValue={r.assigned_to} className="input py-2">{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
                      <input type="date" name="due_date" defaultValue={r.due_date} className="input py-2" />
                      <input name="cancel_reason" className="input py-2" placeholder="Reason, only to cancel the task" />
                    </ActionForm>
                  </details>
                )}
                {(r.status === "done" || mine) && <EvidenceList entityType="adhoc_task" entityId={r.id} canAdd={mine} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
