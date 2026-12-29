import Link from "next/link";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/ActionForm";
import { addDays, lagosDate } from "@/lib/time";
import { addRotation, cancelRotation } from "./actions";

export const dynamic = "force-dynamic";

const PATTERN = { shift: "Shift (Day / Night)", office: "Office Hours (Mon–Fri 08:00–17:00)" } as const;
const fmt = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

type Rot = { id: string; profile_id: string; pattern: "shift" | "office"; from_date: string; to_date: string; note: string | null;
  recorded_at: string; person: { full_name: string } | null; by: { full_name: string } | null };

export default async function RotationPage() {
  const profile = await requireProfile();
  const canEdit = can(profile, "shift_manager_tasks");
  const supabase = await createClient();
  const today = lagosDate(new Date());
  const [{ data: rd, error: rotErr }, { data: pd }] = await Promise.all([
    supabase.from("work_rotations")
      .select("id, profile_id, pattern, from_date, to_date, note, recorded_at, person:profiles!work_rotations_profile_id_fkey(full_name), by:profiles!work_rotations_recorded_by_id_fkey(full_name)")
      .is("voided_at", null).gte("to_date", addDays(today, -90)).order("from_date"),
    supabase.from("profiles").select("id, full_name, base_work_pattern, work_pattern").eq("active", true).neq("role", "viewer").order("full_name"),
  ]);
  const rots = (rd ?? []) as unknown as Rot[];
  const people = (pd ?? []) as { id: string; full_name: string; base_work_pattern: "shift" | "office"; work_pattern: "shift" | "office" }[];
  const current = rots.filter((r) => r.to_date >= today);
  const past = rots.filter((r) => r.to_date < today).reverse();

  const Row = ({ r, cancel }: { r: Rot; cancel: boolean }) => {
    const now = r.from_date <= today && r.to_date >= today;
    return (
      <tr className="border-t border-gray-100 align-top">
        <td className="py-2 pr-3 font-medium">{r.person?.full_name}</td>
        <td className="py-2 pr-3">{PATTERN[r.pattern]}{now && <span className="ml-1.5 rounded bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-ok">In Force</span>}</td>
        <td className="whitespace-nowrap py-2 pr-3">{fmt(r.from_date)} – {fmt(r.to_date)}</td>
        <td className="py-2 pr-3 text-gray-600">{r.note ?? "—"}<span className="block text-xs text-gray-400">Set by {r.by?.full_name ?? "—"}</span></td>
        {cancel && (
          <td className="py-2">
            <details>
              <summary className="cursor-pointer text-xs text-brand">Cancel</summary>
              <ActionForm action={cancelRotation} submit="Cancel Rotation" className="mt-2 space-y-2">
                <input type="hidden" name="id" value={r.id} />
                <input name="reason" required minLength={3} placeholder="Reason" className="input text-sm" />
              </ActionForm>
            </details>
          </td>
        )}
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Work Rotation</h1>
        <p className="page-sub">
          Staff who rotate between shift work and office hours. Each person has a usual pattern (set on Admin → Users);
          a rotation here overrides it for the dates given. The app switches automatically on those dates: check-in scans,
          attendance flags and alerts follow the pattern in force. · <Link href="/duty" className="text-brand">Back to On Duty</Link>
        </p>
      </div>

      {rotErr && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-warn">Work rotation is being set up and is not available yet. Try again later.</p>}

      {canEdit && !rotErr && (
        <section className="card">
          <h2 className="section-title mb-3">Schedule a Rotation</h2>
          <ActionForm action={addRotation} submit="Save Rotation" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-sm"><span className="text-xs font-medium text-gray-600">Person *</span>
              <select name="person" required className="input" defaultValue="">
                <option value="" disabled>Choose a Person…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name} (Usually {p.base_work_pattern === "office" ? "Office Hours" : "Shift"})</option>)}
              </select>
            </label>
            <label className="block text-sm"><span className="text-xs font-medium text-gray-600">Works *</span>
              <select name="pattern" required className="input" defaultValue="office">
                <option value="office">{PATTERN.office}</option>
                <option value="shift">{PATTERN.shift}</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm"><span className="text-xs font-medium text-gray-600">From *</span>
                <input type="date" name="from" required defaultValue={today} className="input" /></label>
              <label className="block text-sm"><span className="text-xs font-medium text-gray-600">To *</span>
                <input type="date" name="to" required defaultValue={addDays(today, 13)} className="input" /></label>
            </div>
            <label className="block text-sm sm:col-span-2 lg:col-span-3"><span className="text-xs font-medium text-gray-600">Note</span>
              <input name="note" placeholder="E.g. Maintenance team rotation" className="input" /></label>
          </ActionForm>
        </section>
      )}

      <section className="card overflow-x-auto">
        <h2 className="section-title mb-2">Current &amp; Upcoming</h2>
        {current.length === 0 ? <p className="text-sm text-gray-500">No rotations scheduled. Everyone works their usual pattern.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="pb-1">Person</th><th>Works</th><th>Dates</th><th>Note</th>{canEdit && <th />}</tr></thead>
            <tbody>{current.map((r) => <Row key={r.id} r={r} cancel={canEdit} />)}</tbody>
          </table>
        )}
      </section>

      <section className="card overflow-x-auto">
        <h2 className="section-title mb-2">Today&apos;s Pattern</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {people.map((p) => (
            <li key={p.id} className="flex justify-between gap-2 border-b border-gray-100 py-1">
              <span>{p.full_name}</span>
              <span className={p.work_pattern === "office" ? "font-medium text-brand" : "text-gray-600"}>
                {p.work_pattern === "office" ? "Office Hours" : "Shift"}{p.work_pattern !== p.base_work_pattern ? " (Rotation)" : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {past.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="section-title mb-2">Ended in the Last 90 Days</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="pb-1">Person</th><th>Works</th><th>Dates</th><th>Note</th></tr></thead>
            <tbody>{past.map((r) => <Row key={r.id} r={r} cancel={false} />)}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
