import Link from "next/link";
import { PeriodPicker } from "@/components/PeriodPicker";
import { resolvePeriod } from "@/lib/period";
import { lagosDate as _lagosDate } from "@/lib/time";
import { can, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { lagosDate } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { newMeeting, startMeeting } from "./meeting-actions";

export const dynamic = "force-dynamic";

const FREQ: Record<string, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", ad_hoc: "As needed" };

/** Meetings home: start today's meeting from a template, recent minutes, and the action tracker. */
export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ error?: string; period?: string; from?: string; to?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const per = resolvePeriod(sp, _lagosDate(new Date()), "last_30_days");
  const supabase = await createClient();
  const today = lagosDate(new Date());
  const [{ data: tpl }, { data: recent }, { data: open }] = await Promise.all([
    supabase.from("meeting_templates").select("id, title, frequency, venue, usual_time, members:meeting_template_members(profile_id)").eq("active", true).order("title"),
    supabase.from("meetings").select("id, title, meeting_date, status, template_id, attendance:meeting_attendance(status), actions:meeting_actions(status)").is("voided_at", null).gte("meeting_date", per.from).lte("meeting_date", per.to).order("meeting_date", { ascending: false }).limit(500),
    supabase.from("meeting_actions").select("id, due_date, owner_id").eq("status", "open"),
  ]);
  const templates = (tpl ?? []) as unknown as { id: string; title: string; frequency: string; venue: string | null; usual_time: string | null; members: { profile_id: string }[] }[];
  const meetings = (recent ?? []) as unknown as { id: string; title: string; meeting_date: string; status: string; template_id: string | null; attendance: { status: string }[]; actions: { status: string }[] }[];
  const acts = (open ?? []) as { id: string; due_date: string; owner_id: string }[];
  const overdue = acts.filter((a) => a.due_date < today).length;
  const mine = acts.filter((a) => a.owner_id === profile.id).length;
  const canEnter = can(profile, "enter_records");
  const canSetup = can(profile, "engineer_tasks");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Meetings</h1>
          <p className="page-sub">Daily and weekly meetings: attendance, minutes and action plans</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/meetings/actions" className="btn-secondary">Action tracker{acts.length ? ` (${acts.length} open${overdue ? `, ${overdue} overdue` : ""})` : ""}</Link>
          {canSetup && <Link href="/meetings/templates" className="btn-secondary">Meeting Templates</Link>}
        </div>
      </div>
      {sp.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-crit">{sp.error}</p>}
      {mine > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-warn">You have {mine} open action{mine === 1 ? "" : "s"}. <Link href="/meetings/actions?mine=1" className="font-semibold underline">See my actions</Link></p>}

      <section className="space-y-2">
        <h2 className="section-title">Start a Meeting</h2>
        {templates.length === 0 && <p className="card text-sm text-gray-500">No meeting templates yet.{canSetup ? " Create one (e.g. Utility morning meeting) under Meeting templates." : ""}</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const held = meetings.find((m) => m.template_id === t.id && m.meeting_date === today);
            return (
              <div key={t.id} className="card flex flex-col justify-between gap-3">
                <div>
                  <div className="font-semibold">{t.title}</div>
                  <div className="text-xs text-gray-500">{FREQ[t.frequency]}{t.usual_time ? ` · ${t.usual_time.slice(0, 5)}` : ""}{t.venue ? ` · ${t.venue}` : ""} · {t.members.length} members</div>
                </div>
                {held ? <Link href={`/meetings/${held.id}`} className="btn-secondary">Open Today’s Meeting ({held.status === "final" ? "final" : "draft"})</Link>
                  : canEnter && (
                    <form action={startMeeting} className="flex gap-2">
                      <input type="hidden" name="template_id" value={t.id} />
                      <input type="date" name="date" defaultValue={today} max={today} className="input py-2" />
                      <button className="btn-primary shrink-0">Start</button>
                    </form>
                  )}
              </div>
            );
          })}
        </div>
        {canEnter && (
          <details className="card">
            <summary className="cursor-pointer text-sm font-semibold">One-Off Meeting (No Template)</summary>
            <ActionForm action={newMeeting} submit="Create meeting" className="mt-2 grid gap-2 sm:grid-cols-3">
              <input name="title" className="input py-2" placeholder="Title, e.g. Boiler 2 trip review" required />
              <input type="date" name="date" defaultValue={today} max={today} className="input py-2" required />
              <input name="venue" className="input py-2" placeholder="Venue (optional)" />
            </ActionForm>
          </details>
        )}
      </section>

      <PeriodPicker preset={per.preset} from={per.from} to={per.to} today={_lagosDate(new Date())} />
      <section className="card">
        <h2 className="mb-2 font-semibold">Meetings · {per.label}</h2>
        {meetings.length === 0 ? <p className="text-sm text-gray-500">No meetings recorded yet.</p> : (
          <div className="table-wrap">
            <table className="data-table text-sm">
              <thead><tr><th>Date</th><th>Meeting</th><th className="num">Present</th><th className="num">Actions Open</th><th>Minutes</th></tr></thead>
              <tbody>{meetings.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{m.meeting_date}</td>
                  <td><Link href={`/meetings/${m.id}`} className="font-medium text-brand">{m.title}</Link></td>
                  <td className="num">{m.attendance.filter((a) => a.status === "present").length}/{m.attendance.length}</td>
                  <td className="num">{m.actions.filter((a) => a.status === "open").length}</td>
                  <td>{m.status === "final" ? <span className="text-ok">Final</span> : <span className="text-warn">Draft</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
