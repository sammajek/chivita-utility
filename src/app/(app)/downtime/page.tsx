import Link from "next/link";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatLagos, lagosDate } from "@/lib/time";
import { loadDowntimeList, type DowntimeSearch } from "@/lib/data/downtime-list";
import { PeriodPicker } from "@/components/PeriodPicker";
import { StatTile } from "@/components/BarList";
import { periodParams } from "@/lib/period";
import { hoursInPeriod } from "@/lib/kpi";
import { DemoBadge } from "@/components/StatusBadge";

export const dynamic = "force-dynamic";

const FU_LABEL: Record<string, string> = { containment: "Contained", further_action: "Further action", resolved: "Resolved" };
const FU_STYLE: Record<string, string> = {
  containment: "bg-amber-100 text-warn", further_action: "bg-blue-100 text-brand", resolved: "bg-green-100 text-ok",
};

export default async function DowntimePage({ searchParams }: { searchParams: Promise<DowntimeSearch & { saved?: string }> }) {
  const profile = await requireProfile();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ period, rows: events, truncated }, { data: typeRows }] = await Promise.all([
    loadDowntimeList(sp),
    supabase.from("downtime_causes").select("downtime_type"),
  ]);
  const types = [...new Set(((typeRows ?? []) as { downtime_type: string }[]).map((t) => t.downtime_type))].sort();
  const canLog = can(profile, "enter_records") && profile.active;
  const canRca = can(profile, "engineer_tasks");
  const keep = { area: sp.area, type: sp.type, q: sp.q };
  const filterQs = new URLSearchParams(Object.entries({ ...periodParams(period), ...keep, ...(sp.open ? { open: "1" } : {}) }).filter(([, v]) => v) as [string, string][]);
  const total = events.reduce((t, e) => t + hoursInPeriod(e as never, new Date(0), new Date(8.64e15)), 0);
  const unplanned = events.filter((e) => /unplanned|breakdown/i.test(e.downtime_type));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Downtime Log &amp; Analysis</h1>
          <p className="page-sub">{sp.open ? "All open events, whatever the date" : period.label}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/downtime/csv?${filterQs}`} className="btn-secondary">Download CSV (Excel)</a>
          {canLog && <Link href="/downtime/new" className="btn-primary">+ Log Downtime</Link>}
        </div>
      </div>
      {sp.saved && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-ok">Saved.</p>}
      {!sp.open && <PeriodPicker preset={period.preset} from={period.from} to={period.to} today={lagosDate(new Date())} keep={keep} />}
      <form className="no-print flex flex-wrap items-end gap-2">
        {Object.entries(periodParams(period)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="text-xs font-medium text-gray-600">Area
          <select name="area" defaultValue={sp.area ?? ""} className="input mt-1 py-2"><option value="">Both Areas</option><option value="U1">Utility 1</option><option value="U2">Utility 2</option></select>
        </label>
        <label className="text-xs font-medium text-gray-600">Downtime Type
          <select name="type" defaultValue={sp.type ?? ""} className="input mt-1 py-2"><option value="">All Types</option>{types.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-gray-600">Search
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Event, equipment, failure…" className="input mt-1 py-2" />
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="open" value="1" defaultChecked={!!sp.open} className="h-5 w-5" /> Open events only</label>
        <button className="btn-secondary py-2">Filter</button>
      </form>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Events" value={String(events.length)} />
        <StatTile label="Total Hours" value={total.toFixed(1)} />
        <StatTile label="Unplanned Events" value={String(unplanned.length)} />
        <StatTile label="Still Open" value={String(events.filter((e) => e.status !== "Closed").length)} tone={events.some((e) => e.status !== "Closed") ? "warn" : "ok"} />
      </div>
      {truncated && <p className="text-sm text-warn">Showing the latest 2,000 events: narrow the period to see older ones.</p>}
      <div className="table-wrap">
        <table className="data-table min-w-[960px]">
          <thead><tr><th>Event</th><th>Start</th><th>Equipment</th><th>Type / Failure</th><th className="num">Hours</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {events.map((e) => {
              const hrs = hoursInPeriod(e as never, new Date(0), new Date(8.64e15));
              return (
                <tr key={e.id}>
                  <td className="code"><Link href={`/downtime/${e.id}`} className="text-brand">{e.event_no}</Link>{e.is_demo && <span className="ml-1"><DemoBadge /></span>}</td>
                  <td className="whitespace-nowrap">{formatLagos(e.start_at)}<span className="block text-xs text-gray-500">{e.shift} shift</span></td>
                  <td><b>{e.asset?.code}</b><span className="block text-xs text-gray-500">{e.asset?.name}</span></td>
                  <td>{e.downtime_type}<span className="block text-xs text-gray-500">{e.failure_category} → {e.failure_mode}</span></td>
                  <td className="num">{hrs.toFixed(2)}{!e.end_at && <span className="block text-xs text-warn">running</span>}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${e.status === "Closed" ? "bg-gray-100" : "bg-amber-100 text-warn"}`}>{e.status}</span>
                      {e.followup_stage && <span className={`rounded px-2 py-0.5 text-xs font-semibold ${FU_STYLE[e.followup_stage]}`}>{FU_LABEL[e.followup_stage]}</span>}
                      {e.rca_required && (e.rcas.length
                        ? <Link href={`/rca/${e.rcas[0].id}`} className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-brand">{e.rcas[0].rca_no}</Link>
                        : <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-crit" title={e.rca_reason ?? ""}>RCA Required</span>)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-sm">
                    <Link href={`/downtime/${e.id}`} className="font-semibold text-brand">Follow up</Link>
                    {canLog && <><span className="text-gray-300"> · </span><Link href={`/downtime/new?id=${e.id}`} className="text-brand">Update</Link></>}
                    {canRca && e.rca_required && !e.rcas.length && <><span className="text-gray-300"> · </span><Link href={`/rca/new?downtime=${e.id}`} className="text-brand">Start RCA</Link></>}
                  </td>
                </tr>
              );
            })}
            {events.length === 0 && <tr><td colSpan={7} className="text-gray-500">No downtime events in this period.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
