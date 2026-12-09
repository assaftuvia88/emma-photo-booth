"use client";
import { prepareImage } from "@/lib/imagePrep";
import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { Backdrop, BoothConfig, normalizeConfig } from "@/lib/config";
import { THEME_IDS, THEMES } from "@/lib/themes";
import { ChromaKeyer, makeGreenScreenSample } from "@/lib/chroma";
import { backdropImage, backdropThumb } from "@/lib/backdrops";
import { Chips, ColorInput, Field, input, Section, Slider, Toggle } from "./ui";
import { loadSegmenter, PersonMask, segmentFrame } from "@/lib/segment";

type GS = Pick<BoothConfig, "chroma_enabled" | "chroma_mode" | "chroma_key_color" | "chroma_similarity" | "chroma_smoothness" | "chroma_spill" | "realism" | "backdrops">;
const pick = (c: BoothConfig): GS => ({
  chroma_enabled: c.chroma_enabled, chroma_mode: c.chroma_mode, chroma_key_color: c.chroma_key_color, chroma_similarity: c.chroma_similarity,
  chroma_smoothness: c.chroma_smoothness, chroma_spill: c.chroma_spill, realism: c.realism, backdrops: c.backdrops,
});
const pct = (v: number) => Math.round(v * 100);

/** Live keyer preview on a sample "guests on a green screen" image. */
function KeyPreview({ gs, backdrop, logo }: { gs: GS; backdrop: Backdrop | null; logo: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const keyer = useRef<ChromaKeyer | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let alive = true;
    (async () => {
      try {
        keyer.current ??= new ChromaKeyer(c);
        const k = keyer.current;
        if (backdrop) k.setBackdrop(await backdropImage(backdrop, logo));
        if (!alive) return;
        k.setParams({ keyColor: gs.chroma_key_color, similarity: gs.chroma_similarity, smoothness: gs.chroma_smoothness, spill: gs.chroma_spill, realism: gs.realism });
        const sample = makeGreenScreenSample();
        k.render(sample.el as HTMLCanvasElement, sample.w, sample.h);
      } catch (e) { setErr((e as Error).message); }
    })();
    return () => { alive = false; };
  }, [gs.chroma_key_color, gs.chroma_similarity, gs.chroma_smoothness, gs.chroma_spill, gs.realism, backdrop, logo]);
  return err ? <p className="text-sm text-rose-600">{err}</p> : <canvas ref={ref} className="aspect-video w-full rounded-xl bg-slate-900 shadow-lg" />;
}

/** AI mode test: the admin's own camera with the background replaced live (needs a real person in front of it). */
function AiCameraTest({ gs, backdrop, logo }: { gs: GS; backdrop: Backdrop | null; logo: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    const c = ref.current;
    if (!c) return;
    let alive = true, raf = 0, stream: MediaStream | null = null;
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true;
    let k: ChromaKeyer | null = null;
    (async () => {
      try {
        setStatus("מפעילים מצלמה…");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!alive) return;
        video.srcObject = stream; await video.play();
        k = new ChromaKeyer(c);
        k.mirrorVideo = true;
        k.setParams({ smoothness: gs.chroma_smoothness, realism: gs.realism });
        if (backdrop) k.setBackdrop(await backdropImage(backdrop, logo));
        setStatus("טוענים את זיהוי האנשים (פעם ראשונה לוקח כמה שניות)…");
        const seg = await loadSegmenter();
        if (!alive) return;
        setStatus(null);
        let prev: PersonMask | null = null;
        const loop = () => {
          if (!alive || !k) return;
          raf = requestAnimationFrame(loop);
          if (!video.videoWidth) return;
          prev = segmentFrame(seg, video, prev) ?? prev;
          if (prev) k.setMask(prev);
          k.render(video, video.videoWidth, video.videoHeight);
        };
        loop();
      } catch (e) { if (alive) setStatus(`לא הצלחנו: ${(e as Error).message}`); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); k?.dispose(); };
  }, [on, gs.chroma_smoothness, gs.realism, backdrop, logo]);
  return (
    <div className="space-y-2">
      {on ? (
        <div className="relative">
          <canvas ref={ref} className="aspect-video w-full rounded-xl bg-slate-900 shadow-lg" />
          {status && <p className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/70 px-3 py-1 text-sm text-white">{status}</p>}
        </div>
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl bg-slate-900 p-4 text-center text-white shadow-lg">
          <p className="text-3xl">🤖</p>
          <p className="text-sm opacity-80">רקע בלי מסך ירוק: נסו עם המצלמה של המכשיר הזה (צריך אדם מול המצלמה)</p>
          <button type="button" onClick={() => setOn(true)} className="btn bg-white px-4 py-2 text-slate-800">📷 בדיקה עם המצלמה</button>
        </div>
      )}
      {on && <button type="button" onClick={() => setOn(false)} className="text-sm text-slate-500 underline">סגירת המצלמה</button>}
    </div>
  );
}

