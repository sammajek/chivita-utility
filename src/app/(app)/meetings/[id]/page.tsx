import Link from "next/link";
import { notFound } from "next/navigation";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadPeople } from "@/lib/data/people";
import { formatLagos, lagosDate } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { Logo } from "@/components/Logo";
import { PrintButton } from "@/components/PrintButton";
import { addAction, closeAction, reopenMeeting, saveMeeting } from "../meeting-actions";

export const dynamic = "force-dynamic";

/** One meeting: attendance ticks, minutes, action plan (responsible, date of closure), finalise / print. */
export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireProfile();
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: m }, { data: att }, { data: acts }, people] = await Promise.all([
    supabase.from("meetings").select("id, title, meeting_date, start_time, venue, chair_id, agenda, minutes, guests, status, finalised_at, template_id").eq("id", id).maybeSingle(),
    supabase.from("meeting_attendance").select("profile_id, status, person:profiles(full_name, role)").eq("meeting_id", id),
    supabase.from("meeting_actions").select("id, description, owner_id, due_date, priority, status, closure_note, closed_at, owner:profiles!meeting_actions_owner_id_fkey(full_name)").eq("meeting_id", id).order("recorded_at"),
    loadPeople(),
  ]);
  if (!m) notFound();
  const mt = m as { id: string; title: string; meeting_date: string; start_time: string | null; venue: string | null; chair_id: string | null; agenda: string | null; minutes: string | null; guests: string | null; status: string; finalised_at: string | null };
  const attendance = ((att ?? []) as unknown as { profile_id: string; status: string; person: { full_name: string; role: string } }[]).sort((a, b) => a.person.full_name.localeCompare(b.person.full_name));
  const actions = (acts ?? []) as unknown as { id: string; description: string; owner_id: string; due_date: string; priority: string; status: string; closure_note: string | null; closed_at: string | null; owner: { full_name: string } }[];
  const draft = mt.status === "draft";
  const canEdit = draft && can(profile, "enter_records");
  const today = lagosDate(new Date());
  const chair = people.find((p) => p.id === mt.chair_id)?.full_name;
  const present = attendance.filter((a) => a.status === "present");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="no-print text-sm"><Link href="/meetings" className="text-brand">← Meetings</Link></p>
          <h1 className="page-title">{mt.title}</h1>
          <p className="page-sub">{mt.meeting_date}{mt.start_time ? ` · ${mt.start_time.slice(0, 5)}` : ""}{mt.venue ? ` · ${mt.venue}` : ""}{chair ? ` · Chair: ${chair}` : ""} ·{" "}
            {draft ? <span className="text-warn">Draft</span> : <span className="text-ok">Final{mt.finalised_at ? ` (${formatLagos(mt.finalised_at)})` : ""}</span>}</p>
          <PrintButton />
        </div>
        <Logo height={36} className="hidden print:block" />
      </div>

      {canEdit ? (
        <ActionForm action={saveMeeting} submit="Save draft" className="space-y-3">
          <input type="hidden" name="id" value={mt.id} />
          <section className="card space-y-2">
            <h2 className="font-semibold">Attendance</h2>
            {attendance.length === 0 && <p className="text-sm text-gray-500">No members yet: add people below.</p>}
            <ul className="divide-y">
              {attendance.map((a) => (
                <li key={a.profile_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <input type="hidden" name="person" value={a.profile_id} />
                  <span className="text-sm"><b>{a.person.full_name}</b> <span className="text-xs text-gray-500">{a.person.role.replace("_", " ")}</span></span>
                  <span className="flex gap-1">
                    {([
                      ["present", "Present", "peer-checked:border-green-600 peer-checked:bg-green-50 peer-checked:text-ok"],
                      ["apology", "Apology", "peer-checked:border-amber-500 peer-checked:bg-amber-50 peer-checked:text-warn"],
                      ["absent", "Absent", "peer-checked:border-gray-500 peer-checked:bg-gray-100 peer-checked:text-gray-800"],
                    ] as const).map(([v, l, cls]) => (
                      <label key={v} className="cursor-pointer">
                        <input type="radio" name={`att_${a.profile_id}`} value={v} defaultChecked={a.status === v} className="peer sr-only" />
                        <span className={`inline-block min-h-10 rounded-lg border-2 border-gray-200 px-3 py-2 text-xs font-semibold ${cls}`}>{l}</span>
                      </label>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <div className="grid gap-2 sm:grid-cols-2">
              <select name="add_person" className="input py-2" defaultValue="">
                <option value="">Add a Person Who Attended…</option>
                {people.filter((p) => !attendance.some((a) => a.profile_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
              <input name="guests" defaultValue={mt.guests ?? ""} className="input py-2" placeholder="Guests not on the app (names, company)" />
            </div>
          </section>
          <section className="card space-y-2">
            <h2 className="font-semibold">Minutes</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <input name="title" defaultValue={mt.title} className="input py-2" required />
              <input name="venue" defaultValue={mt.venue ?? ""} className="input py-2" placeholder="Venue" />
              <select name="chair_id" defaultValue={mt.chair_id ?? ""} className="input py-2"><option value="">Chair…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
            </div>
            <input type="hidden" name="start_time" value={mt.start_time ?? ""} />
            <label className="block text-sm"><span className="text-xs font-medium text-gray-600">Agenda</span>
              <textarea name="agenda" defaultValue={mt.agenda ?? ""} rows={3} className="input" /></label>
            <label className="block text-sm"><span className="text-xs font-medium text-gray-600">Discussion / Decisions</span>
              <textarea name="minutes" defaultValue={mt.minutes ?? ""} rows={8} className="input" placeholder="Key points discussed and decisions taken. Add each follow-up as an action below." /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="finalise" value="1" className="h-5 w-5" /> Finalise and lock the minutes</label>
          </section>
        </ActionForm>
      ) : (
        <>
          <section className="card text-sm">
            <h2 className="mb-1 font-semibold">Attendance ({present.length} of {attendance.length} Present)</h2>
            <p><b>Present:</b> {present.map((a) => a.person.full_name).join(", ") || "—"}</p>
            <p><b>Apologies:</b> {attendance.filter((a) => a.status === "apology").map((a) => a.person.full_name).join(", ") || "—"}</p>
            <p><b>Absent:</b> {attendance.filter((a) => a.status === "absent").map((a) => a.person.full_name).join(", ") || "—"}</p>
            {mt.guests && <p><b>Guests:</b> {mt.guests}</p>}
          </section>
          <section className="card space-y-2 text-sm">
            <h2 className="font-semibold">Minutes</h2>
            {mt.agenda && <div><b>Agenda</b><p className="whitespace-pre-line">{mt.agenda}</p></div>}
            <p className="whitespace-pre-line">{mt.minutes || "—"}</p>
          </section>
          {!draft && can(profile, "engineer_tasks") && (
            <details className="no-print card text-sm">
              <summary className="cursor-pointer">Reopen the Minutes for Changes</summary>
              <ActionForm action={reopenMeeting} submit="Reopen" className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="id" value={mt.id} />
                <input name="reason" required minLength={5} className="input max-w-md py-2" placeholder="Reason (recorded in the audit trail)" />
              </ActionForm>
            </details>
          )}
        </>
      )}

      <section className="card space-y-2">
        <h2 className="font-semibold">Action Plan</h2>
        {actions.length === 0 ? <p className="text-sm text-gray-500">No actions yet.</p> : (
          <div className="table-wrap">
            <table className="data-table text-sm">
              <thead><tr><th>#</th><th>Action</th><th>Responsible</th><th>Date of Closure</th><th>Status</th></tr></thead>
              <tbody>{actions.map((a, i) => (
                <tr key={a.id}>
                  <td>{i + 1}</td>
                  <td>{a.description}{a.priority === "high" && <span className="ml-1 rounded bg-red-50 px-1 text-xs text-crit">high</span>}
                    {a.closure_note && <div className="text-xs text-gray-500">{a.closure_note}</div>}</td>
                  <td className="whitespace-nowrap">{a.owner.full_name}</td>
                  <td className={`whitespace-nowrap ${a.status === "open" && a.due_date < today ? "font-semibold text-crit" : ""}`}>{a.due_date}{a.status === "open" && a.due_date < today ? " · overdue" : ""}</td>
                  <td className="whitespace-nowrap">{a.status === "done" ? <span className="text-ok">Done</span> : a.status === "cancelled" ? "Cancelled" : (
                    (a.owner_id === profile.id || can(profile, "engineer_tasks") || mt.chair_id === profile.id) ? (
                      <details className="no-print"><summary className="cursor-pointer text-warn">Open · Close…</summary>
                        <ActionForm action={closeAction} submit="Save" className="mt-1 space-y-1">
                          <input type="hidden" name="id" value={a.id} /><input type="hidden" name="meeting_id" value={mt.id} />
                          <select name="status" className="input py-1 text-xs"><option value="done">Done</option><option value="cancelled">Cancelled</option></select>
                          <input name="note" required minLength={3} className="input py-1 text-xs" placeholder="What was done" />
                        </ActionForm>
                      </details>) : <span className="text-warn">Open</span>)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {can(profile, "enter_records") && (
          <ActionForm action={addAction} submit="Add action" className="no-print grid gap-2 border-t pt-3 sm:grid-cols-4">
            <input type="hidden" name="meeting_id" value={mt.id} />
            <input name="description" className="input py-2 sm:col-span-4" placeholder="Action to be taken" required minLength={3} />
            <select name="owner_id" className="input py-2" required defaultValue=""><option value="">Responsible…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
            <label className="block"><span className="sr-only">Date of closure</span><input type="date" name="due_date" min={today} className="input py-2" required /></label>
            <select name="priority" className="input py-2" defaultValue="normal"><option value="normal">Normal Priority</option><option value="high">High Priority</option><option value="low">Low Priority</option></select>
          </ActionForm>
        )}
      </section>
    </div>
  );
}
