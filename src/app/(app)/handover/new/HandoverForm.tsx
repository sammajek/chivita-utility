"use client";

import { useActionState, useState } from "react";
import { PhCapture } from "@/components/PhCapture";
import { HANDOVER_GROUPS, MACHINE_STATUS, PH_FIELDS, type HandoverContent, type MachineItem, type MachineStatus } from "@/lib/handover";
import { submitHandover, type Msg } from "../actions";

const Field = ({ name, label, value, rows = 1, mode, suffix, required = true, placeholder }: { name: string; label: string; value: string; rows?: number; mode?: "numeric" | "decimal"; suffix?: string; required?: boolean; placeholder?: string }) => (
  <label className="block">
    <span className="text-xs font-medium text-gray-600">{label}{required ? " *" : ""}</span>
    {rows > 1 ? <textarea name={name} defaultValue={value} rows={rows} required={required} placeholder={placeholder} className="input text-sm" /> : (
      <span className="relative block">
        <input name={name} defaultValue={value} inputMode={mode} required={required} placeholder={placeholder} pattern={mode === "numeric" ? "[0-9]*" : mode === "decimal" ? "[0-9]+([.,][0-9]+)?\\s*%?" : undefined} className={`input text-sm ${suffix ? "pr-10" : ""}`} />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-semibold text-gray-500">{suffix}</span>}
      </span>
    )}
  </label>
);

const TONE: Record<string, string> = { running: "border-green-600 bg-green-600 text-snow", standby: "border-brand bg-brand text-on-brand", fault: "border-crit bg-crit text-on-brand" };

