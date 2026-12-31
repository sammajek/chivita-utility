import Link from "next/link";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, lagosDate } from "@/lib/time";
import { QUARTERS, ratioFor, status, weeklyParts, type Part, type WeeklyLog } from "@/lib/engineer-kpi";
import { ActionForm } from "@/components/ActionForm";
import { Logo } from "@/components/Logo";
import { PrintButton } from "@/components/PrintButton";
import { saveWeeklyLog } from "./actions";

export const dynamic = "force-dynamic";

interface Def { code: string; name: string; category: string; target_text: string; target_min: number; source: string; formula: string; shift_based: boolean }
interface Followup { kind: "downtime" | "pm"; ref_id: string; ref: string; asset_code: string | null; title: string; owner: string | null; due: string; overdue: boolean; area: string }
interface Staff { id: string; staff_id: string; full_name: string; band: number | null; job_title: string | null; area: string | null; profile_id: string | null }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CELL = { pass: "bg-green-50 text-ok", fail: "bg-red-50 text-crit", none: "text-gray-400" } as const;
const ICON = { pass: "✅", fail: "❌", none: "—" } as const;

const mondayOf = (d: string) => { const dow = new Date(`${d}T12:00:00Z`).getUTCDay(); return addDays(d, -((dow + 6) % 7)); };

