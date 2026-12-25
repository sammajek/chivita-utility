import Link from "next/link";
import { requireProfile } from "@/lib/auth";
import { loadDashboard } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";
import { addDays, lagosDate, lagosInstant, SHIFT_LABELS, shiftAt } from "@/lib/time";
import { BarList, StatTile } from "@/components/BarList";
import { NavIcon } from "@/components/NavIcon";
import { PeriodPicker } from "@/components/PeriodPicker";
import { periodParams, resolvePeriod } from "@/lib/period";
import { Columns, PercentLines, StatusBars } from "@/components/Charts";

export const dynamic = "force-dynamic";

function greeting(at: Date): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hour12: false }).format(at));
  return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening";
}
const pct = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`);
const h = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} h`);

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ days?: string; period?: string; from?: string; to?: string; area?: string; denied?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const per = resolvePeriod(sp, lagosDate(new Date()), "last_30_days");
  const area = sp.area === "U1" || sp.area === "U2" ? sp.area : null;
  const now = new Date();
  const to = lagosInstant(addDays(per.to, 1), 0);
  const from = lagosInstant(per.from, 0);
  const supabase = await createClient();
  let aq = supabase.from("assets").select("code, name, op_state, op_reason, category:asset_categories(name)").neq("status", "retired");
  if (area) aq = aq.eq("area", area);
  // maintenance KPIs: the selected period, and each of the last 6 months (same rules as the Engineer KPI tracker)
  const areas = area ? [area] : ["U1", "U2"];
  const today = lagosDate(now);
  const monthStarts = Array.from({ length: 6 }, (_, i) => {
    const d0 = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
    d0.setUTCMonth(d0.getUTCMonth() - (5 - i));
    return d0.toISOString().slice(0, 10);
  });
  const nextMonth = (m: string) => { const d0 = new Date(`${m}T12:00:00Z`); d0.setUTCMonth(d0.getUTCMonth() + 1); return d0.toISOString().slice(0, 10); };
  type MK = { pm_done: number; pm_due: number; fu_on_time: number; fu_due: number; fu_open: number; fu_overdue: number };
  const mk = (a: string, b: string) => supabase.rpc("maintenance_kpis", { p_from: a, p_to: b, p_areas: areas } as never)
    .then(({ data }) => ((data ?? []) as MK[])[0] ?? null);
  const [mPeriod, ...mMonths] = await Promise.all([mk(per.from, addDays(per.to, 1)), ...monthStarts.map((m) => mk(m, nextMonth(m)))]);
  const ratio = (n?: number, dd?: number) => (dd && Number(dd) > 0 ? (Number(n) / Number(dd)) * 100 : null);
  const pmPct = ratio(mPeriod?.pm_done, mPeriod?.pm_due), fuPct = ratio(mPeriod?.fu_on_time, mPeriod?.fu_due);
  const monthLabel = (m: string) => ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m.slice(5, 7)) - 1];

  const [d, { data: assetData }, { count: hoursDue }, { data: use }] = await Promise.all([
    loadDashboard(from, to, area),
    aq,
    supabase.from("flags").select("id", { count: "exact", head: true }).eq("kind", "hours_service_due").is("resolved_at", null),
    supabase.from("meter_usage").select("code, unit, used, grp, name, is_demo").eq("read_date", lagosDate(now)).not("used", "is", null),
  ]);
  const assets = (assetData ?? []) as unknown as { code: string; name: string; op_state: string; op_reason: string | null; category: { name: string } | null }[];
  const down = assets.filter((a) => a.op_state === "unavailable");
  const byCat = new Map<string, { a: number; s: number; u: number }>();
  for (const a of assets) {
    const c = byCat.get(a.category?.name ?? "Other") ?? { a: 0, s: 0, u: 0 };
    if (a.op_state === "available") c.a++; else if (a.op_state === "standby") c.s++; else c.u++;
    byCat.set(a.category?.name ?? "Other", c);
  }
  const usage = (use ?? []) as { code: string; unit: string | null; used: number; grp: string; name: string; is_demo: boolean }[];
  const sumUse = (f: (u: (typeof usage)[number]) => boolean) => usage.filter(f).reduce((t, u) => t + Number(u.used), 0);
  const gas = sumUse((u) => /GAS$/.test(u.code)), kwh = sumUse((u) => u.unit === "kWh" && u.grp === "energy"), wtp = sumUse((u) => u.code === "W-WTP");
  const shift = shiftAt(now);
  // every week in the period, including weeks without breakdowns (zero), for the column chart
  const weekly = (() => {
    const byWeek = new Map(d.trend.map((t) => [t.label, t]));
    const out: { label: string; value: number; note: string }[] = [];
    const first = new Date(`${per.from}T12:00:00Z`);
    first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
    for (let w = first; w.toISOString().slice(0, 10) <= per.to; w = new Date(w.getTime() + 7 * 86_400_000)) {
      const k = w.toISOString().slice(0, 10), t = byWeek.get(k);
      out.push({ label: `${k.slice(8, 10)} ${monthLabel(k)}`, value: t?.hours ?? 0, note: `${t?.events ?? 0} breakdown${t?.events === 1 ? "" : "s"}` });
    }
    return out;
  })();

  return (
    <div className="space-y-6">
      {sp.denied && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-crit">You don&apos;t have access to that page.</p>}
      <section className="relative overflow-hidden rounded-3xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-transparent via-teal-50/60 to-teal-100/70 dark:via-teal-900/20 dark:to-teal-800/30" />
        <div className="relative grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <p className="text-sm text-gray-500">{new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "long" }).format(now)} · {SHIFT_LABELS[shift.shift]}</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-gray-900">{greeting(now)}, {profile.full_name.split(" ")[0]}</h1>
            <p className="mt-3 text-[15px] text-gray-700">
              <span className="mr-1 text-brand" aria-hidden>✦</span>
              {d.openFlags ? <>{d.openFlags.toLocaleString("en-GB")} Open Flag{d.openFlags === 1 ? "" : "s"}{d.criticalFlags ? <>, <b className="text-crit">{d.criticalFlags.toLocaleString("en-GB")} Critical</b></> : null}</> : "No Open Flags"}
              {" · "}{d.compliance.pct === null ? "No Readings Due Yet Today" : <>Readings on Time Today: <b>{d.compliance.pct.toFixed(0)}%</b></>}
              {d.openDowntime ? <> · {d.openDowntime} Open Downtime Event{d.openDowntime === 1 ? "" : "s"}</> : null}
            </p>
            <div className="@container mt-5">
            <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
              {([["/registers", "Log Readings"], ["/downtime/new", "Report Downtime"], ["/pm?mine=1", "My PM Tasks"], ["/meetings", "Meetings"]] as const).map(([href, label]) => (
                <Link key={href} href={href} className="flex min-h-14 min-w-0 items-center gap-2.5 overflow-hidden rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold leading-tight text-gray-900 shadow-sm transition hover:border-brand hover:shadow-md">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><NavIcon href={href.split("?")[0].replace("/new", "")} /></span>
                  <span className="min-w-0">{label}</span>
                </Link>
              ))}
            </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 self-start">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Open Flags</p>
              <p className={`mt-1 text-3xl font-bold tabular-nums ${d.criticalFlags ? "text-crit" : d.openFlags ? "text-warn" : "text-ok"}`}>{d.openFlags}</p>
              <Link href="/flags" className="mt-2 inline-block text-xs font-semibold text-brand">Open Flags →</Link>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Equipment Down</p>
              <p className={`mt-1 text-3xl font-bold tabular-nums ${down.length ? "text-crit" : "text-ok"}`}>{down.length}</p>
              <Link href="/equipment" className="mt-2 inline-block text-xs font-semibold text-brand">Equipment →</Link>
            </div>
          </div>
        </div>
        {d.hasDemo && <span className="relative mt-4 inline-block rounded bg-purple-100 px-2 py-1 text-xs font-bold uppercase text-purple-700">Includes DEMO Data</span>}
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Readings on Time Today" value={pct(d.compliance.pct)} sub={`${d.compliance.filled} of ${d.compliance.due} slots due so far`}
          tone={d.compliance.pct === null ? "default" : d.compliance.pct >= 95 ? "ok" : d.compliance.pct >= 80 ? "warn" : "crit"} />
        <StatTile label="Open Flags" value={String(d.openFlags)} sub={`${d.criticalFlags} critical`} tone={d.criticalFlags ? "crit" : d.openFlags ? "warn" : "ok"} />
        <StatTile label="Out of Spec (24 h)" value={String(d.outOfSpec24h)} sub="Values outside the standard" tone={d.outOfSpec24h ? "warn" : "ok"} />
        <StatTile label="Missing Slots" value={String(d.missingOpen)} sub="Nothing recorded 1 h after slot time" tone={d.missingOpen ? "crit" : "ok"} />
        <StatTile label="Early Entries (24 h)" value={String(d.early24h)} sub="Recorded before the slot opened" tone={d.early24h ? "warn" : "ok"} />
        <StatTile label="Open Downtime" value={String(d.openDowntime)} sub="Events not closed" tone={d.openDowntime ? "warn" : "ok"} />
      </section>

      <section className="card">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">On Duty Now</h2>
          <Link href="/duty" className="text-sm text-brand">Duty register →</Link>
        </div>
        <p className="mt-1 text-sm">
          {d.onDuty.length ? d.onDuty.map((p) => `${p.name} (${p.areas.join("+")})`).join(", ") : "Nobody is checked in."}
        </p>
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Equipment Status</h2>
          <Link href="/equipment" className="text-sm text-brand">Equipment →</Link>
        </div>
        <p className="text-sm">
          <b className="text-ok">{assets.filter((a) => a.op_state === "available").length}</b> available ·{" "}
          <b className="text-brand">{assets.filter((a) => a.op_state === "standby").length}</b> standby ·{" "}
          <b className="text-crit">{down.length}</b> unavailable
          {hoursDue ? <> · <Link href="/flags" className="text-warn">{hoursDue} running-hours service{hoursDue > 1 ? "s" : ""} due</Link></> : null}
        </p>
        {down.length > 0 && (
          <p className="text-sm text-crit">Unavailable: {down.map((a) => (
            <Link key={a.code} href={`/equipment/${encodeURIComponent(a.code)}`} className="mr-2 underline">{a.code}{a.op_reason ? ` (${a.op_reason})` : ""}</Link>
          ))}</p>
        )}
        <details className="pt-1">
          <summary className="cursor-pointer text-sm text-brand">Status by Equipment Category (Chart)</summary>
          <div className="mt-2">
            <StatusBars rows={[...byCat.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([c, n]) => ({ label: c, available: n.a, standby: n.s, unavailable: n.u }))} />
          </div>
        </details>
      </section>

      <section className="card space-y-1">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Consumption Since Yesterday 07:00</h2>
          <Link href="/consumption" className="text-sm text-brand">Consumption →</Link>
        </div>
        {usage.length ? (
          <p className="text-sm">Gas <b>{Math.round(gas).toLocaleString()}</b> m³ · Electricity <b>{Math.round(kwh).toLocaleString()}</b> kWh · WTP output <b>{Math.round(wtp).toLocaleString()}</b> m³
            {usage.some((u) => u.is_demo) && <span className="ml-2 rounded bg-purple-100 px-1 text-[10px] font-bold uppercase text-purple-700">Demo</span>}</p>
        ) : <p className="text-sm text-gray-500">Today’s 07:00 readings are not entered yet.</p>}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Maintenance KPIs</h2>
          <div className="flex flex-wrap gap-1 text-sm">
            {[["", "Both Areas"], ["U1", "Utility 1"], ["U2", "Utility 2"]].map(([v, l]) => (
              <Link key={v} href={`/?${new URLSearchParams({ ...periodParams(per), ...(v ? { area: v } : {}) })}`}
                className={`tab ${(area ?? "") === v ? "tab-on" : ""}`}>{l}</Link>
            ))}
          </div>
        </div>
        <PeriodPicker preset={per.preset} from={per.from} to={per.to} today={today} keep={{ area: area ?? undefined }} />
        <p className="text-sm text-gray-500">{per.label}</p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Breakdowns" value={String(d.fleet.events)} sub={`${per.days} day${per.days === 1 ? "" : "s"}`} />
          <StatTile label="Unplanned Downtime" value={h(d.fleet.unplannedHours)} />
          <StatTile label="MTTR" value={h(d.fleet.mttr)} sub="Breakdown hours ÷ breakdowns" />
          <StatTile label="Availability" value={pct(d.fleet.availability === null ? null : d.fleet.availability * 100)} sub="Of equipment with downtime" />
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="PM Completion" value={pct(pmPct)} sub={mPeriod?.pm_due ? `${mPeriod.pm_done} of ${mPeriod.pm_due} PM due · target 85%` : "no PM due in this period"}
            tone={pmPct === null ? "default" : pmPct >= 85 ? "ok" : pmPct >= 70 ? "warn" : "crit"} />
          <StatTile label="Follow-Ups on Time" value={pct(fuPct)} sub={mPeriod?.fu_due ? `${mPeriod.fu_on_time} of ${mPeriod.fu_due} due · target 90%` : "none due in this period"}
            tone={fuPct === null ? "default" : fuPct >= 90 ? "ok" : fuPct >= 75 ? "warn" : "crit"} />
          <StatTile label="Open Follow-Ups" value={String(mPeriod?.fu_open ?? 0)} sub="Downtime actions & PM issues, now" tone={mPeriod?.fu_open ? "warn" : "ok"} />
          <StatTile label="Overdue Follow-Ups" value={String(mPeriod?.fu_overdue ?? 0)} sub="Past their due date" tone={mPeriod?.fu_overdue ? "crit" : "ok"} />
        </div>

        <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="card">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">PM Completion &amp; Follow-Ups by Month</h3>
              <Link href="/kpi" className="whitespace-nowrap text-sm text-brand">KPIs →</Link>
            </div>
            <PercentLines labels={monthStarts.map(monthLabel)} empty="No PM or follow-ups due yet in the last 6 months."
              series={[
                { label: "PM Completion", short: "PM", target: 85, values: mMonths.map((m) => ratio(m?.pm_done, m?.pm_due)) },
                { label: "Follow-Ups on Time", short: "Follow-ups", target: 90, values: mMonths.map((m) => ratio(m?.fu_on_time, m?.fu_due)) },
              ]} />
          </div>
          <div className="card">
            <h3 className="mb-2 font-semibold">Unplanned Downtime per Week (Hours)</h3>
            <Columns rows={weekly} unit="h" empty="No weeks in this period." />
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className="card">
            <h3 className="mb-3 font-semibold">Downtime by Failure Mode (Pareto)</h3>
            <BarList rows={d.pareto.map((p) => ({ label: p.label, value: p.hours, note: `${p.events}×` }))} unit="h" empty="No breakdowns in this period." />
          </div>
          <div className="card">
            <h3 className="mb-3 font-semibold">Lost Hours by Equipment</h3>
            <BarList rows={[...d.kpis].filter((k) => k.unplanned_hours > 0).sort((a, b) => b.unplanned_hours - a.unplanned_hours).slice(0, 8)
              .map((k) => ({ label: `${k.code} ${k.name}`, value: k.unplanned_hours, note: `${k.failures}×` }))} unit="h" empty="No breakdowns in this period." />
          </div>
        </div>

        <div className="card overflow-x-auto">
          <h3 className="mb-2 font-semibold">Per Equipment</h3>
          <table className="data-table w-full text-sm">
            <thead>
              <tr><th>Equipment</th><th className="num">Breakdowns</th><th className="num">Lost (h)</th><th className="num">Planned (h)</th><th className="num">External (h)</th><th className="num">MTTR</th><th className="num">MTBF</th><th className="num">Availability</th></tr>
            </thead>
            <tbody className="tabular-nums">
              {d.kpis.map((k) => (
                <tr key={k.asset_id}>
                  <td><b>{k.code}</b> <span className="text-gray-500">{k.name}</span></td>
                  <td className="num">{k.failures}</td>
                  <td className="num">{k.unplanned_hours.toFixed(1)}</td>
                  <td className="num">{k.planned_hours.toFixed(1)}</td>
                  <td className="num">{k.external_hours.toFixed(1)}</td>
                  <td className="num">{h(k.mttr)}</td>
                  <td className="num" title={k.operating_hours_estimated ? "Estimated: no running-hours counter readings" : `${k.operating_hours.toFixed(0)} running hours from counter`}>
                    {h(k.mtbf)}{k.operating_hours_estimated && k.mtbf !== null ? "*" : ""}
                  </td>
                  <td className="num">{pct(k.availability === null ? null : k.availability * 100)}</td>
                </tr>
              ))}
              {d.kpis.length === 0 && <tr><td colSpan={8} className="text-gray-500">No downtime recorded in this period.</td></tr>}
            </tbody>
          </table>
          <details className="mt-3 text-xs text-gray-600">
            <summary className="cursor-pointer font-medium">How These Are Calculated</summary>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li><b>MTTR</b> = total unplanned breakdown hours ÷ number of unplanned breakdowns (breakdowns only).</li>
              <li><b>MTBF</b> = operating hours of that equipment ÷ its breakdowns. Operating hours come from the running-hours counters on the registers; * means no counter readings, so scheduled hours minus downtime were used.</li>
              <li><b>Availability</b> = (scheduled − planned − lost) ÷ (scheduled − planned), with 24 h/day scheduled. <b>Lost</b> = unplanned breakdowns + condition-based stops that had to happen at once + time planned work ran over its planned duration. <b>Planned</b> work within its plan is taken out of scheduled time. <b>External</b> supply failures (power, gas, water) are shown separately and not charged to the machine.</li>
              <li>Unlike the Excel dashboard, MTBF is per equipment, not total calendar hours across the whole fleet.</li>
            </ul>
          </details>
        </div>
      </section>
    </div>
  );
}
