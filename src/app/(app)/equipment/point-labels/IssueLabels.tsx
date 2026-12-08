"use client";

import { useActionState } from "react";
import { Logo } from "@/components/Logo";
import { issuePointLabels, type PointLabels } from "./actions";

export function IssueLabels({ ids, labelled }: { ids: string[]; labelled: number }) {
  const [s, action, pending] = useActionState<PointLabels, FormData>(issuePointLabels, {});
  return (
    <div className="space-y-3">
      <form action={action} className="no-print card space-y-2">
        <p className="text-sm text-gray-600">Each label carries a secret code: scanning it at the component starts a photo check. Once a component has a label,
          its PM can only be ticked after the check is done. Issuing again makes the old labels stop working, so print and replace them.</p>
        <p className="text-xs text-gray-500">{labelled} of {ids.length} components shown already have a label.</p>
        {ids.map((id) => <input key={id} type="hidden" name="point" value={id} />)}
        <button className="btn-secondary btn-sm" disabled={pending || !ids.length}
          onClick={(e) => { if (labelled && !confirm("Old labels of these components will stop working. Continue?")) e.preventDefault(); }}>
          {pending ? "…" : `Issue labels for these ${ids.length} components`}
        </button>
        {s.error && <p className="text-sm text-crit">{s.error}</p>}
        {s.labels && <p className="text-sm text-ok">Labels ready below. Print this page now: the codes are shown only once.</p>}
      </form>
      {s.labels && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
          {s.labels.map((l) => (
            <div key={l.id} className="flex break-inside-avoid items-center gap-2 rounded border-2 border-brand-blue p-2">
              <div className="h-24 w-24 shrink-0" dangerouslySetInnerHTML={{ __html: l.svg }} />
              <div className="min-w-0 text-sm">
                <Logo height={16} />
                <b className="mt-1 block text-base">{l.asset}</b>
                <span className="block leading-tight">{l.name}</span>
                <span className="text-xs text-gray-500">Scan: before &amp; after photos{l.area ? ` · ${l.area}` : ""}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
