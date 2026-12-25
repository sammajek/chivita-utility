/** Equipment groups on the UTILITY HANDOVER REPORT sheet, in its order, mapped to equipment categories / names. */
export const HANDOVER_GROUPS: { key: string; label: string; cats: string[]; nameHas?: string }[] = [
  { key: "Compressors", label: "Compressors", cats: ["Air Compressors"] },
  { key: "Dryer", label: "Dryer", cats: ["Air Dryers"] },
  { key: "Chiller", label: "Chiller", cats: ["Chillers"] },
  { key: "Cooling tower", label: "Cooling Tower", cats: ["Chillers"], nameHas: "Cooling Tower" },
  { key: "Boiler", label: "Boiler", cats: ["Boilers"] },
  { key: "Fire hydrant", label: "Fire Hydrant", cats: [] },
  { key: "Borehole", label: "Borehole", cats: ["Boreholes"] },
  { key: "Degasser", label: "Degasser", cats: ["Degassers"] },
];

/** Tick-box choices for each machine on the handover. */
export const MACHINE_STATUS = [
  { v: "running", label: "Running" },
  { v: "standby", label: "Standby" },
  { v: "fault", label: "Maint. / Fault" },
] as const;
export type MachineStatus = (typeof MACHINE_STATUS)[number]["v"] | "";

export interface MachineItem { code: string; name: string; status: MachineStatus }
export interface GroupStatus { running: string; standby: string; faults: string; items?: MachineItem[]; note?: string }
export interface HandoverContent {
  groups: Record<string, GroupStatus>;
  fuel: string;
  wtp: { raw_running: string; treated_running: string; standby: string; ph: string; raw_level: string; treated_level: string; faults: string;
    items?: MachineItem[]; note?: string;
    /** number of raw / treated water pumps running, and pH of raw / treated water (template fields) */
    raw_count?: string; treated_count?: string; ph_raw?: string; ph_treated?: string;
    /** photo of the pH meter for each reading, and whether the value was read from it (locked) or typed */
    ph_raw_photo?: string; ph_treated_photo?: string; ph_raw_source?: "ocr" | "manual"; ph_treated_source?: "ocr" | "manual" };
  caustic: string;
  checklist: Record<string, { answer: "yes" | "no" | "na"; note?: string }>;
}

/** Summary strings in the template's columns from the ticked machines (plus the fault note). */
export function summarise(items: MachineItem[], note: string) {
  const codes = (s: MachineStatus) => items.filter((i) => i.status === s).map((i) => i.code).join(", ");
  return { running: codes("running"), standby: codes("standby"), faults: [codes("fault"), note].filter(Boolean).join(" – ") };
}

export type ShiftKey = { shiftDate: string; shift: "day" | "night" };
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const nextShift = ({ shiftDate, shift }: ShiftKey): ShiftKey =>
  shift === "day" ? { shiftDate, shift: "night" } : { shiftDate: plusDays(shiftDate, 1), shift: "day" };
export const prevShift = ({ shiftDate, shift }: ShiftKey): ShiftKey =>
  shift === "night" ? { shiftDate, shift: "day" } : { shiftDate: plusDays(shiftDate, -1), shift: "night" };

/** pH readings on the handover: each needs a live photo of the meter; the value is locked when OCR read it. */
export const PH_FIELDS = [
  { key: "ph_raw", label: "pH – Raw Water" },
  { key: "ph_treated", label: "pH – Treated Water" },
] as const;
export type PhKey = (typeof PH_FIELDS)[number]["key"];

/** First pH-like number (0–14, up to 2 decimals) in OCR text; commas read as decimal points. */
export function phFromOcr(text: string): string | null {
  const toks = text.replace(/,/g, ".").replace(/[oO]/g, "0").match(/\d{1,2}(?:\.\d{1,2})?/g) ?? [];
  for (const t of toks) {
    let v = Number(t);
    if (!t.includes(".") && t.length === 2 && v > 14) v = v / 10;        // "72" on a meter with a faint decimal point = 7.2
    if (v > 0 && v <= 14) return String(Math.round(v * 100) / 100);
  }
  return null;
}

const blank = (v?: string) => !v || !v.trim();
const num = (v?: string) => (blank(v) ? NaN : Number(v!.replace("%", "").trim()));

/** Everything a handover must have before it can be submitted. Returns the missing / wrong items (empty = complete). */
export function handoverProblems(c: Omit<HandoverContent, "checklist">, photos: Partial<Record<PhKey, string>>): string[] {
  const out: string[] = [];
  for (const g of HANDOVER_GROUPS) {
    const gs = c.groups[g.key];
    if (!gs) continue;
    if (gs.items?.length) {
      const unticked = gs.items.filter((i) => !i.status).map((i) => i.code);
      if (unticked.length) out.push(`${g.label}: tick Running, Standby or Maint./fault for ${unticked.join(", ")}`);
      if (gs.items.some((i) => i.status === "fault") && blank(gs.note)) out.push(`${g.label}: describe the maintenance / fault`);
    } else if (blank(gs.running) && blank(gs.standby) && blank(gs.faults)) {
      out.push(`${g.label}: fill in Running / Standby / Faults (write “None” if there is nothing)`);
    }
  }
  if (blank(c.fuel)) out.push("Fuel usage");
  if (c.wtp.items?.length) {
    const unticked = c.wtp.items.filter((i) => !i.status).map((i) => i.code);
    if (unticked.length) out.push(`Water treatment: tick a status for ${unticked.join(", ")}`);
    if (c.wtp.items.some((i) => i.status === "fault") && blank(c.wtp.note)) out.push("Water treatment: describe the maintenance / fault");
  }
  const count = (v: string | undefined, label: string) => {
    const n = num(v);
    if (!Number.isInteger(n) || n < 0 || n > 50) out.push(`${label} (a whole number)`);
  };
  count(c.wtp.raw_count, "No. of raw water pumps running");
  count(c.wtp.treated_count, "No. of treated water pumps running");
  for (const p of PH_FIELDS) {
    const n = num(c.wtp[p.key]);
    if (!(n > 0 && n <= 14)) out.push(`${p.label} (0–14)`);
    if (!photos[p.key]) out.push(`${p.label}: take a photo of the pH meter`);
  }
  for (const [k, label] of [["raw_level", "Water level – raw water"], ["treated_level", "Water level – treated water"]] as const) {
    const n = num(c.wtp[k]);
    if (!(n >= 0 && n <= 100)) out.push(`${label} (0–100 %)`);
  }
  if (blank(c.caustic)) out.push("Caustic mixing");
  return out;
}
