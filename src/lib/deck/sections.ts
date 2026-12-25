/** Deck sections and the ready-made templates that combine them (CLAUDE.md module 9). */
export const SECTIONS = {
  summary: "Summary: Key Figures",
  downtime: "Downtime: Pareto and Main Events",
  rca: "RCA Status and Actions",
  readings: "Equipment Register Compliance",
  pm: "Preventive Maintenance Adherence",
  amc: "AMC Compliance",
  consumption: "Energy & Consumption",
  water: "Water Quality & Calibration",
  engineers: "Engineer KPIs",
  training: "Training",
} as const;
export type SectionKey = keyof typeof SECTIONS;
export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[];

export const TEMPLATES: Record<string, { name: string; days: number; sections: SectionKey[] }> = {
  weekly: { name: "Weekly Utility Review", days: 7, sections: ["summary", "downtime", "readings", "pm", "consumption", "water"] },
  monthly: { name: "Monthly Management Report", days: 30, sections: ["summary", "downtime", "rca", "readings", "pm", "amc", "consumption", "water", "engineers", "training"] },
  downtime: { name: "Downtime & RCA", days: 30, sections: ["summary", "downtime", "rca"] },
  pmamc: { name: "PM & AMC Compliance", days: 30, sections: ["pm", "amc"] },
  energy: { name: "Energy & Consumption", days: 30, sections: ["consumption"] },
  people: { name: "Engineer Performance", days: 30, sections: ["engineers", "training"] },
  custom: { name: "Custom Deck", days: 7, sections: [] },
};

export interface DeckScope {
  template: string;
  title: string;
  from: string; // YYYY-MM-DD (Lagos), inclusive
  to: string; // YYYY-MM-DD (Lagos), inclusive
  area: "" | "U1" | "U2";
  sections: SectionKey[];
  commentary: Partial<Record<SectionKey, string>>;
}
