import Link from "next/link";
import { requireCap } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadPeople, type Person } from "@/lib/data/people";
import { ActionForm } from "@/components/ActionForm";
import { saveTemplate } from "../meeting-actions";

export const dynamic = "force-dynamic";

type Tpl = { id: string; title: string; frequency: string; area: string | null; venue: string | null; usual_time: string | null; agenda: string | null; chair_id: string | null; active: boolean; members: { profile_id: string }[] };

function Fields({ t, people }: { t?: Tpl; people: Person[] }) {
  const members = new Set(t?.members.map((m) => m.profile_id) ?? []);
  return (
    <>
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-2 sm:grid-cols-3">
        <input name="title" defaultValue={t?.title} className="input py-2 sm:col-span-2" placeholder="Title, e.g. Utility morning meeting" required minLength={3} />
        <select name="frequency" defaultValue={t?.frequency ?? "daily"} className="input py-2">
          <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="ad_hoc">As Needed</option>
        </select>
        <input name="venue" defaultValue={t?.venue ?? ""} className="input py-2" placeholder="Venue" />
        <input type="time" name="usual_time" defaultValue={t?.usual_time?.slice(0, 5) ?? ""} className="input py-2" />
        <select name="area" defaultValue={t?.area ?? ""} className="input py-2"><option value="">Both Areas</option><option value="U1">Utility 1</option><option value="U2">Utility 2</option></select>
        <select name="chair_id" defaultValue={t?.chair_id ?? ""} className="input py-2 sm:col-span-3"><option value="">Chair…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
      </div>
      <textarea name="agenda" defaultValue={t?.agenda ?? ""} rows={4} className="input" placeholder={"Standing agenda, e.g.\n1. Safety\n2. Plant status and breakdowns\n3. PM due today\n4. Open actions"} />
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-gray-600">Members (Listed for Attendance Every Time)</legend>
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {people.map((p) => (
            <label key={p.id} className="flex min-h-10 items-center gap-2 rounded border border-gray-200 px-2 text-sm">
              <input type="checkbox" name="member" value={p.id} defaultChecked={members.has(p.id)} className="h-5 w-5" />{p.full_name}
              <span className="text-xs text-gray-400">{p.role.replace("_", " ")}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {t && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={t.active} /> In use</label>}
    </>
  );
}

/** Meeting templates: title, frequency, agenda and members, so a meeting is never set up from scratch. */
export default async function TemplatesPage() {
  await requireCap("engineer_tasks");
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("meeting_templates").select("id, title, frequency, area, venue, usual_time, agenda, chair_id, active, members:meeting_template_members(profile_id)").order("active", { ascending: false }).order("title"),
    loadPeople(),
  ]);
  const tpls = (data ?? []) as unknown as Tpl[];
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm"><Link href="/meetings" className="text-brand">← Meetings</Link></p>
        <h1 className="page-title">Meeting Templates</h1>
        <p className="page-sub">Set up each regular meeting once: members, chair and standing agenda. Starting a meeting copies them in.</p>
      </div>
      <details className="card" open={tpls.length === 0}>
        <summary className="cursor-pointer font-semibold">New Template</summary>
        <ActionForm action={saveTemplate} submit="Create template" className="mt-3 space-y-3"><Fields people={people} /></ActionForm>
      </details>
      {tpls.map((t) => (
        <details key={t.id} className={`card ${t.active ? "" : "opacity-60"}`}>
          <summary className="cursor-pointer"><b>{t.title}</b> <span className="text-xs text-gray-500">· {t.members.length} members{t.active ? "" : " · not in use"}</span></summary>
          <ActionForm action={saveTemplate} submit="Save template" className="mt-3 space-y-3"><Fields t={t} people={people} /></ActionForm>
        </details>
      ))}
    </div>
  );
}
