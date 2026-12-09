"use client";
import { useEffect, useState } from "react";
import { Loader2, SkipForward, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { QUEUE_COLUMNS, QueueRow } from "@/lib/queue";

const STATUS_LABEL: Record<string, string> = { waiting: "ממתין/ה", active: "בתור עכשיו", shooting: "מצטלם/ת" };

/** Live view of the camera queue with skip / clear controls. */
export default function QueuePanel({ pin, eventId }: { pin: string; eventId: number }) {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabase();
    let alive = true;
    const load = async () => {
      const { data } = await sb.from("booth_queue").select(QUEUE_COLUMNS).eq("event_id", eventId)
        .in("status", ["waiting", "active", "shooting"]).order("created_at", { ascending: true });
      if (alive && data) setRows(data as QueueRow[]);
    };
    load();
    const ch = sb.channel(`admin-queue-${eventId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_queue", filter: `event_id=eq.${eventId}` }, () => load())
      .subscribe((s) => s === "SUBSCRIBED" && load());
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); sb.removeChannel(ch); };
  }, [eventId]);

  const act = async (action: "skip" | "clear") => {
    if (action === "clear" && !confirm("לנקות את כל התור?")) return;
    setBusy(action); setErr(null);
    try {
      const r = await fetch("/api/admin/queue", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, action, event: eventId }) });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  const current = rows.find((r) => r.status !== "waiting");
  return (
    <div className="space-y-3 rounded-xl bg-slate-50 p-3">
      <div className="flex items-center justify-between text-sm">
        <span className="font-bold text-slate-700">בתור עכשיו: {rows.length}</span>
        <div className="flex gap-1.5">
          <button onClick={() => act("skip")} disabled={!current || !!busy} className="btn bg-white px-3 py-1.5 text-xs text-slate-700 ring-1 ring-slate-200">
            {busy === "skip" ? <Loader2 className="size-3.5 animate-spin" /> : <SkipForward className="size-3.5" />} דלג על התור הנוכחי
          </button>
          <button onClick={() => act("clear")} disabled={!rows.length || !!busy} className="btn bg-white px-3 py-1.5 text-xs text-rose-600 ring-1 ring-slate-200">
            {busy === "clear" ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} ניקוי התור
          </button>
        </div>
      </div>
      {err && <p className="text-xs text-rose-600">{err}</p>}
      {rows.length ? (
        <ol className="max-h-48 space-y-1 overflow-y-auto text-sm">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5">
              <span>{i + 1}. {r.name || "אורח/ת"}</span>
              <span className={`text-xs ${r.status === "waiting" ? "text-slate-400" : "font-bold text-violet-600"}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-center text-xs text-slate-400">התור ריק</p>}
    </div>
  );
}
