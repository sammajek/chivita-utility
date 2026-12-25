"use client";

import { useRef, useState } from "react";
import { CalendarRange } from "lucide-react";
import { PERIOD_PRESETS, presetDates, type PeriodPreset } from "@/lib/period";

interface Props {
  preset: PeriodPreset;
  from: string;
  to: string;
  today: string;
  /** other search params to keep (area, filters …) */
  keep?: Record<string, string | undefined>;
  /** limit the presets offered (custom is always offered) */
  presets?: PeriodPreset[];
  /** allow dates after today (planning reports) */
  allowFuture?: boolean;
}

/**
 * Period selector for reports: a preset (week, month, quarter, year, rolling days…) or any custom date range.
 * Choosing a preset applies it at once; editing a date switches to “Custom dates” and applies with the button.
 */
export function PeriodPicker({ preset, from, to, today, keep = {}, presets, allowFuture }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const [p, setP] = useState<PeriodPreset>(preset);
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const options = (presets ?? (Object.keys(PERIOD_PRESETS) as PeriodPreset[])).filter((k) => k !== "custom");

  function pick(v: PeriodPreset) {
    setP(v);
    if (v !== "custom") {
      const d = presetDates(v, today);
      setF(d.from); setT(d.to);
      setTimeout(() => form.current?.requestSubmit(), 0);
    }
  }

  return (
    <form ref={form} method="get" className="no-print flex flex-wrap items-end gap-2 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="text-xs font-medium text-gray-600">
        <span className="mb-1 flex items-center gap-1"><CalendarRange className="h-3.5 w-3.5" aria-hidden /> Period</span>
        <select name={p === "custom" ? undefined : "period"} value={p} onChange={(e) => pick(e.target.value as PeriodPreset)} className="input min-w-44 py-2">
          {options.map((k) => <option key={k} value={k}>{PERIOD_PRESETS[k]}</option>)}
          <option value="custom">{PERIOD_PRESETS.custom}</option>
        </select>
      </label>
      <label className="text-xs font-medium text-gray-600">From
        <input type="date" name={p === "custom" ? "from" : undefined} value={f} max={allowFuture ? undefined : t}
          onChange={(e) => { setF(e.target.value); setP("custom"); }} className="input mt-1 py-2" />
      </label>
      <label className="text-xs font-medium text-gray-600">To
        <input type="date" name={p === "custom" ? "to" : undefined} value={t} min={f} max={allowFuture ? undefined : today}
          onChange={(e) => { setT(e.target.value); setP("custom"); }} className="input mt-1 py-2" />
      </label>
      <button className="btn-primary py-2">Apply</button>
    </form>
  );
}
