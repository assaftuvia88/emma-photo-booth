"use client";
import { useState } from "react";
import { Check, Loader2, RotateCcw, Save } from "lucide-react";
import { BoothConfig, normalizeConfig } from "@/lib/config";
import { TEXT_DEFS, TEXT_GROUPS } from "@/lib/texts";
import { input, Section } from "./ui";

/** Every guest-facing text. An empty field means "use the default" (shown as the placeholder). */
export default function TextsTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [texts, setTexts] = useState<Record<string, string>>(saved.texts ?? {});
  const [base, setBase] = useState<Record<string, string>>(saved.texts ?? {});
  const [prevSaved, setPrevSaved] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const clean = (o: Record<string, string>) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim()).sort()));
  const dirty = clean(texts) !== clean(base);

  if (saved !== prevSaved) {
    setPrevSaved(saved);
    setBase(saved.texts ?? {});
    if (!dirty) setTexts(saved.texts ?? {});
  }

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, event: saved.id, config: { texts } }),
      });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = normalizeConfig(d.config).texts;
      setBase(fresh); setTexts(fresh);
      setMsg({ ok: true, text: "נשמר! מתעדכן בכל המסכים מיד ✨" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setBusy(false); setTimeout(() => setMsg(null), 4000); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-28">
      <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-800">
        שדה ריק = הטקסט המקורי (מופיע באפור). <b dir="ltr">{"{name}"}</b> מוחלף בשם החוגגת ({saved.celebrant_name}).
      </p>
      {TEXT_GROUPS.map((g) => (
        <Section key={g.id} title={g.title}>
          <div className="space-y-3">
            {TEXT_DEFS.filter((d) => d.group === g.id).map((d) => (
              <label key={d.key} className="block">
                <span className="mb-1 flex items-center justify-between gap-2 text-sm font-semibold text-slate-700">
                  {d.label}
                  {d.vars && <span className="text-xs font-normal text-slate-400">{d.vars}</span>}
                </span>
                <div className="flex gap-2">
                  <input className={input} value={texts[d.key] ?? ""} placeholder={d.def} maxLength={200}
                    onChange={(e) => setTexts((t) => ({ ...t, [d.key]: e.target.value }))} />
                  {texts[d.key]?.trim() && (
                    <button type="button" onClick={() => setTexts((t) => ({ ...t, [d.key]: "" }))} title="חזרה לטקסט המקורי" aria-label={`חזרה לטקסט המקורי: ${d.label}`}
                      className="shrink-0 rounded-lg px-2 text-slate-500 hover:bg-slate-100"><RotateCcw className="size-4" /></button>
                  )}
                </div>
              </label>
            ))}
          </div>
        </Section>
      ))}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <button onClick={save} disabled={busy || !dirty} className="btn flex-1 bg-violet-600 text-white">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמירת הטקסטים
          </button>
          {msg && (
            <span className={`text-sm font-medium ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>
              {msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
