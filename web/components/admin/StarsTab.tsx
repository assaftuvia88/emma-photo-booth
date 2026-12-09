"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ImagePlus, Loader2, RotateCcw, Save, Sparkles, Trash2 } from "lucide-react";
import { BoothConfig, normalizeConfig, StarTemplate } from "@/lib/config";
import { boxRect, findPeopleWith, loadStar, suggestBox } from "@/lib/star";
import { loadSegmenter, segmentFrame } from "@/lib/segment";
import { prepareImage } from "@/lib/imagePrep";
import { Chips, Field, input, Section, Slider, Toggle } from "./ui";

type SS = Pick<BoothConfig, "star_templates" | "enabled_layouts">;
const pick = (c: BoothConfig): SS => ({ star_templates: c.star_templates, enabled_layouts: c.enabled_layouts });

/** The template with a sample guest silhouette standing in the box. */
function Preview({ t }: { t: StarTemplate | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const c = ref.current;
    if (!c || !t) return;
    loadStar(t).then((s) => {
      if (!alive) return;
      const k = Math.min(1, 1000 / s.w);
      c.width = Math.round(s.w * k); c.height = Math.round(s.h * k);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#cbd5e1"; ctx.fillRect(0, 0, c.width, c.height);
      if (s.bg) ctx.drawImage(s.bg.el, 0, 0, c.width, c.height);
      if (s.back) ctx.drawImage(s.back.el, 0, 0, c.width, c.height);
      // sample guest: a soft silhouette exactly in the box
      const b = boxRect(t.box, c.width, c.height);
      ctx.fillStyle = "rgba(124,58,237,.55)";
      const hr = b.w * 0.36;
      ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + hr, hr, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.roundRect(b.x, b.y + hr * 2.1, b.w, b.h - hr * 2.1, b.w * 0.3); ctx.fill();
      if (s.front) ctx.drawImage(s.front.el, 0, 0, c.width, c.height);
      ctx.setLineDash([10, 6]); ctx.lineWidth = 3; ctx.strokeStyle = "#fff";
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }).catch(() => {});
    return () => { alive = false; };
  }, [t]);
  if (!t) return <div className="flex aspect-[3/2] w-full items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-500">הוסיפו תבנית כדי לראות תצוגה</div>;
  return <canvas ref={ref} className="w-full rounded-xl bg-slate-200 shadow-lg" />;
}

/** One layer upload (background / behind the guest / in front of the guest). */
function LayerUpload({ label, hint, url, png, busy, disabled, onFile, onRemove }: {
  label: string; hint: string; url: string | null; png: boolean; busy: boolean; disabled: boolean; onFile: (f: File) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Field label={label} hint={hint}>
      <input ref={ref} type="file" accept={png ? "image/png" : "image/*"} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      <div className="flex items-center gap-2">
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded layer
          <img src={url} alt="" className="h-12 w-16 rounded-lg bg-[repeating-conic-gradient(#e2e8f0_0_25%,#fff_0_50%)] bg-[length:12px_12px] object-contain ring-1 ring-slate-200" />
        )}
        <button type="button" onClick={() => ref.current?.click()} disabled={disabled} className="btn flex-1 border border-dashed border-slate-300 bg-white text-sm text-slate-700">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} {url ? "החלפה" : "העלאה"}
        </button>
        {url && <button type="button" onClick={onRemove} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50" aria-label="הסרה"><Trash2 className="size-4" /></button>}
      </div>
    </Field>
  );
}

