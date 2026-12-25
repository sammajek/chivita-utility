/**
 * Report periods: one set of presets (week, month, quarter, year, rolling days) plus a custom date range,
 * shared by every report page and the presentation generator. Dates are Lagos calendar dates (YYYY-MM-DD), inclusive.
 */
export const PERIOD_PRESETS = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This Week (Mon–today)",
  last_week: "Last Week (Mon–Sun)",
  last_7_days: "Last 7 days",
  last_30_days: "Last 30 days",
  last_90_days: "Last 90 days",
  month_to_date: "This Month",
  last_month: "Last Month",
  quarter_to_date: "This Quarter",
  last_quarter: "Last Quarter",
  year_to_date: "This Year",
  last_year: "Last Year",
  last_12_months: "Last 12 months",
  custom: "Custom Dates",
} as const;
export type PeriodPreset = keyof typeof PERIOD_PRESETS;

const DAY = 86_400_000;
const isDate = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const addMonths = (d: string, n: number) => {
  const x = new Date(`${d.slice(0, 7)}-01T12:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x.toISOString().slice(0, 10);
};

/** Inclusive from/to for a preset, relative to `today`. */
export function presetDates(preset: Exclude<PeriodPreset, "custom">, today: string): { from: string; to: string } {
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
  const monthStart = `${today.slice(0, 7)}-01`;
  const qStart = `${today.slice(0, 4)}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: add(today, -1), to: add(today, -1) };
    case "this_week": return { from: add(today, -dow), to: today };
    case "last_week": { const mon = add(today, -dow - 7); return { from: mon, to: add(mon, 6) }; }
    case "last_7_days": return { from: add(today, -6), to: today };
    case "last_30_days": return { from: add(today, -29), to: today };
    case "last_90_days": return { from: add(today, -89), to: today };
    case "month_to_date": return { from: monthStart, to: today };
    case "last_month": return { from: addMonths(monthStart, -1), to: add(monthStart, -1) };
    case "quarter_to_date": return { from: qStart, to: today };
    case "last_quarter": return { from: addMonths(qStart, -3), to: add(qStart, -1) };
    case "year_to_date": return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "last_year": { const y = Number(today.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31` }; }
    case "last_12_months": return { from: add(addMonths(monthStart, -11), 0), to: today };
  }
}

export interface Period {
  preset: PeriodPreset;
  from: string;
  to: string;
  /** number of days in the range (inclusive) */
  days: number;
  label: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export function rangeLabel(from: string, to: string): string {
  if (from === to) return fmtDay(from);
  if (from.slice(0, 4) === to.slice(0, 4)) {
    const a = `${Number(from.slice(8, 10))} ${MONTHS[Number(from.slice(5, 7)) - 1]}`;
    return `${a} – ${fmtDay(to)}`;
  }
  return `${fmtDay(from)} – ${fmtDay(to)}`;
}

/** Longest range a report accepts (keeps pages quick). */
export const MAX_RANGE_DAYS = 3 * 366;

/**
 * Read the period from a page's search params: `period` (a preset), or `from`/`to` (custom),
 * or the older `days=7|30|90` links. Falls back to `fallback`.
 */
export function resolvePeriod(sp: { period?: string; from?: string; to?: string; days?: string }, today: string,
  fallback: Exclude<PeriodPreset, "custom"> = "last_30_days"): Period {
  let preset: PeriodPreset = fallback;
  let from: string, to: string;
  const p = sp.period as PeriodPreset | undefined;
  if (p && p !== "custom" && p in PERIOD_PRESETS) {
    preset = p;
    ({ from, to } = presetDates(p, today));
  } else if (isDate(sp.from) || isDate(sp.to)) {
    preset = "custom";
    to = isDate(sp.to) ? sp.to : today;
    from = isDate(sp.from) ? sp.from : add(to, -29);
    if (from > to) [from, to] = [to, from];
    if (Date.parse(to) - Date.parse(from) > MAX_RANGE_DAYS * DAY) from = add(to, -(MAX_RANGE_DAYS - 1));
  } else if (["7", "30", "90"].includes(sp.days ?? "")) {
    preset = `last_${sp.days}_days` as PeriodPreset;
    ({ from, to } = presetDates(preset as Exclude<PeriodPreset, "custom">, today));
  } else {
    ({ from, to } = presetDates(fallback, today));
  }
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY) + 1;
  const name = preset === "custom" ? "" : `${PERIOD_PRESETS[preset]}: `;
  return { preset, from, to, days, label: `${name}${rangeLabel(from, to)}` };
}

/** Search params that reproduce a period (for links and exports). */
export function periodParams(p: Period): Record<string, string> {
  return p.preset === "custom" ? { from: p.from, to: p.to } : { period: p.preset };
}
