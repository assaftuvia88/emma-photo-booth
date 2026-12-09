"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ImagePlus, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { BoothConfig, BUILTIN_FIGURES, Figure, normalizeConfig } from "@/lib/config";
import { BUILTIN_FIGURE_INFO, figureImage, figurePreviewUrl, placeFigure } from "@/lib/figures";
import { makeSamplePhotos } from "@/lib/compose";
import { prepareImage } from "@/lib/imagePrep";
import { Chips, Field, input, Section, Slider, Toggle } from "./ui";

type FS = Pick<BoothConfig, "figures_enabled" | "figures">;
const pick = (c: BoothConfig): FS => ({ figures_enabled: c.figures_enabled, figures: c.figures });

/** How the shot will look: a sample photo with the figure standing in it (as in the final, un-mirrored photo). */
function Preview({ fig, cfg }: { fig: Figure | null; cfg: BoothConfig }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const c = ref.current;
    if (!c) return;
    const sample = makeSamplePhotos()[0];
    (async () => {
      const shot = fig ? placeFigure(sample, await figureImage(fig, cfg), fig.side, fig.scale) : sample;
      if (!alive) return;
      c.width = shot.w; c.height = shot.h;
      // shown mirrored, like the guests see themselves on the tablet
      const ctx = c.getContext("2d")!;
      ctx.setTransform(-1, 0, 0, 1, c.width, 0);
      ctx.drawImage(shot.el, 0, 0);
    })().catch(() => {});
    return () => { alive = false; };
  }, [fig, cfg]);
  return <canvas ref={ref} className="aspect-video w-full rounded-xl bg-slate-200 object-cover shadow-lg" />;
}

