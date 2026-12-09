"use client";
import { useCallback, useEffect, useState } from "react";
import JSZip from "jszip";
import { Download, ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { displayImage, layoutLabel, PhotoSession } from "@/lib/config";
import { supabase } from "@/lib/supabase";

export default function GalleryTab({ pin, eventId, slug }: { pin: string; eventId: number; slug: string }) {
  const [sessions, setSessions] = useState<PhotoSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  const [withExtras, setWithExtras] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const call = useCallback(async (method: string, body: object = {}) => {
    const r = await fetch("/api/admin/sessions", {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, event: eventId, ...body }),
    });
    const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
    if (!r.ok) throw new Error(d.error);
    return d;
  }, [pin, eventId]);

  // every refresh request bumps `tick`; the fetch effect below ignores answers that arrive after a newer request
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    call("PUT")
      .then((d) => { if (alive) { setSessions(d.sessions); setErr(null); } })
      .catch((e) => { if (alive) setErr((e as Error).message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [call, tick]);

  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`admin-sessions-${eventId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "photo_sessions" }, () => load())
      .subscribe((status) => { if (status === "SUBSCRIBED") load(); }); // catch up after (re)connect

    // tablets/laptops drop websockets when asleep — refetch when we come back.
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", load);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", load);
      sb.removeChannel(ch);
    };
  }, [load, eventId]);

  const del = async (s: PhotoSession) => {
    if (!confirm(`למחוק את הסשן ${s.id}? הפעולה תמחק גם את הקבצים ולא ניתנת לביטול.`)) return;
    setBusyId(s.id);
    try { await call("DELETE", { id: s.id }); setSessions((x) => x.filter((y) => y.id !== s.id)); }
    catch (e) { alert((e as Error).message); }
    finally { setBusyId(null); }
  };

  const downloadZip = async () => {
    const done = sessions.filter((s) => s.final_image_url);
    if (!done.length) return;
    const z = new JSZip();
    const jobs: { name: string; url: string }[] = [];
    done.slice().reverse().forEach((s, i) => {
      const n = String(i + 1).padStart(3, "0");
      jobs.push({ name: `${n}_${s.id}.jpg`, url: displayImage(s)! });
      if (withExtras) {
        if (s.gif_url) jobs.push({ name: `gif/${n}_${s.id}.gif`, url: s.gif_url });
        s.raw_photo_urls.forEach((u, k) => jobs.push({ name: `raw/${n}_${s.id}_${k + 1}.jpg`, url: u }));
      }
    });
    const blessings = done.filter((s) => s.guest_message).map((s) => `[${s.id}] ${s.guest_message}`).join("\n\n");
    if (blessings) z.file("ברכות.txt", "﻿" + blessings);

    setZip({ done: 0, total: jobs.length });
    let i = 0;
    const worker = async () => {
      while (i < jobs.length) {
        const j = jobs[i++];
        try { const r = await fetch(j.url); if (r.ok) z.file(j.name, await r.blob()); } catch { /* skip */ }
        setZip((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const blob = await z.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${slug}-photos-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setZip(null);
  };

  const complete = sessions.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="ml-auto">
          <p className="text-2xl font-black text-slate-800">{complete}</p>
          <p className="text-xs text-slate-500">סשנים באלבום</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={withExtras} onChange={(e) => setWithExtras(e.target.checked)} className="size-4 accent-violet-600" />
          כולל GIF ותמונות בודדות
        </label>
        <button onClick={downloadZip} disabled={!!zip || !complete} className="btn bg-violet-600 text-white">
          {zip ? <><Loader2 className="size-4 animate-spin" /> {zip.done}/{zip.total}</> : <><Download className="size-4" /> הורדת ZIP של כל האירוע</>}
        </button>
        <button onClick={load} className="btn border border-slate-200 bg-white text-slate-600" title="רענון" aria-label="רענון"><RefreshCw className="size-4" /></button>
      </div>

      {err && <p className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-700">{err}</p>}
      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="size-8 animate-spin text-violet-500" /></div>
      ) : !sessions.length ? (
        <p className="py-20 text-center text-slate-400">עוד אין תמונות. ברגע שהמצלמה תצלם, הן יופיעו כאן 📸</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {sessions.map((s) => (
            <div key={s.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="relative bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={displayImage(s)!} alt="" loading="lazy" className="w-full" />
              </div>
              <div className="space-y-2 p-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span><span dir="ltr" className="font-mono">{s.id}</span>{s.layout_mode && <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-slate-500">{layoutLabel(s.layout_mode)}</span>}{s.hidden && <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">מוסתרת מהאלבום</span>}</span>
                  <span>{new Date(s.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
                {s.guest_message && <p className="line-clamp-2 text-sm text-slate-600">💌 {s.guest_message}</p>}
                <div className="flex gap-1.5">
                  <a href={`/p/${s.id}`} target="_blank" className="btn flex-1 bg-slate-100 px-2.5 py-2 text-xs text-slate-600"><ExternalLink className="size-4" /> עמוד האורח</a>
                  <button onClick={() => del(s)} disabled={busyId === s.id} className="btn bg-rose-50 px-2.5 py-2 text-rose-600" aria-label={`מחיקת הסשן ${s.id}`} title="מחיקה">
                    {busyId === s.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