export default async function KpiPage({ searchParams }: { searchParams: Promise<{ staff?: string; year?: string; week?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  const today = lagosDate(new Date());
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : Number(today.slice(0, 4));
  const isMgr = can(profile, "shift_manager_tasks");

  const [{ data: defs }, { data: staffData }] = await Promise.all([
    supabase.from("kpi_definitions").select("code, name, category, target_text, target_min, source, formula, shift_based").order("sort"),
    supabase.from("staff").select("id, staff_id, full_name, band, job_title, area, profile_id").eq("active", true).order("first_name"),
  ]);
  const kpis = (defs ?? []) as Def[];
  const staff = (staffData ?? []) as Staff[];
  const me = staff.find((s) => s.profile_id === profile.id);
  const person = staff.find((s) => s.id === sp.staff) ?? me ?? (isMgr ? staff[0] : undefined);

  if (!person) {
    return (
      <div className="space-y-3">
        <h1 className="page-title">Engineer KPI Tracker</h1>
        <p className="card text-sm text-gray-600">Your login is not linked to a staff record yet. Ask an admin to add your email on Admin → Staff.</p>
      </div>
    );
  }

  const [{ data: auto }, { data: weekly }, { data: pp }, { data: fus }] = await Promise.all([
    person.profile_id ? supabase.rpc("engineer_kpi_auto", { p_profile: person.profile_id, p_year: year }) : Promise.resolve({ data: [] }),
    supabase.from("engineer_weekly_logs").select("*").eq("staff_ref", person.id)
      .gte("week_start", `${year - 1}-12-25`).lte("week_start", `${year}-12-31`).order("week_start", { ascending: false }),
    person.profile_id ? supabase.from("profiles").select("work_pattern").eq("id", person.profile_id).maybeSingle() : Promise.resolve({ data: null }),
    person.profile_id ? supabase.rpc("open_followups", { p_profile: person.profile_id } as never) : Promise.resolve({ data: [] }),
  ]);
  // register readings on the shifts this person was on duty for, this month (shared with whoever else was on duty)
  const monthFrom = `${today.slice(0, 7)}-01`;
  const { data: readAcc } = person.profile_id
    ? await supabase.rpc("person_reading_accountability", { p_from: monthFrom, p_to: today, p_profile: person.profile_id } as never)
    : { data: [] };
  const ra = ((readAcc ?? []) as { profile_id: string; shifts: number; shifts_complete: number; due: number; recorded: number; missing: number; entered_by_me: number }[])
    .find((r) => r.profile_id === person.profile_id);
  const office = (pp as { work_pattern?: string } | null)?.work_pattern === "office";
  const followups = (fus ?? []) as Followup[];
  const overdue = followups.filter((f) => f.overdue).length;
  const logs = (weekly ?? []) as (WeeklyLog & Record<string, unknown>)[];
  const parts: Part[] = [
    ...((auto ?? []) as { month: string; kpi: string; num: number; den: number }[]).map((a) => ({ month: Number(a.month.slice(5, 7)), kpi: a.kpi, num: Number(a.num), den: Number(a.den) })),
    ...weeklyParts(logs.filter((l) => l.week_start.startsWith(String(year)))),
  ];
  const canWrite = profile.active && (isMgr || (person.profile_id === profile.id && can(profile, "engineer_tasks")));
  const week = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? mondayOf(sp.week) : mondayOf(today);
  const thisWeek = logs.find((l) => l.week_start === week) as Record<string, unknown> | undefined;
  const qs = (o: Record<string, string>) => `/kpi?${new URLSearchParams({ staff: person.id, year: String(year), ...o })}`;

  const num = (name: string, label: string) => (
    <label className="block"><span className="text-xs text-gray-600">{label}</span>
      <input name={name} inputMode="numeric" className="input py-2" defaultValue={thisWeek?.[name] == null ? "" : String(thisWeek[name])} /></label>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Individual Engineer KPI Tracker – FY {year}</h1>
          <p className="text-sm">Engineer: <b>{person.full_name}</b> · Staff ID: {person.staff_id}{person.band ? ` · Band ${person.band}` : ""}{person.area ? ` · ${person.area}` : ""}</p>
          <p className="text-xs text-gray-500">Maintenance and quality KPIs are calculated from the app (my areas; quality and availability on my checked-in shifts); safety and THERMAX come from the weekly log below.{office ? " Office-hours staff: shift-based KPIs do not apply." : ""}</p>
          <PrintButton />
        </div>
        <Logo height={36} className="hidden print:block" />
      </div>
      <form className="no-print flex flex-wrap gap-2">
        {isMgr && (
          <select name="staff" defaultValue={person.id} className="input max-w-xs py-2">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.staff_id})</option>)}
          </select>
        )}
        <input type="hidden" name={isMgr ? "_" : "staff"} value={person.id} />
        <select name="year" defaultValue={String(year)} className="input w-28 py-2">{[year - 1, year, year + 1].map((y) => <option key={y}>{y}</option>)}</select>
        <button className="btn-secondary min-h-10">Show</button>
      </form>
      {!person.profile_id && <p className="rounded bg-amber-50 px-3 py-2 text-sm text-warn">{person.full_name} has no login yet, so only the weekly-log KPIs can be shown.</p>}

      <div className="table-wrap">
        <table className="data-table compact min-w-[1040px]">
          <thead>
            <tr><th className="min-w-56">KPI</th><th>Category</th><th className="center">Target</th>
              {QUARTERS.map(([q, ms]) => [...ms.map((m) => <th key={m} className="center p-1">{MONTHS[m - 1]}</th>), <th key={q} className="center bg-gray-100 p-1">{q}</th>])}
              <th className="center bg-gray-200 p-1">YTD</th></tr>
          </thead>
          <tbody>
            {kpis.map((k) => {
              const cell = (months: number[], key: string, strong = false) => {
                const v = ratioFor(parts, k.code, months);
                const st = status(v, Number(k.target_min));
                return <td key={key} className={`p-1 text-center ${CELL[st]} ${strong ? "font-semibold" : ""}`}>{v === null ? "—" : `${v}%`}{strong && v !== null ? ` ${ICON[st]}` : ""}</td>;
              };
              if (office && k.shift_based) {
                return (
                  <tr key={k.code} className="text-gray-400">
                    <td className="font-medium" title={k.formula}>{k.name}</td>
                    <td className="whitespace-nowrap">{k.category}</td>
                    <td className="p-1 text-center">{k.target_text}</td>
                    <td colSpan={17} className="p-1 text-center text-xs">Not applicable: office-hours staff (measured on checked-in shifts)</td>
                  </tr>
                );
              }
              return (
                <tr key={k.code}>
                  <td className="font-medium" title={k.formula}>{k.name}<span className="ml-1.5 rounded bg-gray-100 px-1 text-[10px] font-normal text-gray-500">{k.source === "auto" ? "auto" : "weekly"}</span></td>
                  <td className="whitespace-nowrap text-gray-500">{k.category}</td>
                  <td className="p-1 text-center">{k.target_text}</td>
                  {QUARTERS.map(([q, ms]) => [...ms.map((m) => cell([m], `${k.code}${m}`)), cell(ms, `${k.code}${q}`, true)])}
                  {cell([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], `${k.code}ytd`, true)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">✅ on/above target · ❌ below target · — no data yet. Quarter and year figures add up the counts behind each month, so busy weeks count more than quiet ones. Hover a KPI for how it is calculated.</p>

      {person.profile_id && !office && (
        <section className="card space-y-1 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Register Readings on My Shifts · This Month</h2>
            <Link href={`/registers/accountability?period=custom&from=${monthFrom}&to=${today}`} className="text-brand">Details →</Link>
          </div>
          {ra && Number(ra.due) > 0 ? (
            <p><b className={Number(ra.missing) ? "text-crit" : "text-ok"}>{Math.round((Number(ra.recorded) * 1000) / Number(ra.due)) / 10}% recorded</b>
              {" "}({Number(ra.recorded).toLocaleString()} of {Number(ra.due).toLocaleString()}) over {ra.shifts} shift{Number(ra.shifts) === 1 ? "" : "s"} on duty ·
              {" "}{ra.shifts_complete} complete · <b>{Number(ra.missing).toLocaleString()} missing</b> · {Number(ra.entered_by_me).toLocaleString()} entered personally</p>
          ) : <p className="text-gray-500">No counted shifts on duty this month yet.</p>}
          <p className="text-xs text-gray-500">Shared result: whoever is on duty in a shift and area shares its recorded and missing readings, however the machines were split between them.</p>
        </section>
      )}

      {person.profile_id && (
        <section className="card space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Open Follow-Ups ({person.area ?? "my areas"})</h2>
            <span className="text-sm"><b>{followups.length}</b> open · <b className={overdue ? "text-crit" : ""}>{overdue}</b> overdue</span>
          </div>
          {followups.length === 0 ? <p className="text-sm text-gray-500">No open follow-ups.</p> : (
            <div className="table-wrap">
              <table className="data-table min-w-[640px] text-sm">
                <thead><tr><th>Due</th><th>From</th><th>Equipment</th><th>Action</th><th>Owner</th></tr></thead>
                <tbody>
                  {followups.map((f) => (
                    <tr key={`${f.kind}${f.ref_id}${f.title}`}>
                      <td className={`whitespace-nowrap ${f.overdue ? "font-semibold text-crit" : ""}`}>{f.due}{f.overdue ? " · overdue" : ""}</td>
                      <td className="whitespace-nowrap">{f.kind === "downtime"
                        ? <Link href={`/downtime/${f.ref_id}`} className="text-brand">{f.ref}</Link>
                        : <Link href="/pm" className="text-brand">{f.ref}</Link>}</td>
                      <td>{f.asset_code ?? "–"}</td><td>{f.title}</td><td>{f.owner ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-gray-500">Downtime further actions (closed when marked complete or the event is resolved) and PM tasks done with an issue (X), which are due within 7 days and closed when their flag is resolved.</p>
        </section>
      )}

      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">How Each KPI Is Calculated</summary>
        <ul className="mt-2 space-y-1">{kpis.map((k) => <li key={k.code}><b>{k.name}</b> (target {k.target_text}): {k.formula}</li>)}</ul>
        <p className="mt-2 text-xs text-gray-500">“My shifts” = the day/night shifts the engineer checked in for on the On duty page, in the areas they checked in for. CW temp uses the cooling water inlet and outlet temperature readings. A leak is counted once from the first “Leak” answer on a register leak check, and is closed when “No Leak” is recorded within 24 h.</p>
      </details>

      {canWrite && (
        <section className="no-print card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Weekly Log · Week Starting {week}</h2>
            <div className="flex gap-2 text-sm">
              <Link href={qs({ week: addDays(week, -7) })} className="btn-secondary px-3 py-1">← Previous Week</Link>
              {addDays(week, 7) <= today && <Link href={qs({ week: addDays(week, 7) })} className="btn-secondary px-3 py-1">Next Week →</Link>}
            </div>
          </div>
          <ActionForm key={week} action={saveWeeklyLog} submit={thisWeek ? "Update week" : "Save week"} className="space-y-3">
            <input type="hidden" name="staff_ref" value={person.id} /><input type="hidden" name="week_start" value={week} />
            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4"><legend className="col-span-full text-xs font-semibold text-gray-700">Safety &amp; HSE</legend>
              {num("gemba_raised", "GEMBA obs raised")}{num("gemba_closed", "GEMBA obs closed")}
              {num("unsafe_observed", "Unsafe acts observed")}{num("unsafe_reported", "Unsafe acts reported")}
              {num("near_miss", "Near-miss reported")}{num("non_routine_jobs", "Non-routine jobs")}
              {num("permits_issued", "Work permits issued")}{num("permits_carried", "Open permits carried over")}
            </fieldset>
            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4"><legend className="col-span-full text-xs font-semibold text-gray-700">Digital / THERMAX</legend>
              {num("thermax_callouts", "THERMAX callouts")}{num("thermax_acted", "Acted upon (me)")}{num("thermax_escalated", "Unresolved, escalated")}
            </fieldset>
            <textarea name="notes" rows={2} className="input" placeholder="Remarks / actions taken" defaultValue={thisWeek?.notes ? String(thisWeek.notes) : ""} />
          </ActionForm>
          <p className="text-xs text-gray-500">PM, AMC, availability, quality and leakage are not entered here: they come from the PM log, AMC tracker, downtime log and equipment registers (leakage = the Leak / No Leak checks).</p>
        </section>
      )}

      {logs.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="mb-2 font-semibold">Weekly Log History</h2>
          <table className="data-table min-w-[640px]">
            <thead><tr><th>Week</th><th className="num">GEMBA</th><th className="num">Unsafe Acts</th><th className="num">Permits / Jobs</th><th className="num">THERMAX</th><th>Notes</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.week_start}>
                  <td><Link href={qs({ week: l.week_start })} className="text-brand">{l.week_start}</Link></td>
                  <td className="num">{l.gemba_closed ?? "–"}/{l.gemba_raised ?? "–"}</td><td className="num">{l.unsafe_reported ?? "–"}/{l.unsafe_observed ?? "–"}</td>
                  <td className="num">{l.permits_issued ?? "–"}/{l.non_routine_jobs ?? "–"}</td>
                  <td className="num">{l.thermax_acted ?? "–"}/{l.thermax_callouts ?? "–"}</td><td className="text-gray-600">{String(l.notes ?? "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