/** One machine with tick-boxes Running / Standby / Maint.-fault (one at a time; tap again to clear). */
function MachineRow({ prefix, item }: { prefix: string; item: MachineItem }) {
  const [st, setSt] = useState<MachineStatus>(item.status);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <input type="hidden" name={`${prefix}:${item.code}`} value={st} />
      <input type="hidden" name={`${prefix}-name:${item.code}`} value={item.name} />
      <span className="min-w-0 text-sm"><b>{item.code}</b> <span className="text-gray-500">{item.name}</span></span>
      <div className="flex gap-1" role="group" aria-label={`${item.code} status`}>
        {MACHINE_STATUS.map((m) => {
          const on = st === m.v;
          return (
            <button key={m.v} type="button" aria-pressed={on} onClick={() => setSt(on ? "" : m.v)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${on ? TONE[m.v] : "border-gray-300 bg-white text-gray-700"}`}>
              <span aria-hidden className={`inline-flex h-4 w-4 items-center justify-center rounded border ${on ? "border-white" : "border-gray-400"}`}>{on ? "✓" : ""}</span>
              {m.label}
            </button>
          );
        })}
      </div>
    </li>
  );
}

function MachineGroup({ prefix, label, items, note }: { prefix: string; label: string; items: MachineItem[]; note: string }) {
  return (
    <div className="py-3">
      <b className="text-sm">{label}</b>
      <ul className="divide-y divide-gray-100">{items.map((i) => <MachineRow key={i.code} prefix={prefix} item={i} />)}</ul>
      <Field name={`${prefix}-note`} label="Maintenance / fault details (required if any machine is on fault)" value={note} required={false} />
    </div>
  );
}

/** The UTILITY HANDOVER REPORT for the whole shift, pre-filled from the app; submitting it checks the writer out. */
export function HandoverForm({ prefill, checklist, openFlags }: { prefill: Omit<HandoverContent, "checklist">; checklist: string[]; openFlags: number }) {
  const [state, action, pending] = useActionState<Msg, FormData>(submitHandover, {});
  const [answers, setAnswers] = useState<Record<number, string>>({});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="checklist_items" value={JSON.stringify(checklist)} />
      <section className="card space-y-1">
        <h2 className="section-title">Equipment</h2>
        <p className="text-xs text-gray-500">Ticked from the equipment states in the app. Tap to correct: Running, Standby or Maintenance / fault (tap again to clear).</p>
        <div className="divide-y">
          {HANDOVER_GROUPS.map((g) => {
            const gs = prefill.groups[g.key];
            return gs?.items?.length
              ? <MachineGroup key={g.key} prefix={`m:${g.key}`} label={g.label} items={gs.items} note={gs.note ?? ""} />
              : (
                <div key={g.key} className="grid gap-2 py-3 sm:grid-cols-[9rem_1fr_1fr_1fr] sm:items-start">
                  <b className="pt-5 text-sm">{g.label}</b>
                  <Field name={`g:${g.key}:running`} label="Running" value={gs?.running ?? ""} placeholder="Codes, or None" />
                  <Field name={`g:${g.key}:standby`} label="Standby" value={gs?.standby ?? ""} placeholder="Codes, or None" />
                  <Field name={`g:${g.key}:faults`} label="Maintenance / Faults" value={gs?.faults ?? ""} placeholder="Details, or None" />
                </div>
              );
          })}
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">Fuel Usage (PNG / CNG / Diesel)</h2>
        <Field name="fuel" label="Fuel used this shift (PNG / CNG / Diesel), from the 07:00 report where available" value={prefill.fuel} rows={2} />
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">Water Treatment Plant</h2>
        {prefill.wtp.items?.length ? <MachineGroup prefix="w" label="Other Water Treatment Equipment" items={prefill.wtp.items} note={prefill.wtp.note ?? ""} /> : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field name="wtp:standby" label="Standby" value={prefill.wtp.standby} placeholder="Codes, or None" />
            <Field name="wtp:faults" label="Maintenance / Faults" value={prefill.wtp.faults} placeholder="Details, or None" />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field name="wtp:raw_count" label="No. of Raw Water Pumps Running" value={prefill.wtp.raw_count ?? ""} mode="numeric" />
          <Field name="wtp:treated_count" label="No. of Treated Water Pumps Running" value={prefill.wtp.treated_count ?? ""} mode="numeric" />
          <Field name="wtp:raw_level" label="Water Level – Raw Water (%)" value={prefill.wtp.raw_level} mode="decimal" suffix="%" />
          <Field name="wtp:treated_level" label="Water Level – Treated Water (%)" value={prefill.wtp.treated_level} mode="decimal" suffix="%" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {PH_FIELDS.map((p) => <PhCapture key={p.key} name={`wtp:${p.key}`} field={p.key} label={p.label} />)}
        </div>
        <p className="text-xs text-gray-500">Photograph each pH meter reading with the camera: the number is read from the photo and locked. If it can’t be read, type it; the photo stays with the handover as the reference.</p>
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">Caustic Mixing</h2>
        <Field name="caustic" label="Status / Quantity Mixed (Write “None” if None)" value={prefill.caustic} rows={2} />
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">End-of-Shift Checklist</h2>
        <p className="text-xs text-gray-500">{openFlags} open flag(s) will be passed on with this handover.</p>
        <ul className="divide-y">
          {checklist.map((item, i) => (
            <li key={item} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{item}</span>
                <div className="flex gap-1">
                  {[["yes", "Yes"], ["no", "No"], ["na", "N/A"]].map(([v, l]) => (
                    <label key={v} className={`tab cursor-pointer ${answers[i] === v ? (v === "no" ? "border-crit bg-crit text-on-brand" : "tab-on") : ""}`}>
                      <input type="radio" name={`ck:${i}`} value={v} required className="sr-only" onChange={() => setAnswers({ ...answers, [i]: v })} />{l}
                    </label>
                  ))}
                </div>
              </div>
              {answers[i] === "no" && <input name={`cn:${i}`} className="input text-sm" placeholder="What is outstanding and who is following up? *" required minLength={3} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">Footnote</h2>
        <textarea name="footnote" rows={4} className="input" placeholder="Anything else the next shift must know: jobs in progress, vendor visits, safety issues…" />
      </section>

      {state.error && (
        <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-crit">
          <p className="font-semibold">{state.error}</p>
          {state.missing && <ul className="mt-1 list-disc pl-5">{state.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
        </div>
      )}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Submitting…" : "Submit the Shift Handover and Check Out"}</button>
    </form>
  );
}