/** "Star" photo templates: pose next to a star, or be the star. */
export default function StarsTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [ss, setSs] = useState<SS>(pick(saved));
  const [base, setBase] = useState<SS>(pick(saved));
  const [sel, setSel] = useState<string | null>(saved.star_templates[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [upBusy, setUpBusy] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(ss) !== JSON.stringify(base);
  const cur = ss.star_templates.find((t) => t.id === sel) ?? ss.star_templates[0] ?? null;
  const set = (id: string, patch: Partial<StarTemplate>) => setSs((s) => ({ ...s, star_templates: s.star_templates.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const shown = ss.enabled_layouts.includes("star");
  const curMemo = useMemo(() => cur, [cur]);

  const add = (kind: StarTemplate["kind"]) => {
    const t: StarTemplate = { id: `star-${Date.now().toString(36)}`, name: kind === "you" ? "אתה הכוכב" : "מצטלמים עם כוכב", kind, bg: null, back: null, front: null, box: kind === "you" ? { cx: 0.5, bottom: 0.98, h: 0.8 } : { cx: 0.3, bottom: 0.98, h: 0.75 } };
    setSs((s) => ({ ...s, star_templates: [...s.star_templates, t] })); setSel(t.id);
  };

  const upload = async (layer: "bg" | "back" | "front", file: File) => {
    if (!cur) return;
    setUpBusy(layer); setMsg(null);
    try {
      const fd = new FormData();
      fd.append("pin", pin);
      fd.append("file", await prepareImage(file, { maxSide: layer === "bg" ? 2400 : 2000, png: layer !== "bg" }));
      fd.append("kind", layer === "bg" ? "backdrop" : "overlay");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: `שגיאת שרת (${r.status})` }));
      if (!r.ok) throw new Error(d.error);
      set(cur.id, { [layer]: d.url } as Partial<StarTemplate>);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setUpBusy(null); }
  };

  const analyze = async () => {
    if (!cur) return;
    setAnalyzing(true); setMsg(null);
    try {
      const imgs = await loadStar(cur);
      const finder = async (img: Parameters<typeof findPeopleWith>[2]) => findPeopleWith(await loadSegmenter(), segmentFrame, img);
      const box = await suggestBox(imgs, cur.kind, finder);
      set(cur.id, { box });
      setMsg({ ok: true, text: "המיקום חושב אוטומטית. אפשר לדייק עם הסליידרים" });
    } catch (e) { setMsg({ ok: false, text: `הניתוח נכשל: ${(e as Error).message}` }); }
    finally { setAnalyzing(false); }
  };

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin, event: saved.id, config: ss }),
      });
      const d = await r.json().catch(() => ({ error: `שגיאת שרת (${r.status})` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = pick(normalizeConfig(d.config));
      setSs(fresh); setBase(fresh);
      setMsg({ ok: true, text: "נשמר! העמדה מתעדכנת מיד" });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-4 lg:sticky lg:top-28 lg:order-2 lg:self-start">
        <Preview t={curMemo} />
        <p className="text-center text-xs text-slate-500">הצללית הסגולה מראה איפה האורח יעמוד. באייפד יופיע קו מקווקו באותו מקום, עם הנחיות «התקרבו / התרחקו / זוזו ⬅️ ➡️».</p>
        <div className="flex gap-2">
          <button onClick={save} disabled={busy || !dirty} className="btn flex-1 bg-violet-600 text-white">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמירה
          </button>
          <button onClick={() => setSs(base)} disabled={!dirty} aria-label="ביטול שינויים" title="ביטול שינויים" className="btn border border-slate-200 bg-white text-slate-600"><RotateCcw className="size-5" /></button>
        </div>
        {msg && <p className={`rounded-xl px-4 py-2 text-sm font-medium ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}</p>}
      </div>

      <div className="space-y-5 lg:order-1">
        <Section title="⭐ תמונה עם כוכב">
          <Toggle label="להציג לאורחים את סוג התמונה «⭐ תמונה עם כוכב»" checked={shown}
            onChange={(v) => setSs((s) => {
              const en = v ? [...s.enabled_layouts.filter((l) => l !== "star"), "star" as const] : s.enabled_layouts.filter((l) => l !== "star");
              return { ...s, enabled_layouts: en.length ? en : s.enabled_layouts };
            })} />
          <p className="-mt-1 text-sm text-slate-500">
            שני סגנונות: <b>⭐ מצטלמים ליד כוכב</b> (תמונה של דמות שאתם מעלים) ו־<b>🦸 אתה הכוכב</b> (רקע + תחפושת, למשל שמיים וגלימה).
            האייפד מזהה את האורח בעזרת AI, מכוון אותו למקום הנכון ומדביק אותו בדיוק בגודל הנכון. האחריות לזכויות על התמונות שמעלים היא שלכם.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => add("with")} className="btn border border-slate-200 bg-white text-sm">+ ⭐ מצטלמים ליד כוכב</button>
            <button type="button" onClick={() => add("you")} className="btn border border-slate-200 bg-white text-sm">+ 🦸 אתה הכוכב</button>
          </div>
        </Section>

        {ss.star_templates.length > 0 && (
          <Section title="התבניות">
            <div className="flex flex-wrap gap-2">
              {ss.star_templates.map((t) => (
                <button key={t.id} type="button" onClick={() => setSel(t.id)}
                  className={`rounded-full px-3 py-1.5 text-sm ${cur?.id === t.id ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-700"}`}>
                  {t.kind === "you" ? "🦸" : "⭐"} {t.name}
                </button>
              ))}
            </div>
            {cur && (
              <div className="space-y-4 rounded-xl bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <input className={`${input} py-1.5 text-sm`} value={cur.name} maxLength={40} onChange={(e) => set(cur.id, { name: e.target.value })} />
                  <button type="button" aria-label="מחיקת התבנית" onClick={() => setSs((s) => ({ ...s, star_templates: s.star_templates.filter((x) => x.id !== cur.id) }))}
                    className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button>
                </div>
                <Field label="סגנון">
                  <Chips value={cur.kind} onChange={(v) => set(cur.id, { kind: v })} options={[{ value: "with", label: "⭐ ליד כוכב" }, { value: "you", label: "🦸 אתה הכוכב" }]} />
                </Field>
                <LayerUpload label="רקע (תמונה)" hint={cur.kind === "with" ? "למשל צילום של הכוכב במגרש. אם הכוכב הוא PNG שקוף, העלו אותו כשכבה קדמית ורקע בנפרד." : "למשל שמיים, חלל או עיר בלילה."} url={cur["bg"]} png={false} busy={upBusy === "bg"} disabled={!!upBusy}
                  onFile={(f) => upload("bg", f)} onRemove={() => set(cur.id, { bg: null })} />
                <LayerUpload label="שכבה מאחורי האורח (PNG שקוף)" hint={cur.kind === "you" ? "למשל גלימה שמתנופפת מאחורי הגוף." : "לא חובה."} url={cur["back"]} png={true} busy={upBusy === "back"} disabled={!!upBusy}
                  onFile={(f) => upload("back", f)} onRemove={() => set(cur.id, { back: null })} />
                <LayerUpload label="שכבה לפני האורח (PNG שקוף)" hint={cur.kind === "with" ? "למשל הכוכב עצמו כ־PNG שקוף, או מסגרת וכיתוב." : "למשל מסכה, סמל על החזה או ענני מהירות."} url={cur["front"]} png={true} busy={upBusy === "front"} disabled={!!upBusy}
                  onFile={(f) => upload("front", f)} onRemove={() => set(cur.id, { front: null })} />
                <button type="button" onClick={analyze} disabled={analyzing || (!cur.bg && !cur.back && !cur.front)} className="btn w-full bg-violet-50 text-violet-700">
                  {analyzing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} ניתוח אוטומטי: איפה האורח צריך לעמוד
                </button>
                <Slider label="מיקום אופקי (ימין ↔ שמאל)" value={Math.round(cur.box.cx * 100)} min={0} max={100} unit="%" onChange={(v) => set(cur.id, { box: { ...cur.box, cx: v / 100 } })} />
                <Slider label="גובה הגוף" value={Math.round(cur.box.h * 100)} min={10} max={120} unit="%" onChange={(v) => set(cur.id, { box: { ...cur.box, h: v / 100 } })} />
                <Slider label="קו הרצפה (איפה הרגליים)" value={Math.round(cur.box.bottom * 100)} min={20} max={110} unit="%" onChange={(v) => set(cur.id, { box: { ...cur.box, bottom: v / 100 } })} />
              </div>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
