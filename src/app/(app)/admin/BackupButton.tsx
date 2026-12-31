"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Page = { rows: unknown[]; next: string | null; count: number };

/** Downloads every table, page by page, into one compressed file on this device, then records the backup. */
export function BackupButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string; progress?: string }>({});

  async function run() {
    setBusy(true);
    setMsg({ progress: "Starting…" });
    try {
      const supabase = createClient();
      const { data: tables, error } = await supabase.rpc("backup_tables");
      if (error) throw new Error(error.message);
      const list = (tables ?? []) as { table_name: string; approx_rows: number }[];
      const started = new Date();
      const parts: string[] = [JSON.stringify({ app: "CHI Utility Ops", format: 1, created_at: started.toISOString(), tables: list.length }).slice(0, -1), ',"data":{'];
      let rows = 0;
      for (let i = 0; i < list.length; i++) {
        const t = list[i].table_name;
        parts.push(`${i ? "," : ""}${JSON.stringify(t)}:[`);
        let after: string | null = null; let first = true;
        for (;;) {
          setMsg({ progress: `Table ${i + 1} of ${list.length}: ${t} (${rows.toLocaleString()} rows so far)` });
          const res = await supabase.rpc("backup_table_page", { p_table: t, p_after: after, p_limit: 2000 } as never);
          if (res.error) throw new Error(`${t}: ${res.error.message}`);
          const page = res.data as Page;
          if (!page.count) break;
          for (const r of page.rows) { parts.push((first ? "" : ",") + JSON.stringify(r)); first = false; }
          rows += page.count;
          after = page.next;
        }
        parts.push("]");
      }
      parts.push("}}");
      setMsg({ progress: "Compressing…" });
      const gz = await new Response(new Blob(parts, { type: "application/json" }).stream().pipeThrough(new CompressionStream("gzip"))).blob();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await gz.arrayBuffer()))).map((b) => b.toString(16).padStart(2, "0")).join("");
      const stamp = started.toLocaleString("sv-SE", { timeZone: "Africa/Lagos" }).replace(" ", "_").replace(/:/g, "").slice(0, 15);
      const name = `chi-utility-backup_${stamp}.json.gz`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(gz); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      const rec = await supabase.rpc("record_backup", { p_file: name, p_tables: list.length, p_rows: rows, p_bytes: gz.size, p_sha256: hash } as never);
      if (rec.error) throw new Error(`The file was downloaded but not recorded: ${rec.error.message}`);
      setMsg({ ok: `Saved ${name} (${(gz.size / 1048576).toFixed(1)} MB, ${rows.toLocaleString()} rows from ${list.length} tables). Copy it to a safe place: a work laptop, OneDrive or a USB stick.` });
      router.refresh();
    } catch (e) {
      setMsg({ error: e instanceof Error ? e.message : "Backup failed. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={run} disabled={busy} className="btn-primary">{busy ? "Backing Up…" : "Download Backup Now"}</button>
      {msg.progress && busy && <p className="text-sm text-gray-600">{msg.progress}</p>}
      {msg.ok && <p className="text-sm text-ok">{msg.ok}</p>}
      {msg.error && <p className="text-sm text-crit">{msg.error}</p>}
    </div>
  );
}
