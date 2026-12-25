import { describe, expect, it } from "vitest";
import { handoverProblems, HANDOVER_GROUPS, nextShift, phFromOcr, prevShift, summarise, type HandoverContent } from "./handover";

describe("handover helpers", () => {
  it("summarises ticked machines into the template's columns", () => {
    const s = summarise([
      { code: "CMP-03", name: "", status: "running" }, { code: "CMP-04", name: "", status: "running" },
      { code: "CMP-05", name: "", status: "standby" }, { code: "CMP-06", name: "", status: "fault" }, { code: "CMP-07", name: "", status: "" },
    ], "oil leak, vendor called");
    expect(s).toEqual({ running: "CMP-03, CMP-04", standby: "CMP-05", faults: "CMP-06 – oil leak, vendor called" });
  });
  it("finds the next and previous shift across midnight and month ends", () => {
    expect(nextShift({ shiftDate: "2026-11-30", shift: "day" })).toEqual({ shiftDate: "2026-11-30", shift: "night" });
    expect(nextShift({ shiftDate: "2026-11-30", shift: "night" })).toEqual({ shiftDate: "2026-12-01", shift: "day" });
    expect(prevShift({ shiftDate: "2026-12-01", shift: "day" })).toEqual({ shiftDate: "2026-11-30", shift: "night" });
  });
});


describe("handover completeness", () => {
  const full = (): Omit<HandoverContent, "checklist"> => ({
    groups: Object.fromEntries(HANDOVER_GROUPS.map((g) => [g.key, { running: "", standby: "", faults: "", items: [{ code: `${g.key}-1`, name: "", status: "running" as const }], note: "" }])),
    fuel: "PNG 1,200 scm", caustic: "50 kg mixed",
    wtp: { raw_running: "2", treated_running: "1", standby: "None", ph: "", raw_level: "80", treated_level: "75", faults: "",
      raw_count: "2", treated_count: "1", ph_raw: "7.2", ph_treated: "7.8" },
  });
  const photos = { ph_raw: "p1", ph_treated: "p2" };
  it("accepts a complete handover", () => expect(handoverProblems(full(), photos)).toEqual([]));
  it("lists every missing figure", () => {
    const c = full();
    c.groups.Boiler.items![0].status = "";
    c.groups.Chiller.items![0].status = "fault";
    c.fuel = " "; c.wtp.ph_treated = "15"; c.wtp.raw_count = "1.5"; c.wtp.treated_level = "";
    expect(handoverProblems(c, { ph_raw: "p1" })).toEqual([
      "Chiller: describe the maintenance / fault",
      "Boiler: tick Running, Standby or Maint./fault for Boiler-1",
      "Fuel usage",
      "No. of raw water pumps running (a whole number)",
      "pH – Treated Water (0–14)",
      "pH – Treated Water: take a photo of the pH meter",
      "Water level – treated water (0–100 %)",
    ]);
  });
  it("reads pH values from meter OCR text", () => {
    expect(phFromOcr("pH 7.21 25.0°C")).toBe("7.21");
    expect(phFromOcr("6,85")).toBe("6.85");
    expect(phFromOcr("72")).toBe("7.2");
    expect(phFromOcr("ATC")).toBeNull();
  });
});
