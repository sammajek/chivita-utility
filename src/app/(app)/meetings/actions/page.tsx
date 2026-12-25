import Link from "next/link";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadPeople } from "@/lib/data/people";
import { lagosDate } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { closeAction, moveAction } from "../meeting-actions";

export const dynamic = "force-dynamic";

/** All meeting actions across meetings: open first, overdue highlighted; "mine" for the responsible person. */
export default async function ActionTracker({ searchParams }: { searchParams: Promise<{ mine?: string; show?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from("meeting_actions")
    .select("id, description, owner_id, due_date, priority, status, closure_note, closed_at, owner:profiles!meeting_actions_owner_id_fkey(full_name), meeting:meetings(id, title, meeting_date, chair_id)")
    .order("due_date");
  if (sp.show !== "all") q = q.eq("status", "open");
  if (sp.mine) q = q.eq("owner_id", profile.id);
  const [{ data }, people] = await Promise.all([q.limit(300), loadPeople()]);
  const rows = (data ?? []) as unknown as { id: string; description: string; owner_id: string; due_date: string; priority: string; status: string; closure_note: string | null; closed_at: string | null;
    owner: { full_name: string }; meeting: { id: string; title: string; meeting_date: string; chair_id: string | null } }[];
  const today = lagosDate(new Date());
  const isEng = can(profile, "engineer_tasks");
  const link = (o: Record<string, string>) => `/meetings/actions?${new URLSearchParams({ ...(sp.mine ? { mine: "1" } : {}), ...(sp.show ? { show: sp.show } : {}), ...o })}`;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm"><Link href="/meetings" className="text-brand">← Meetings</Link></p>
        <h1 className="page-title">Action Tracker</h1>
        <p className="page-sub">Actions from all meetings · {rows.filter((r) => r.status === "open" && r.due_date < today).length} overdue</p>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link href={`/meetings/actions?${new URLSearchParams(sp.show ? { show: sp.show } : {})}`} className={`tab ${!sp.mine ? "tab-on" : ""}`}>Everyone</Link>
        <Link href={link({ mine: "1" })} className={`tab ${sp.mine ? "tab-on" : ""}`}>My actions</Link>
        <Link href={`/meetings/actions?${new URLSearchParams(sp.mine ? { mine: "1" } : {})}`} className={`tab ${sp.show !== "all" ? "tab-on" : ""}`}>Open</Link>
        <Link href={link({ show: "all" })} className={`tab ${sp.show === "all" ? "tab-on" : ""}`}>All</Link>
      </div>
      {rows.length === 0 ? <p className="card text-sm text-gray-500">No actions.</p> : (
        <ul className="space-y-2">
          {rows.map((a) => {
            const late = a.status === "open" && a.due_date < today;
            const canClose = a.status === "open" && (a.owner_id === profile.id || isEng || a.meeting.chair_id === profile.id);
            return (
              <li key={a.id} className={`card space-y-2 ${late ? "border-red-300" : ""}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{a.description}{a.priority === "high" && <span className="ml-1 rounded bg-red-50 px-1 text-xs text-crit">high</span>}</span>
                  <span className={`text-sm ${late ? "font-semibold text-crit" : "text-gray-600"}`}>{a.status === "open" ? `Due ${a.due_date}${late ? " · overdue" : ""}` : a.status === "done" ? `Done ${a.closed_at?.slice(0, 10)}` : "Cancelled"}</span>
                </div>
                <p className="text-xs text-gray-500">{a.owner.full_name} · from <Link href={`/meetings/${a.meeting.id}`} className="text-brand">{a.meeting.title}, {a.meeting.meeting_date}</Link>
                  {a.closure_note ? ` · “${a.closure_note}”` : ""}</p>
                {canClose && (
                  <div className="flex flex-wrap gap-4">
                    <ActionForm action={closeAction} submit="Close action" className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={a.id} />
                      <select name="status" className="input w-auto py-2"><option value="done">Done</option><option value="cancelled">Cancelled</option></select>
                      <input name="note" required minLength={3} className="input max-w-xs py-2" placeholder="What was done" />
                    </ActionForm>
                    {isEng && (
                      <ActionForm action={moveAction} submit="Reassign / new date" className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={a.id} />
                        <select name="owner_id" defaultValue={a.owner_id} className="input w-auto py-2">{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
                        <input type="date" name="due_date" defaultValue={a.due_date} className="input w-auto py-2" />
                      </ActionForm>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
