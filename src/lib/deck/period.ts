import { PERIOD_PRESETS, presetDates, type PeriodPreset } from "@/lib/period";

/** Rolling periods a saved / scheduled deck can use (every report preset except custom dates). */
const { custom: _custom, ...rolling } = PERIOD_PRESETS;
void _custom;
export const PERIODS = rolling;
export type Period = Exclude<PeriodPreset, "custom">;

/** Inclusive from/to dates (YYYY-MM-DD) for a rolling period, relative to `today` (Lagos log date). */
export function periodDates(period: Period, today: string): { from: string; to: string } {
  return presetDates(period, today);
}
