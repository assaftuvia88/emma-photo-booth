"use client";
import { prepareImage } from "@/lib/imagePrep";
import { useMemo, useRef, useState } from "react";
import { Check, ExternalLink, KeyRound, Loader2, Pencil, RotateCcw, Save, Upload } from "lucide-react";
import CompositionCanvas from "@/components/CompositionCanvas";
import {
  ASPECT_OPTIONS, BLESSING_FONTS, BoothConfig, DIMENSIONS, FONT_OPTIONS, FRAME_OPTIONS, isTemplateKey, LAYOUT_OPTIONS,
  LayoutMode, layoutLabel, normalizeConfig, pickTemplate, PRESETS, presetFor, resolveLayout, SCREENSAVER_OPTIONS, shotCount, BLESSING_FRAMES, PHOTO_SHAPES,
} from "@/lib/config";
import { Chips, ColorInput, Field, input, Section, Slider, Toggle } from "./ui";
import QueuePanel from "./QueuePanel";
import { THEME_IDS, THEMES, themePatch } from "@/lib/themes";
import { eventPath } from "@/lib/eventPaths";

const SAMPLE_BLESSING = "מזל טוב! שתמיד תחייכי ככה 💕";

export default function DesignTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [draft, setDraft] = useState<BoothConfig>(saved);
  const [base, setBase] = useState<BoothConfig>(saved);
  const [picked, setEditing] = useState<LayoutMode>(saved.enabled_layouts[0]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [newPin, setNewPin] = useState("");
  const [showBlessing, setShowBlessing] = useState(true);
  const [sampleBlessing, setSampleBlessing] = useState(SAMPLE_BLESSING);
  const [promptText, setPromptText] = useState(saved.prompts.join("\n"));

  // the album cover is edited (and saved) in its own tab
  const OTHER_TABS = { updated_at: 0, album_cover: 0, chroma_enabled: 0, chroma_mode: 0, figures_enabled: 0, figures: 0, star_templates: 0, chroma_key_color: 0, chroma_similarity: 0, chroma_smoothness: 0, chroma_spill: 0, realism: 0, backdrops: 0, texts: 0 };
  const strip = (c: BoothConfig) => JSON.stringify({ ...c, ...OTHER_TABS });
  const dirty = strip(draft) !== strip(base);
  // a newer saved config arrived (Realtime / after save): adopt it unless the admin has unsaved edits.
  // Adjusting state while rendering (instead of in an effect) avoids a stale extra render.
  const [prevSaved, setPrevSaved] = useState(saved);
  if (saved !== prevSaved) {
    setPrevSaved(saved);
    if (!dirty) setDraft(saved);
    setBase(saved);
  }
  // the design being edited; falls back to the first enabled one if it was switched off
  const editing = draft.enabled_layouts.includes(picked) ? picked : draft.enabled_layouts[0];

  /** the effective design being edited */
  const view = useMemo(() => resolveLayout(draft, editing), [draft, editing]);
  const shots = shotCount(editing);

  /** visual fields go into the design's template, everything else is shared */
  const set = <K extends keyof BoothConfig>(k: K, v: BoothConfig[K]) =>
    setDraft((d) => {
      if (!isTemplateKey(k as string)) return { ...d, [k]: v };
      const cur = pickTemplate(resolveLayout(d, editing));
      return { ...d, layout_templates: { ...d.layout_templates, [editing]: { ...cur, [k]: v } } };
    });

  const toggleLayout = (l: LayoutMode) =>
    setDraft((d) => {
      const on = d.enabled_layouts.includes(l);
      if (on && d.enabled_layouts.length === 1) return d; // at least one design
      const enabled = on ? d.enabled_layouts.filter((x) => x !== l) : [...d.enabled_layouts, l];
      const templates = { ...d.layout_templates };
      if (!on && !templates[l]) templates[l] = pickTemplate(presetFor(l)?.values ?? {});
      if (!on) setEditing(l);
      return { ...d, enabled_layouts: enabled, layout_mode: enabled[0], layout_templates: templates };
    });

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    const l = p.values.layout_mode!;
    setDraft((d) => ({
      ...d,
      enabled_layouts: d.enabled_layouts.includes(l) ? d.enabled_layouts : [...d.enabled_layouts, l],
      layout_templates: { ...d.layout_templates, [l]: pickTemplate(p.values) },
    }));
    setEditing(l);
  };

  // a theme also brings its album cover colours and green-screen backdrops, which other tabs normally own
  const [themeExtras, setThemeExtras] = useState<Pick<BoothConfig, "album_cover" | "backdrops"> | null>(null);
  const applyTheme = (id: (typeof THEME_IDS)[number]) => {
    const patch = themePatch(THEMES[id], draft);
    setDraft((d) => ({ ...d, ...patch, album_cover: d.album_cover, backdrops: d.backdrops }));
    setThemeExtras({ album_cover: patch.album_cover!, backdrops: patch.backdrops! });
    setMsg({ ok: true, text: `הקונספט «${THEMES[id].name}» הוחל. בדקו את התצוגה ולחצו שמירה` });
  };

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pin, event: draft.id, new_pin: newPin || undefined,
          // fields owned by the cover and green-screen tabs are saved there, never overwritten from here
          config: { ...draft, album_cover: undefined, chroma_enabled: undefined, chroma_mode: undefined, figures_enabled: undefined, figures: undefined, star_templates: undefined, chroma_key_color: undefined, chroma_similarity: undefined, chroma_smoothness: undefined, chroma_spill: undefined, realism: undefined, backdrops: undefined, texts: undefined, ...(themeExtras ?? {}) },
        }),
      });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = normalizeConfig(d.config);
      setBase(fresh); setDraft(fresh); setThemeExtras(null);
      if (newPin) { sessionStorage.setItem("booth_admin_pin", newPin); setNewPin(""); }
      setMsg({ ok: true, text: "נשמר! העמדה מתעדכנת עכשיו ✨" });
      if (newPin) setTimeout(() => location.reload(), 900);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || "שגיאה בשמירה" });
    } finally { setBusy(false); setTimeout(() => setMsg(null), 4000); }
  };

  const bgRef = useRef<HTMLInputElement>(null);
  const [bgUploading, setBgUploading] = useState(false);
  const uploadBg = async (f: File) => {
    setBgUploading(true); setMsg(null);
    try {
      const fd = new FormData();
      fd.append("pin", pin); fd.append("file", await prepareImage(f, { maxSide: 2400, png: false })); fd.append("kind", "backdrop");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      set("bg_image_url", d.url);
      setMsg({ ok: true, text: "הרקע הועלה — לחצו שמירה כדי להחיל" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setBgUploading(false); if (bgRef.current) bgRef.current.value = ""; }
  };
  const logoRef = useRef<HTMLInputElement>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const uploadLogo = async (f: File) => {
    setLogoUploading(true); setMsg(null);
    try {
      const fd = new FormData();
      fd.append("pin", pin); fd.append("file", await prepareImage(f, { maxSide: 1600, png: true })); fd.append("kind", "logo");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      set("logo_image_url", d.url);
      setMsg({ ok: true, text: "הלוגו הועלה — לחצו שמירה כדי להחיל" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setLogoUploading(false); if (logoRef.current) logoRef.current.value = ""; }
  };

  const [W, H] = DIMENSIONS[view.aspect_ratio];
  const multi = draft.enabled_layouts.length > 1;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* ---------- Live preview (sticky) ---------- */}
      <div className="lg:order-2">
        <div className="space-y-3 lg:sticky lg:top-20">
          {multi && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-slate-500">עורכים כעת:</span>
              {draft.enabled_layouts.map((l) => (
                <button key={l} onClick={() => setEditing(l)}
                  className={`rounded-full px-3 py-1 text-sm font-medium ${editing === l ? "bg-violet-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
                  {layoutLabel(l)}
                </button>
              ))}
            </div>
          )}
          <div className="rounded-2xl border border-slate-200 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:24px_24px] p-4 shadow-sm">
            <div className={`mx-auto ${H > W ? "max-w-[min(100%,46vh)]" : ""}`}>
              <CompositionCanvas config={view} blessing={editing === "polaroid" && showBlessing ? sampleBlessing : undefined} />
            </div>
          </div>
          {editing === "polaroid" && (
            <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <Toggle label="תצוגה מקדימה של ברכה על הפולארויד" checked={showBlessing} onChange={setShowBlessing} />
              {showBlessing && <input className={input} value={sampleBlessing} maxLength={140} onChange={(e) => setSampleBlessing(e.target.value)} />}
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span><span dir="ltr">{W}×{H}px</span> · {shots === 1 ? "צילום אחד" : `${shots} צילומים`}</span>
            {dirty && <span className="font-bold text-amber-600">● שינויים שלא נשמרו</span>}
          </div>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || (!dirty && !newPin)} className="btn flex-1 bg-violet-600 text-white">
              {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמור והחל על העמדה
            </button>
            <button onClick={() => setDraft(base)} disabled={!dirty} className="btn border border-slate-200 bg-white text-slate-600" title="ביטול שינויים" aria-label="ביטול שינויים">
              <RotateCcw className="size-5" />
            </button>
          </div>
          {msg && (
            <p className={`rounded-xl px-4 py-2 text-sm font-medium ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}
            </p>
          )}
        </div>
      </div>

      {/* ---------- Controls ---------- */}
      <div className="space-y-5 lg:order-1">
        <Section title="🎭 קונספט לאירוע">
          <p className="-mt-2 text-sm text-slate-500">
            בחירה אחת מלבישה את כל האירוע: צבעים, פונטים, מסגרות, צורת התמונה, מסגרת הברכה, רקעים למסך הירוק, שומר המסך ומדבקות האלבום.
            הטקסטים והלוגו נשארים כמו שהם.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {THEME_IDS.map((id) => {
              const t = THEMES[id], on = draft.theme === id;
              return (
                <button key={id} type="button" onClick={() => applyTheme(id)} aria-pressed={on}
                  className={`rounded-2xl border-2 p-3 text-right transition ${on ? "border-violet-500 bg-violet-50" : "border-slate-200 hover:border-violet-300"}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{t.emoji}</span>
                    <span className="flex gap-1">
                      {[t.palette.frame, t.palette.paper, t.palette.gold].map((c) => <span key={c} className="size-4 rounded-full ring-1 ring-black/10" style={{ background: c }} />)}
                    </span>
                  </div>
                  <p className="mt-1 font-black text-slate-800" style={{ fontFamily: `"${t.font}", sans-serif` }}>{t.name}</p>
                  <p className="text-xs text-slate-500">{t.description}</p>
                  <p className="mt-1 text-lg leading-none tracking-wide" aria-hidden>{t.stickers.slice(0, 5).join("")}</p>
                  {on && <p className="mt-1 flex items-center gap-1 text-xs font-bold text-violet-700"><Check className="size-3.5" /> נבחר</p>}
                </button>
              );
            })}
          </div>
        </Section>

        <Section title="🎯 עיצובים שהאורחים יוכלו לבחור">
          <p className="-mt-2 text-sm text-slate-500">
            סמנו עיצוב אחד או יותר. כשמסומן יותר מאחד, האורחים בוחרים בעמדה איך להצטלם. לכל עיצוב יש מראה משלו.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {LAYOUT_OPTIONS.map(({ value: l, label }) => {
              const on = draft.enabled_layouts.includes(l);
              return (
                <div key={l} className={`rounded-2xl border-2 p-2 transition ${on ? "border-violet-500 bg-violet-50/60" : "border-slate-200 opacity-70"}`}>
                  <button type="button" onClick={() => toggleLayout(l)} className="block w-full" aria-label={`עיצוב ${label}`} aria-pressed={on}>
                    <div className="mx-auto flex h-28 items-center justify-center">
                      <div className="h-full" style={{ aspectRatio: DIMENSIONS[resolveLayout(draft, l).aspect_ratio].join("/") }}>
                        <CompositionCanvas config={resolveLayout(draft, l)} className="!rounded !shadow" />
                      </div>
                    </div>
                  </button>
                  <div className="mt-2 flex items-center gap-2">
                    <button type="button" onClick={() => toggleLayout(l)} aria-label={`עיצוב ${label}`} aria-pressed={on}
                      className={`flex size-5 shrink-0 items-center justify-center rounded-md border-2 ${on ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300"}`}>
                      {on && <Check className="size-3.5" />}
                    </button>
                    <span className="flex-1 text-sm font-bold text-slate-700">{label}<span className="mr-1 text-xs font-normal text-slate-400">· {shotCount(l)} {shotCount(l) === 1 ? "צילום" : "צילומים"}</span></span>
                    {on && multi && (
                      <button type="button" onClick={() => setEditing(l)} title="עריכה" aria-label={`עריכת העיצוב ${label}`}
                        className={`rounded-lg p-1.5 ${editing === l ? "bg-violet-600 text-white" : "text-slate-500 hover:bg-slate-100"}`}>
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>

        <Section title={`⚡ תבניות מהירות`}>
          <div className="grid grid-cols-2 gap-2">
            {PRESETS.map((p) => (
              <button key={p.name} type="button" onClick={() => applyPreset(p)}
                className="rounded-xl border-2 border-slate-200 p-3 text-right text-sm font-medium text-slate-700 transition hover:border-violet-400 hover:bg-violet-50">
                <span className="text-xl">{p.emoji}</span><br />{p.name}
              </button>
            ))}
          </div>
        </Section>

        <div className="rounded-2xl bg-violet-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm">
          ✏️ ההגדרות הבאות חלות על העיצוב: {layoutLabel(editing)}
        </div>

        <Section title="📐 מידות">
          <Field label="יחס תמונה">
            <Chips value={view.aspect_ratio} onChange={(v) => set("aspect_ratio", v)}
              options={ASPECT_OPTIONS.map((o) => ({ ...o, sub: DIMENSIONS[o.value].join("×") }))} />
          </Field>
        </Section>

        <Section title="✂️ צורת התמונה (חיתוך)">
          <Chips value={view.photo_shape} onChange={(v) => set("photo_shape", v)} options={PHOTO_SHAPES} />
        </Section>

        <Section title="🖼️ מסגרת וקישוט">
          <Chips value={view.frame_style} onChange={(v) => set("frame_style", v)}
            options={FRAME_OPTIONS.filter((o) => o.value !== "custom_png" || view.frame_style === "custom_png")} />
        </Section>

        <Section title="🌄 תמונת רקע">
          <div className="rounded-xl border-2 border-dashed border-violet-300 bg-violet-50/50 p-4 text-sm">
            <p className="mb-3 text-slate-600">
              תמונה שתופיע <b>מאחורי התמונות ומאחורי תיבת הטקסט</b>. התיבה עצמה נשארת בצבע אחיד, כך שהכיתוב קריא.
              כל תמונה (JPG / PNG / WebP) מתאימה, רצוי לפחות <b dir="ltr">{W}×{H}</b>.
            </p>
            <input ref={bgRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadBg(e.target.files[0])} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => bgRef.current?.click()} disabled={bgUploading} className="btn bg-white text-violet-700 shadow-sm">
                {bgUploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {view.bg_image_url ? "החלפת הרקע" : "העלאת תמונת רקע"}
              </button>
              {view.bg_image_url && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded background */}
                  <img src={view.bg_image_url} alt="תמונת הרקע" className="h-12 w-auto rounded" />
                  <button type="button" onClick={() => set("bg_image_url", null)} className="text-xs text-rose-600">הסרת הרקע</button>
                </>
              )}
            </div>
          </div>
        </Section>

        <Section title="🎨 צבעים ומרווחים">
          <div className="grid grid-cols-2 gap-3">
            <ColorInput label="רקע" value={view.bg_color} onChange={(v) => set("bg_color", v)} />
            <ColorInput label="צבע הדגשה / מסגרת" value={view.accent_color} onChange={(v) => set("accent_color", v)} />
            <ColorInput label="רקע הבאנר" value={view.banner_bg_color} onChange={(v) => set("banner_bg_color", v)} />
            <ColorInput label="צבע הטקסט" value={view.text_color} onChange={(v) => set("text_color", v)} />
          </div>
          <Slider label="עובי שוליים" value={view.border_width} min={0} max={160} onChange={(v) => set("border_width", v)} />
          <Slider label="רווח בין תמונות" value={view.photo_gap} min={0} max={100} onChange={(v) => set("photo_gap", v)} />
          <Slider label="עיגול פינות" value={view.corner_radius} min={0} max={120} onChange={(v) => set("corner_radius", v)} />
          <Slider label="גודל כותרת" value={view.font_size} min={20} max={160} onChange={(v) => set("font_size", v)} />
          <Field label="גופן הכותרת">
            <div className="grid grid-cols-2 gap-2">
              {FONT_OPTIONS.map((f) => (
                <button key={f} type="button" onClick={() => set("font_family", f)} style={{ fontFamily: `"${f}"` }}
                  className={`rounded-xl border-2 px-3 py-2 text-lg ${view.font_family === f ? "border-violet-600 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-700"}`}>
                  מזל טוב <span className="block text-[11px] text-slate-400" dir="ltr">{f}</span>
                </button>
              ))}
            </div>
          </Field>
        </Section>

        <div className="rounded-2xl bg-slate-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm">
          🌐 מכאן והלאה: הגדרות משותפות לכל העיצובים
        </div>

        <Section title="🌟 שומר מסך (כשאף אחד לא מצטלם)">
          <div className="grid gap-2 sm:grid-cols-2">
            {SCREENSAVER_OPTIONS.map((o) => (
              <button key={o.value} type="button" onClick={() => set("screensaver_style", o.value)} aria-pressed={draft.screensaver_style === o.value}
                className={`rounded-xl p-3 text-right ring-1 transition ${draft.screensaver_style === o.value ? "bg-violet-50 ring-2 ring-violet-500" : "bg-white ring-slate-200"}`}>
                <span className="block font-bold">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.hint}</span>
              </button>
            ))}
          </div>
          <Field label="שורה מתחת ללוגו (אפשר להשאיר ריק)">
            <input className={input} value={draft.screensaver_tagline} maxLength={80} placeholder="✦ ברוכים הבאים לקרקס ✦"
              onChange={(e) => set("screensaver_tagline", e.target.value)} />
          </Field>
        </Section>

        <Section title="✍️ טקסטים והנחיות">
          <Field label="כותרת האירוע">
            <input className={input} value={draft.event_title} maxLength={120} onChange={(e) => set("event_title", e.target.value)} />
          </Field>
          <Field label="לוגו האירוע (טקסט באנגלית בסגנון קרקס)">
            <input className={input} dir="ltr" value={draft.logo_text} maxLength={40} placeholder="Emma's Circus"
              onChange={(e) => set("logo_text", e.target.value)} />
          </Field>
          <div className="rounded-xl border-2 border-dashed border-violet-300 bg-violet-50/50 p-3 text-sm">
            <p className="mb-2 text-slate-600">או העלו <b>תמונת לוגו</b> (PNG שקוף עדיף). היא תחליף את הטקסט בשומר המסך, בטלפון, בשלט, בדף התמונה ובאלבום.</p>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={logoRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
              <button type="button" onClick={() => logoRef.current?.click()} disabled={logoUploading} className="btn bg-white text-violet-700 shadow-sm">
                {logoUploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} העלאת לוגו
              </button>
              {draft.logo_image_url && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded logo */}
                  <img src={draft.logo_image_url} alt="הלוגו" className="h-12 w-auto rounded bg-slate-800/80 p-1" />
                  <button type="button" onClick={() => set("logo_image_url", null)} className="text-xs text-rose-600">הסרת הלוגו (חזרה לטקסט)</button>
                </>
              )}
            </div>
            {draft.logo_image_url && (
              <div className="mt-3">
                <Toggle label="להטביע את הלוגו על כל תמונה" checked={draft.logo_on_photo} onChange={(v) => set("logo_on_photo", v)} />
                <p className="mt-1 text-xs text-slate-500">הלוגו מוקטן לפי גודל התמונה: ליד הכותרת בתיבת הטקסט, ובפולארויד מתחת לברכה. בלי תיבת טקסט, כחותמת קטנה בפינה.</p>
              </div>
            )}
          </div>
          <Field label="שם החוגג/ת">
            <input className={input} value={draft.celebrant_name} maxLength={40} placeholder="אמה"
              onChange={(e) => set("celebrant_name", e.target.value)} />
          </Field>
          <Field label="כותרת משנה (אופציונלי)">
            <input className={input} value={draft.event_subtitle} maxLength={160} placeholder="למשל: 13.12.2026 · אולמי הגן" onChange={(e) => set("event_subtitle", e.target.value)} />
          </Field>
          <div className="rounded-xl border-2 border-violet-200 bg-violet-50/40 p-3">
            <p className="mb-1 font-bold text-slate-700">🖼️ הטקסט שמודפס על התמונות</p>
            <p className="mb-2 text-xs text-slate-500">מופיע ליד הלוגו בתיבת הטקסט, ובפולארויד מתחת לברכה. אפשר לכתוב כאן משהו אחר מכותרת האירוע, למשל תאריך.</p>
            <Toggle label="כמו כותרת האירוע וכותרת המשנה" checked={draft.photo_title === null && draft.photo_subtitle === null}
              onChange={(v) => { set("photo_title", v ? null : draft.event_title); set("photo_subtitle", v ? null : draft.event_subtitle); }} />
            {(draft.photo_title !== null || draft.photo_subtitle !== null) && (
              <div className="mt-3 space-y-3">
                <Field label="שורה ראשית (ריק = בלי)">
                  <input className={input} value={draft.photo_title ?? ""} maxLength={120} placeholder={draft.event_title}
                    onChange={(e) => set("photo_title", e.target.value)} />
                </Field>
                <Field label="שורה שנייה, קטנה (תאריך / טקסט, ריק = בלי)">
                  <input className={input} value={draft.photo_subtitle ?? ""} maxLength={160} placeholder="למשל: 13.12.2026"
                    onChange={(e) => set("photo_subtitle", e.target.value)} />
                </Field>
                <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  📅 הוספת תאריך לשורה השנייה:
                  <input type="date" className="rounded-lg border border-slate-300 px-2 py-1"
                    onChange={(e) => {
                      const [y, m, d] = e.target.value.split("-");
                      if (!y || !m || !d) return;
                      const date = `${d}.${m}.${y}`;
                      const cur = (draft.photo_subtitle ?? "").trim();
                      set("photo_subtitle", cur ? `${cur} · ${date}` : date);
                      e.target.value = "";
                    }} />
                </label>
              </div>
            )}
          </div>
          <Field label="מסגרת לברכה על הפולארויד">
            <Chips value={draft.blessing_frame} onChange={(v) => set("blessing_frame", v)} options={BLESSING_FRAMES} />
            <p className="mt-1 text-xs text-slate-500">רואים אותה בתצוגה למעלה כשעורכים את עיצוב הפולארויד עם &quot;תצוגה מקדימה של ברכה&quot;.</p>
          </Field>
          <Field label="כתב יד לברכות (על הפולארויד ובספר האלבום)">
            <div className="grid grid-cols-2 gap-2">
              {BLESSING_FONTS.map((f) => (
                <button key={f} type="button" onClick={() => set("blessing_font", f)} style={{ fontFamily: `"${f}"` }}
                  className={`rounded-xl border-2 px-3 py-2 text-xl ${draft.blessing_font === f ? "border-violet-600 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-700"}`}>
                  איזה כיף לחגוג! <span className="block font-sans text-[11px] text-slate-400" dir="ltr">{f}</span>
                </button>
              ))}
            </div>
          </Field>
          <Field label="בנק הנחיות לצילום (שורה לכל הנחיה)" hint={`${draft.prompts.length} הנחיות`}>
            <textarea className={`${input} min-h-56 leading-relaxed`} dir="rtl" value={promptText}
              onChange={(e) => {
                setPromptText(e.target.value);
                const bank = e.target.value.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 80);
                if (bank.length) set("prompts", bank);
              }} />
          </Field>
          <p className="-mt-2 text-xs text-slate-400">
            בכל צילום מוגרלת הנחיה אחרת מהבנק, בלי חזרות באותו סשן. ההנחיות מופיעות בטלפון של המצטלם, והטאבלט נשאר נקי.
          </p>
        </Section>

        <Section title="⚙️ התנהגות העמדה">
          <Slider label="ספירה לאחור לפני כל צילום" value={draft.countdown_seconds} min={1} max={10} unit=" שנ׳" onChange={(v) => set("countdown_seconds", v)} />
          <Slider label="איפוס אוטומטי אחרי" value={draft.auto_reset_seconds} min={5} max={120} unit=" שנ׳" onChange={(v) => set("auto_reset_seconds", v)} />
          <Toggle label="יצירת GIF מונפש (בפריסות מרובות תמונות)" checked={draft.enable_gif} onChange={(v) => set("enable_gif", v)} />
        </Section>

        <Section title="🎨 עיצוב אישי לאורחים">
          <Toggle label="אורחים יכולים לשנות את העיצוב אחרי הצילום" checked={draft.guest_restyle} onChange={(v) => set("guest_restyle", v)} />
          <p className="-mt-1 text-xs text-slate-500">בדף התמונה שלהם יופיע כפתור «עיצוב אישי»: בחירת צורת חיתוך, מסגרת ומסגרת לברכה, וגם איך העמוד שלהם ייראה בספר האלבום.</p>
        </Section>

        <Section title="⏳ תור למצלמה">
          <p className="-mt-2 text-sm text-slate-500">
            אורחים סורקים QR ונכנסים לתור מהטלפון. כשמגיע התור שלהם, הטלפון הופך לכפתור הצילום והתמונה נפתחת אצלם.
            כשהתור ריק אפשר עדיין ללחוץ ישירות על האייפד.
          </p>
          <Toggle label="הפעלת תור דרך QR" checked={draft.queue_enabled} onChange={(v) => set("queue_enabled", v)} />
          <Toggle label="חובת נוכחות: לבחור בטלפון את הציור שמופיע באייפד" checked={draft.proximity_check} onChange={(v) => set("proximity_check", v)} />
          <p className="-mt-1 text-xs text-slate-500">כך אי אפשר להצטלם מרחוק: רק מי שעומד מול האייפד רואה איזה ציור ללחוץ.</p>
          {draft.queue_enabled && (
            <>
              <Slider label="זמן ללחוץ כשמגיע התור" value={draft.queue_turn_seconds} min={15} max={180} unit=" שנ׳" onChange={(v) => set("queue_turn_seconds", v)} />
              <a href={eventPath(saved.slug, "/queue/poster")} target="_blank" className="btn w-full bg-violet-50 text-violet-700">
                <ExternalLink className="size-4" /> שלט QR להדפסה (לשים ליד העמדה)
              </a>
              {saved.queue_enabled && <QueuePanel pin={pin} eventId={saved.id} />}
            </>
          )}
        </Section>

        <Section title="🔐 קוד ניהול">
          <Field label="שינוי קוד PIN (אופציונלי)">
            <div className="flex items-center gap-2">
              <KeyRound className="size-5 text-slate-400" />
              <input className={input} inputMode="numeric" dir="ltr" placeholder="4–12 ספרות" value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 12))} />
            </div>
          </Field>
        </Section>
      </div>
    </div>
  );
}
