import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfile, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { namesFor } from "@/lib/data/pm";
import { HANDOVER_GROUPS, nextShift, type HandoverContent } from "@/lib/handover";
import { formatLagos, SHIFT_LABELS } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { Logo } from "@/components/Logo";
import { PrintButton } from "@/components/PrintButton";
import { addHandoverNote, receiveHandover, signHandover } from "../actions";

export const dynamic = "force-dynamic";

const ANSWER = { yes: "Yes", no: "No", na: "N/A" } as const;

/** One handover in the template's layout (printable), with acknowledge / sign. */
export default async function HandoverView({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireProfile();
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("handovers").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const h = data as { id: string; shift_date: string; shift: "day" | "night"; areas: string[]; content: HandoverContent; footnote: string | null;
    open_flags: number | null; recorded_by_id: string; recorded_at: string; received_by: string | null; received_at: string | null; received_note: string | null;
    manager_by: string | null; manager_at: string | null; manager_note: string | null; on_duty: string[] | null };
  const nx = nextShift({ shiftDate: h.shift_date, shift: h.shift });
  const [{ data: nd }, { data: mineSessions }] = await Promise.all([
    supabase.from("handover_notes").select("id, kind, note, recorded_by_id, recorded_at").eq("handover_id", h.id).order("recorded_at"),
    supabase.from("duty_sessions").select("shift_date, shift").eq("profile_id", profile.id).in("shift_date", [h.shift_date, nx.shiftDate]),
  ]);
  const notes = (nd ?? []) as { id: string; kind: "ack" | "addendum"; note: string | null; recorded_by_id: string; recorded_at: string }[];
  const mine = (mineSessions ?? []) as { shift_date: string; shift: string }[];
  const onThisShift = mine.some((m) => m.shift_date === h.shift_date && m.shift === h.shift);
  const onNextShift = mine.some((m) => m.shift_date === nx.shiftDate && m.shift === nx.shift);
  const acks = notes.filter((n) => n.kind === "ack");
  const addenda = notes.filter((n) => n.kind === "addendum");
  const team = h.on_duty?.length ? h.on_duty : [h.recorded_by_id];
  const names = await namesFor([h.recorded_by_id, h.received_by, h.manager_by, ...team, ...notes.map((n) => n.recorded_by_id)]);
  const c = h.content;
  const cell = (v: string | undefined) => (v && v.trim() ? v : "—");
  // pH meter photos taken with the handover (signed links, 12 h)
  const phIds = [c.wtp?.ph_raw_photo, c.wtp?.ph_treated_photo].filter((x): x is string => !!x);
  const { data: phRows } = phIds.length ? await supabase.from("handover_photos").select("id, path").in("id", phIds) : { data: [] };
  const phUrl = new Map<string, string>();
  for (const r of (phRows ?? []) as { id: string; path: string }[]) {
    const { data: sg } = await supabase.storage.from("evidence").createSignedUrl(r.path, 12 * 3600);
    if (sg?.signedUrl) phUrl.set(r.id, sg.signedUrl);
  }
  const ph = (k: "ph_raw" | "ph_treated") => {
    const photo = c.wtp?.[`${k}_photo`], src = c.wtp?.[`${k}_source`], url = photo ? phUrl.get(photo) : undefined;
    return (
      <>
        {cell(c.wtp?.[k])}
        {src && <span className={`ml-1 rounded px-1 text-[10px] font-semibold ${src === "ocr" ? "bg-green-100 text-ok" : "bg-amber-100 text-warn"}`}>{src === "ocr" ? "read from photo" : "typed, photo attached"}</span>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <a href={url} target="_blank" rel="noreferrer" className="mt-1 block"><img src={url} alt={`pH meter photo (${k === "ph_raw" ? "raw" : "treated"} water)`} className="max-h-32 rounded border border-gray-200" /></a>}
      </>
    );
  };
  const pctCell = (v: string | undefined) => (v && v.trim() ? (v.includes("%") ? v : `${v.trim()} %`) : "—");
  const canAck = onNextShift && !acks.some((a) => a.recorded_by_id === profile.id);
  const canSign = !h.manager_at && can(profile, "shift_manager_tasks");

  return (
    <div className="space-y-4">
      <Link href="/handover" className="no-print text-sm text-brand">← Handover notes</Link>
      <div className="card space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold uppercase tracking-wide">Utility Handover Report</h1>
            <p className="text-sm">Date: <b>{h.shift_date}</b> · Duty: <b>{SHIFT_LABELS[h.shift]}</b> · {h.areas.map((a) => (a === "U1" ? "Utility 1" : "Utility 2")).join(" & ")}</p>
            <p className="text-sm">On duty: <b>{team.map((t) => names.get(t) ?? "—").join(", ")}</b></p>
            <PrintButton />
          </div>
          <Logo height={36} />
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th className="w-40">Equipment</th><th>Running</th><th>Standby</th><th>Maintenance / Faults</th></tr></thead>
            <tbody>
              {HANDOVER_GROUPS.map((g) => (
                <tr key={g.key}>
                  <td className="font-semibold">{g.label}</td>
                  <td>{cell(c.groups?.[g.key]?.running)}</td><td>{cell(c.groups?.[g.key]?.standby)}</td>
                  <td className={c.groups?.[g.key]?.faults ? "text-crit" : ""}>{cell(c.groups?.[g.key]?.faults)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div><h2 className="section-title">Fuel Usage (PNG / CNG / Diesel)</h2><p className="text-sm">{cell(c.fuel)}</p></div>
          <div><h2 className="section-title">Caustic Mixing</h2><p className="text-sm">{cell(c.caustic)}</p></div>
        </div>

        <div>
          <h2 className="section-title">Water Treatment Plant</h2>
          <dl className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
            {c.wtp?.raw_count !== undefined ? (<>
              <div><dt className="text-xs text-gray-500">No. of raw water pumps running</dt><dd>{cell(c.wtp?.raw_count)}</dd></div>
              <div><dt className="text-xs text-gray-500">No. of treated water pumps running</dt><dd>{cell(c.wtp?.treated_count)}</dd></div>
              <div><dt className="text-xs text-gray-500">Standby</dt><dd>{cell(c.wtp?.standby)}</dd></div>
              <div><dt className="text-xs text-gray-500">pH – raw water</dt><dd>{ph("ph_raw")}</dd></div>
              <div><dt className="text-xs text-gray-500">pH – treated water</dt><dd>{ph("ph_treated")}</dd></div>
            </>) : (<>
              <div><dt className="text-xs text-gray-500">Raw water pump running</dt><dd>{cell(c.wtp?.raw_running)}</dd></div>
              <div><dt className="text-xs text-gray-500">Treated water pump running</dt><dd>{cell(c.wtp?.treated_running)}</dd></div>
              <div><dt className="text-xs text-gray-500">Standby</dt><dd>{cell(c.wtp?.standby)}</dd></div>
              <div><dt className="text-xs text-gray-500">pH</dt><dd>{cell(c.wtp?.ph)}</dd></div>
            </>)}
            <div><dt className="text-xs text-gray-500">Water level – raw water</dt><dd>{pctCell(c.wtp?.raw_level)}</dd></div>
            <div><dt className="text-xs text-gray-500">Water level – treated water</dt><dd>{pctCell(c.wtp?.treated_level)}</dd></div>
            <div className="sm:col-span-3"><dt className="text-xs text-gray-500">Maintenance / faults</dt><dd className={c.wtp?.faults ? "text-crit" : ""}>{cell(c.wtp?.faults)}</dd></div>
          </dl>
        </div>

        <div>
          <h2 className="section-title">End-of-Shift Checklist</h2>
          <ul className="mt-1 divide-y text-sm">
            {Object.entries(c.checklist ?? {}).map(([item, a]) => (
              <li key={item} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>{item}{a.note && <span className="block text-xs text-gray-600">{a.note}</span>}</span>
                <b className={a.answer === "no" ? "text-crit" : a.answer === "yes" ? "text-ok" : "text-gray-500"}>{ANSWER[a.answer] ?? a.answer}</b>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-gray-500">{h.open_flags ?? 0} open flag(s) were passed on.</p>
        </div>

        <div><h2 className="section-title">Footnote</h2><p className="whitespace-pre-line text-sm">{cell(h.footnote ?? undefined)}</p></div>

        {addenda.length > 0 && (
          <div>
            <h2 className="section-title">Notes Added by the Shift</h2>
            <ul className="mt-1 space-y-1 text-sm">
              {addenda.map((n) => <li key={n.id}><b>{names.get(n.recorded_by_id) ?? "—"}</b> <span className="text-xs text-gray-500">{formatLagos(n.recorded_at)}</span><p className="whitespace-pre-line">{n.note}</p></li>)}
            </ul>
          </div>
        )}

        <div className="grid gap-6 border-t pt-4 text-sm sm:grid-cols-3">
          <div><span className="text-xs text-gray-500">Written by (outgoing shift)</span><b className="block">{names.get(h.recorded_by_id) ?? "—"}</b><span className="text-xs">{formatLagos(h.recorded_at)}</span></div>
          <div><span className="text-xs text-gray-500">Acknowledged by (next shift: {SHIFT_LABELS[nx.shift]} {nx.shiftDate})</span>
            {acks.length ? acks.map((a) => (
              <span key={a.id} className="block"><b>{names.get(a.recorded_by_id) ?? "—"}</b> <span className="text-xs">{formatLagos(a.recorded_at)}{a.note ? ` · ${a.note}` : ""}</span></span>
            )) : h.received_at
              ? <span className="block"><b>{names.get(h.received_by ?? "") ?? "—"}</b> <span className="text-xs">{formatLagos(h.received_at)}</span></span>
              : <b className="block text-warn">Not yet</b>}</div>
          <div><span className="text-xs text-gray-500">Manager</span><b className="block">{h.manager_at ? names.get(h.manager_by ?? "") : "—"}</b>
            {h.manager_at && <span className="text-xs">{formatLagos(h.manager_at)}{h.manager_note ? ` · ${h.manager_note}` : ""}</span>}</div>
        </div>
      </div>

      {onThisShift && !acks.length && (
        <ActionForm action={addHandoverNote} submit="Add note" className="no-print card flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={h.id} />
          <input name="note" required minLength={5} className="input max-w-xl py-2" placeholder="Something to add for the next shift (you were on this shift)" />
        </ActionForm>
      )}
      {canAck && (
        <ActionForm action={receiveHandover} submit="I have read this handover (acknowledge)" className="no-print card flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={h.id} /><input name="note" className="input max-w-md py-2" placeholder="Comment (optional)" />
        </ActionForm>
      )}
      {canSign && (
        <ActionForm action={signHandover} submit="Sign as manager" className="no-print card flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={h.id} /><input name="note" className="input max-w-md py-2" placeholder="Comment (optional)" />
        </ActionForm>
      )}
    </div>
  );
}
