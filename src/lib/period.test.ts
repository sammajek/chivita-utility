import { describe, expect, it } from "vitest";
import { presetDates, resolvePeriod } from "./period";

const today = "2026-12-25"; // a Friday

describe("report periods", () => {
  it("works out weeks, months, quarters and years", () => {
    expect(presetDates("this_week", today)).toEqual({ from: "2026-12-21", to: today });
    expect(presetDates("last_week", today)).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(presetDates("month_to_date", today)).toEqual({ from: "2026-12-01", to: today });
    expect(presetDates("last_month", today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(presetDates("quarter_to_date", today)).toEqual({ from: "2026-10-01", to: today });
    expect(presetDates("last_quarter", today)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(presetDates("year_to_date", today)).toEqual({ from: "2026-01-01", to: today });
    expect(presetDates("last_year", today)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(presetDates("last_12_months", today)).toEqual({ from: "2026-01-01", to: today });
    expect(presetDates("last_month", "2027-01-10")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetDates("last_quarter", "2027-02-10")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });

  it("reads custom ranges, old links and bad input", () => {
    expect(resolvePeriod({ from: "2026-03-01", to: "2026-03-31" }, today)).toMatchObject({ preset: "custom", days: 31 });
    expect(resolvePeriod({ from: "2026-03-31", to: "2026-03-01" }, today)).toMatchObject({ from: "2026-03-01", to: "2026-03-31" });
    expect(resolvePeriod({ days: "7" }, today)).toMatchObject({ preset: "last_7_days", from: "2026-12-19", days: 7 });
    expect(resolvePeriod({ period: "nonsense" }, today, "last_90_days")).toMatchObject({ preset: "last_90_days", days: 90 });
    expect(resolvePeriod({ period: "last_month" }, today).label).toBe("Last Month: 1 Nov – 30 Nov 2026");
  });
});
