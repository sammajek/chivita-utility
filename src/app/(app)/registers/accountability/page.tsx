import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireProfile } from "@/lib/auth";
import { PeriodPicker } from "@/components/PeriodPicker";
import { resolvePeriod } from "@/lib/period";
import { lagosDate } from "@/lib/time";

export const dynamic = "force-dynamic";

type Person = { profile_id: string; full_name: string; shifts: number; shifts_complete: number; due: number; recorded: number; on_time: number; missing: number; entered_by_me: number };
type ShiftRow = { shift_date: string; shift: string; area: string; due: number; recorded: number; on_time: number; missing: number;
  on_duty: { id: string; name: string }[]; recorders: { id: string | null; name: string; n: number }[]; missing_detail: { register: string; doc: string; slot: string; machines: string[] }[] };

const pct = (n: number, d: number) => (d ? `${Math.round((n * 1000) / d) / 10}%` : "–");
const AREA: Record<string, string> = { U1: "Utility 1", U2: "Utility 2" };
const slotText = (s: string) => (/^\d/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

export default async function AccountabilityPage({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string; area?: string; gaps?: string }> }) {
  await requireProfile();
  const sp = await searchParams;
  const today = lagosDate(new Date());
  const per = resolvePeriod(sp, today, "last_7_days");
  const area = sp.area === "U1" || sp.area === "U2" ? sp.area : "";
  const gapsOnly = sp.gaps !== "all";
  const supabase = await createClient();
  const [people, shifts] = await Promise.all([
    supabase.rpc("person_reading_accountability", { p_from: per.from, p_to: per.to } as never),
    supabase.rpc("shift_reading_accountability", { p_from: per.from, p_to: per.to, p_area: area || null } as never),
  ]);
  const error = people.error ?? shifts.error;
  const persons = (people.data ?? []) as Person[];
  const rows = ((shifts.data ?? []) as ShiftRow[]).filter((r) => !gapsOnly || r.missing > 0);
  const totals = ((shifts.data ?? []) as ShiftRow[]).reduce((t, r) => ({ due: t.due + Number(r.due), rec: t.rec + Number(r.recorded), on: t.on + Number(r.on_time), shifts: t.shifts + 1, gap: t.gap + (r.missing > 0 ? 1 : 0) }), { due: 0, rec: 0, on: 0, shifts: 0, gap: 0 });
  const q = (extra: Record<string, string>) => new URLSearchParams({ ...(sp.period ? { period: sp.period } : {}), ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), ...(area ? { area } : {}), ...(gapsOnly ? {} : { gaps: "all" }), ...extra }).toString();

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm"><Link href="/registers" className="text-brand">← Equipment Registers</Link></p>
        <h1 className="page-title">Reading Accountability</h1>
        <p className="page-sub">Everyone on duty in a shift shares that shift’s result. The person who entered each reading is still recorded.</p>
      </div>
      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">How It Is Counted</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-700">
          <li>One <b>reading</b> = one machine at one reading time on a register (e.g. Compressor 3 at 09:00). It counts as recorded if anyone entered it.</li>
          <li>A reading belongs to the shift its time falls in: Day 07:00–19:00, Night 19:00–07:00.</li>
          <li><b>Shared result:</b> people on duty can split the machines between them. When everything is recorded, the shift counts as complete for <i>everyone</i> on duty in that area. When something is missing, <i>everyone</i> on duty in that area is accountable for it.</li>
          <li>“Entered by Me” shows the readings each person entered themselves (from their login), whether or not they were checked in.</li>
          <li>Not counted: registers with monitoring off, machines down or under an outage at the reading time, and reading times whose grace period has not yet passed.</li>
          <li>On time = entered within the “late” allowance after the reading time (setting <code>reading_late_after_min</code>).</li>
        </ul>
      </details>
      <PeriodPicker preset={per.preset} from={per.from} to={per.to} today={today} keep={{ ...(area ? { area } : {}), ...(gapsOnly ? {} : { gaps: "all" }) }} />
      {error ? <p className="card text-sm text-crit">{error.message}</p> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="card"><div className="text-xs text-gray-500">Readings Recorded</div><div className="text-2xl font-semibold tabular-nums">{pct(totals.rec, totals.due)}</div><div className="text-xs text-gray-500">{totals.rec.toLocaleString()} of {totals.due.toLocaleString()}</div></div>
            <div className="card"><div className="text-xs text-gray-500">On Time</div><div className="text-2xl font-semibold tabular-nums">{pct(totals.on, totals.due)}</div></div>
            <div className="card"><div className="text-xs text-gray-500">Shifts Counted</div><div className="text-2xl font-semibold tabular-nums">{totals.shifts}</div><div className="text-xs text-gray-500">Shift × Area</div></div>
            <div className="card"><div className="text-xs text-gray-500">Shifts With Gaps</div><div className={`text-2xl font-semibold tabular-nums ${totals.gap ? "text-crit" : "text-ok"}`}>{totals.gap}</div></div>
          </div>

          <section className="card">
            <h2 className="section-title mb-2">By Person (Shifts on Duty)</h2>
            {persons.length === 0 ? <p className="text-sm text-gray-500">Nobody was checked in for a counted shift in this period.</p> : (
              <div className="table-wrap"><table className="data-table">
                <thead><tr><th>Person</th><th className="text-right">Shifts</th><th className="text-right">Complete Shifts</th><th className="text-right">Due</th><th className="text-right">Recorded</th><th className="text-right">Missing</th><th className="text-right">On Time</th><th className="text-right">Entered by Me</th></tr></thead>
                <tbody>{persons.map((p) => (
                  <tr key={p.profile_id}>
                    <td>{p.full_name}</td>
                    <td className="text-right tabular-nums">{p.shifts}</td>
                    <td className="text-right tabular-nums">{p.shifts_complete} / {p.shifts}</td>
                    <td className="text-right tabular-nums">{Number(p.due).toLocaleString()}</td>
                    <td className="text-right tabular-nums">{pct(p.recorded, p.due)}</td>
                    <td className={`text-right tabular-nums ${p.missing > 0 ? "font-semibold text-crit" : ""}`}>{Number(p.missing).toLocaleString()}</td>
                    <td className="text-right tabular-nums">{pct(p.on_time, p.due)}</td>
                    <td className="text-right tabular-nums">{Number(p.entered_by_me).toLocaleString()}</td>
                  </tr>))}
                </tbody></table></div>
            )}
          </section>

          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title">By Shift</h2>
              <div className="flex flex-wrap gap-2 text-sm">
                {["", "U1", "U2"].map((a) => <Link key={a || "all"} href={`?${q({ area: a })}`} className={`tab ${a === area ? "tab-on" : ""}`}>{a ? AREA[a] : "Both Areas"}</Link>)}
                <Link href={`?${q({ gaps: gapsOnly ? "all" : "" })}`} className="tab">{gapsOnly ? "Show All Shifts" : "Only Shifts With Gaps"}</Link>
              </div>
            </div>
            {rows.length === 0 ? <p className="text-sm text-gray-500">{gapsOnly ? "No shift with missing readings in this period." : "No shifts counted in this period."}</p> : rows.map((r) => (
              <div key={`${r.shift_date}-${r.shift}-${r.area}`} className={`rounded-xl border p-3 text-sm ${r.missing > 0 ? "border-red-200 dark:border-red-900" : "border-gray-200 dark:border-gray-800"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <b>{r.shift_date} · {r.shift === "day" ? "Day" : "Night"} Shift · {AREA[r.area] ?? r.area}</b>
                  <span className="tabular-nums">{Number(r.recorded)}/{Number(r.due)} recorded ({pct(r.recorded, r.due)}){r.missing > 0 && <b className="text-crit"> · {Number(r.missing)} missing</b>}</span>
                </div>
                <p className="mt-1"><span className="text-gray-500">On Duty (Shared Result): </span>
                  {r.on_duty.length ? r.on_duty.map((p) => p.name).join(", ") : <b className="text-warn">Nobody checked in</b>}</p>
                {r.recorders.length > 0 && <p><span className="text-gray-500">Entered By: </span>{r.recorders.map((p) => `${p.name} (${p.n})`).join(", ")}</p>}
                {r.missing_detail.length > 0 && (
                  <details className="mt-1"><summary className="cursor-pointer text-gray-600">What Was Missing</summary>
                    <ul className="mt-1 list-disc pl-5">{r.missing_detail.map((m, i) => <li key={i}>{m.register} ({m.doc}) at {slotText(m.slot)}: {m.machines.join(", ")}</li>)}</ul>
                  </details>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