function Thumb({ b, logo }: { b: Backdrop; logo: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    backdropThumb(b, logo, 192).then((img) => {
      const c = ref.current, ctx = c?.getContext("2d");
      if (!alive || !c || !ctx) return;
      const k = Math.max(c.width / img.w, c.height / img.h);
      ctx.drawImage(img.el, (c.width - img.w * k) / 2, (c.height - img.h * k) / 2, img.w * k, img.h * k);
    }).catch(() => {});
    return () => { alive = false; };
  }, [b, logo]);
  return <canvas ref={ref} width={192} height={108} className="aspect-video w-28 shrink-0 rounded-lg bg-slate-800" />;
}

export default function GreenScreenTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [gs, setGs] = useState<GS>(pick(saved));
  const [base, setBase] = useState<GS>(pick(saved));
  const [prevSaved, setPrevSaved] = useState(saved);
  const [previewId, setPreviewId] = useState<string | null>(saved.backdrops[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(gs) !== JSON.stringify(base);

  // follow saves from other devices while there are no local edits
  if (saved !== prevSaved) {
    setPrevSaved(saved);
    setBase(pick(saved));
    if (!dirty) setGs(pick(saved));
  }

  const set = <K extends keyof GS>(k: K, v: GS[K]) => setGs((g) => ({ ...g, [k]: v }));
  const setBackdrops = (fn: (b: Backdrop[]) => Backdrop[]) => setGs((g) => ({ ...g, backdrops: fn(g.backdrops) }));
  const preview = gs.backdrops.find((b) => b.id === previewId) ?? gs.backdrops[0] ?? null;
  const missingBuiltins = THEME_IDS.flatMap((id) => THEMES[id].backdrops.map((d) => ({ ...d, emoji: THEMES[id].emoji })))
    .filter((d) => !gs.backdrops.some((b) => b.id === d.id));

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, event: saved.id, config: gs }),
      });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = pick(normalizeConfig(d.config));
      setBase(fresh); setGs(fresh);
      setMsg({ ok: true, text: "נשמר! האייפד מתעדכן מיד ✨" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setBusy(false); setTimeout(() => setMsg(null), 4000); }
  };

  const upload = async (f: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("pin", pin); fd.append("file", await prepareImage(f, { maxSide: 1920, png: false })); fd.append("kind", "backdrop");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      const id = `up-${Date.now().toString(36)}`;
      setBackdrops((list) => [...list, { id, name: f.name.replace(/\.[^.]+$/, "").slice(0, 40) || "רקע חדש", src: d.url }]);
      setPreviewId(id);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="lg:order-2">
        <div className="space-y-3 lg:sticky lg:top-20">
          {gs.chroma_mode === "ai" ? <AiCameraTest gs={gs} backdrop={preview} logo={saved.logo_text} /> : <KeyPreview gs={gs} backdrop={preview} logo={saved.logo_text} />}
          <p className="text-xs text-slate-500">
            תצוגה על תמונה לדוגמה. את הכיול הסופי עושים מול האייפד: פתחו את העמדה ותור עם אורח, ושנו כאן את הסליידרים. כל שמירה מתעדכנת באייפד מיד.
          </p>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || !dirty} className="btn flex-1 bg-violet-600 text-white">
              {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמירה והחלה על העמדה
            </button>
            <button onClick={() => setGs(base)} disabled={!dirty} aria-label="ביטול שינויים" title="ביטול שינויים" className="btn border border-slate-200 bg-white text-slate-600"><RotateCcw className="size-5" /></button>
          </div>
          {msg && (
            <p className={`rounded-xl px-4 py-2 text-sm font-medium ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-5 lg:order-1">
        <Section title="🌄 החלפת רקע">
          <Toggle label="להחליף את הרקע מאחורי האורחים" checked={gs.chroma_enabled} onChange={(v) => set("chroma_enabled", v)} />
          <Field label="איך">
            <Chips value={gs.chroma_mode} onChange={(v) => set("chroma_mode", v)}
              options={[{ value: "green", label: "🟩 מסך ירוק (הכי מדויק)" }, { value: "ai", label: "🤖 בלי מסך ירוק (AI)" }]} />
          </Field>
          {gs.chroma_mode === "ai" ? (<>
            <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-800">
              האייפד מזהה לבד את האנשים בכל תמונה ומחליף את מה שמאחוריהם. עובד בכל מקום, בלי בד ירוק.
              הקצוות פחות חדים ממסך ירוק (בעיקר שיער מתולתל וחפצים ביד). בהפעלה הראשונה נטען המודל (כמה שניות).
            </p>
            <Slider label="רכות הקצוות" value={pct(gs.chroma_smoothness)} min={0} max={100} unit="%" onChange={(v) => set("chroma_smoothness", v / 100)} />
            <Slider label="שכבת ריאליזם (אור, צבע, עומק וגרעין)" value={pct(gs.realism)} min={0} max={100} unit="%" onChange={(v) => set("realism", v / 100)} />
            <p className="text-xs text-slate-500">טיפ: רקע אמיתי פשוט ולא עמוס (קיר) ותאורה טובה על הפנים נותנים את הקצוות הנקיים ביותר.</p>
          </>) : (<>
          <div className="grid grid-cols-[1fr_auto] items-end gap-3">
            <ColorInput label="צבע המסך" value={gs.chroma_key_color} onChange={(v) => set("chroma_key_color", v)} />
            <button type="button" onClick={() => set("chroma_key_color", "#00B140")} className="btn mb-0.5 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">ירוק סטנדרטי</button>
          </div>
          <Slider label="עוצמת ההסרה (כמה ירוק להוריד)" value={pct(gs.chroma_similarity)} min={0} max={100} unit="%" onChange={(v) => set("chroma_similarity", v / 100)} />
          <Slider label="ריכוך הקצוות" value={pct(gs.chroma_smoothness)} min={0} max={100} unit="%" onChange={(v) => set("chroma_smoothness", v / 100)} />
          <Slider label="הסרת השתקפות ירוקה (שיער ועור)" value={pct(gs.chroma_spill)} min={0} max={100} unit="%" onChange={(v) => set("chroma_spill", v / 100)} />
          <Slider label="שכבת ריאליזם (אור, צבע, עומק וגרעין)" value={pct(gs.realism)} min={0} max={100} unit="%" onChange={(v) => set("realism", v / 100)} />
          <p className="text-xs text-slate-500">
            טיפ: תאורה אחידה על הבד הירוק, בלי קפלים, ומטר וחצי בין האנשים לבד, משפרות מאוד את התוצאה. אם נשאר ירוק סביב השיער, העלו את «הסרת השתקפות».
          </p>
          </>)}
        </Section>

        <Section title="🎪 רקעים לבחירת האורחים">
          <div className="space-y-2">
            {gs.backdrops.map((b, i) => (
              <div key={b.id} className={`flex items-center gap-3 rounded-xl p-2 ring-1 ${preview?.id === b.id ? "bg-violet-50 ring-violet-300" : "ring-slate-200"}`}>
                <button type="button" onClick={() => setPreviewId(b.id)} aria-label={`תצוגה מקדימה: ${b.name}`}><Thumb b={b} logo={saved.logo_text} /></button>
                <div className="min-w-0 flex-1 space-y-1">
                  <input className={`${input} py-1.5 text-sm`} value={b.name} maxLength={40}
                    onChange={(e) => setBackdrops((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <p className="text-[11px] text-slate-400">{b.src.startsWith("builtin:") ? "מובנה (מצויר בקוד)" : "תמונה שהועלתה"}</p>
                </div>
                <button type="button" disabled={gs.backdrops.length <= 1} aria-label={`הסרת ${b.name}`}
                  onClick={() => setBackdrops((list) => list.filter((x) => x.id !== b.id))}
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-30"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
          {missingBuiltins.length > 0 && (
            <Field label="הוספת רקע מובנה (מכל הקונספטים)">
              <div className="flex flex-wrap gap-2">
                {missingBuiltins.map((d) => (
                  <button key={d.id} type="button" onClick={() => setBackdrops((list) => [...list, { id: d.id, name: d.name, src: d.src }])} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-700">+ {d.emoji} {d.name}</button>
                ))}
              </div>
            </Field>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || gs.backdrops.length >= 24} className="btn w-full bg-violet-50 text-violet-700">
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} העלאת רקע משלכם (JPG/PNG, לרוחב 16:9)
          </button>
          <p className="text-xs text-slate-500">
            לרקע פוטו-ריאליסטי העלו צילום אמיתי שמתאים לקונספט (למשל מאתר תמונות ברישיון חופשי, או תמונה שיצרתם בכלי AI), ברזולוציה של לפחות 1920×1080.
          </p>
        </Section>
      </div>
    </div>
  );
}