function Thumb({ fig, cfg }: { fig: Figure; cfg: BoothConfig }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    figurePreviewUrl(fig, cfg).then((u) => { if (alive) setUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [fig, cfg]);
  return (
    <span className="flex h-20 w-14 shrink-0 items-end justify-center rounded-lg bg-slate-100">
      {/* eslint-disable-next-line @next/next/no-img-element -- generated preview (data URL) */}
      {url ? <img src={url} alt="" className="h-20 w-auto object-contain" /> : <Loader2 className="mb-6 size-4 animate-spin text-slate-400" />}
    </span>
  );
}

/** Cardboard figures to pose with ("photo with the player" style). */
export default function FiguresTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [fs, setFs] = useState<FS>(pick(saved));
  const [base, setBase] = useState<FS>(pick(saved));
  const [sel, setSel] = useState<string | null>(saved.figures[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(fs) !== JSON.stringify(base);
  const cfg = useMemo(() => ({ ...saved, ...fs }), [saved, fs]);
  const current = fs.figures.find((f) => f.id === sel) ?? fs.figures[0] ?? null;
  const setFig = (id: string, patch: Partial<Figure>) => setFs((s) => ({ ...s, figures: s.figures.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));

  const missing = BUILTIN_FIGURES.filter((b) => !fs.figures.some((f) => f.src === `builtin:${b}`));
  const addBuiltin = (b: (typeof BUILTIN_FIGURES)[number]) => {
    const f: Figure = { id: b, name: BUILTIN_FIGURE_INFO[b].name, src: `builtin:${b}`, side: "right", scale: 1 };
    setFs((s) => ({ ...s, figures: [...s.figures, f] })); setSel(f.id);
  };
  const upload = async (file: File) => {
    setUploading(true); setMsg(null);
    try {
      const fd = new FormData();
      fd.append("pin", pin); fd.append("file", await prepareImage(file, { maxSide: 1600, png: true })); fd.append("kind", "overlay");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: `שגיאת שרת (${r.status})` }));
      if (!r.ok) throw new Error(d.error);
      const f: Figure = { id: `own-${Date.now().toString(36)}`, name: "הדמות שלי", src: d.url, side: "right", scale: 1 };
      setFs((s) => ({ ...s, figures: [...s.figures, f] })); setSel(f.id);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin, event: saved.id, config: fs }),
      });
      const d = await r.json().catch(() => ({ error: `שגיאת שרת (${r.status})` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = pick(normalizeConfig(d.config));
      setFs(fresh); setBase(fresh);
      setMsg({ ok: true, text: "נשמר! העמדה מתעדכנת מיד" });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-4 lg:sticky lg:top-28 lg:order-2 lg:self-start">
        <Preview fig={fs.figures_enabled ? current : null} cfg={cfg} />
        <p className="text-center text-xs text-slate-500">כך האורחים יראו את עצמם באייפד (כמו מראה). הדמות נראית כמו קרטון בגודל טבעי, בכוונה.</p>
        <div className="flex gap-2">
          <button onClick={save} disabled={busy || !dirty} className="btn flex-1 bg-violet-600 text-white">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמירה
          </button>
          <button onClick={() => setFs(base)} disabled={!dirty} aria-label="ביטול שינויים" title="ביטול שינויים" className="btn border border-slate-200 bg-white text-slate-600"><RotateCcw className="size-5" /></button>
        </div>
        {msg && <p className={`rounded-xl px-4 py-2 text-sm font-medium ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}</p>}
      </div>

      <div className="space-y-5 lg:order-1">
        <Section title="🧍 מצטלמים עם דמות">
          <Toggle label="להעמיד דמות קרטון ליד האורחים" checked={fs.figures_enabled} onChange={(v) => setFs((s) => ({ ...s, figures_enabled: v }))} />
          <p className="-mt-1 text-sm text-slate-500">
            כמו «תמונה עם השחקן» במוזיאון של אצטדיון: הדמות עומדת ליד האורחים כבר בזמן ההצטלמות ובתמונה הסופית.
            באייפד מופיעה הדמות הראשונה ברשימה, והאורחים יכולים להחליף בטלפון (או לבחור «בלי דמות»).
          </p>
        </Section>

        <Section title="הדמויות">
          <div className="space-y-2">
            {fs.figures.map((f, i) => (
              <div key={f.id} className={`flex items-center gap-3 rounded-xl p-2 ring-1 ${current?.id === f.id ? "bg-violet-50 ring-violet-300" : "ring-slate-200"}`}>
                <button type="button" onClick={() => setSel(f.id)} aria-label={`תצוגה מקדימה: ${f.name}`}><Thumb fig={f} cfg={cfg} /></button>
                <div className="min-w-0 flex-1 space-y-1">
                  <input className={`${input} py-1.5 text-sm`} value={f.name} maxLength={40} onChange={(e) => setFig(f.id, { name: e.target.value })} />
                  <p className="text-[11px] text-slate-400">{f.src.startsWith("builtin:") ? "דמות מצוירת מקורית" : "תמונה שהועלתה"}{i === 0 ? " · מופיעה ראשונה" : ""}</p>
                </div>
                <button type="button" aria-label={`הסרת ${f.name}`} onClick={() => setFs((s) => ({ ...s, figures: s.figures.filter((x) => x.id !== f.id) }))}
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
          {current && (
            <div className="space-y-3 rounded-xl bg-slate-50 p-3">
              <p className="text-sm font-bold text-slate-700">«{current.name}»</p>
              <Field label="איפה היא עומדת (במסך של האייפד)">
                <Chips value={current.side} onChange={(v) => setFig(current.id, { side: v })} options={[{ value: "right", label: "מימין ➡️" }, { value: "left", label: "⬅️ משמאל" }]} />
              </Field>
              <Slider label="גובה" value={Math.round(current.scale * 100)} min={40} max={130} unit="%" onChange={(v) => setFig(current.id, { scale: v / 100 })} />
            </div>
          )}
          {missing.length > 0 && (
            <Field label="הוספת דמות מצוירת">
              <div className="flex flex-wrap gap-2">
                {missing.map((b) => (
                  <button key={b} type="button" onClick={() => addBuiltin(b)} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-700">
                    + {BUILTIN_FIGURE_INFO[b].emoji} {BUILTIN_FIGURE_INFO[b].name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <Field label="או דמות משלכם" hint="PNG עם רקע שקוף של דמות עומדת (גוף מלא). למשל סבא בחולצת כדורגל, החתן והכלה או הקמע של הגן. האחריות לזכויות על התמונה היא שלכם.">
            <input ref={fileRef} type="file" accept="image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || fs.figures.length >= 12} className="btn w-full border border-dashed border-slate-300 bg-white text-slate-700">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} העלאת דמות (PNG שקוף)
            </button>
          </Field>
        </Section>
      </div>
    </div>
  );
}
