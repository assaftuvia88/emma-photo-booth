"use client";
import { prepareImage } from "@/lib/imagePrep";
import { eventPath } from "@/lib/eventPaths";
import { useRef, useState } from "react";
import { Check, ImagePlus, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { BackCover, FrontCover } from "@/components/album/Covers";
import { AlbumCover, BoothConfig, COVER_FONTS, COVER_STYLES, normalizeConfig } from "@/lib/config";
import { Chips, ColorInput, Field, input, Section } from "./ui";

const PALETTES: { name: string; bg: string; text: string; accent: string }[] = [
  { name: "בורדו וזהב", bg: "#5B2A3C", text: "#F6E7C1", accent: "#D4AF37" },
  { name: "נייבי", bg: "#1E2A44", text: "#F3EBDD", accent: "#C9A45C" },
  { name: "ורוד פודרה", bg: "#F4D6DC", text: "#6B2D3E", accent: "#B76E79" },
  { name: "ירוק זית", bg: "#3F4A35", text: "#EFE8D5", accent: "#C8B273" },
  { name: "שמנת", bg: "#F5EFE3", text: "#3B3A36", accent: "#B99A5B" },
];

export default function CoverTab({ pin, saved }: { pin: string; saved: BoothConfig }) {
  const [cover, setCover] = useState<AlbumCover>(saved.album_cover);
  const [base, setBase] = useState<AlbumCover>(saved.album_cover);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(cover) !== JSON.stringify(base);

  // a newer saved cover arrived (Realtime / after save): adopt it unless the admin has unsaved edits.
  // Adjusting state while rendering (instead of in an effect) avoids a stale extra render.
  const [prevSaved, setPrevSaved] = useState(saved.album_cover);
  if (saved.album_cover !== prevSaved) {
    setPrevSaved(saved.album_cover);
    if (!dirty) setCover(saved.album_cover);
    setBase(saved.album_cover);
  }

  const set = <K extends keyof AlbumCover>(k: K, v: AlbumCover[K]) => setCover((c) => ({ ...c, [k]: v }));

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/config", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin, event: saved.id, config: { album_cover: cover } }),
      });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      const fresh = normalizeConfig(d.config).album_cover;
      setBase(fresh); setCover(fresh);
      setMsg({ ok: true, text: "הכריכה נשמרה — האלבום מתעדכן ✨" });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setBusy(false); setTimeout(() => setMsg(null), 4000); }
  };

  const upload = async (f: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("pin", pin); fd.append("file", await prepareImage(f, { maxSide: 2000, png: false })); fd.append("kind", "cover");
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({ error: r.status === 413 ? "הקובץ גדול מדי" : `שגיאת שרת (${r.status}), נסו שוב` }));
      if (!r.ok) throw new Error(d.error);
      setCover((c) => ({ ...c, image_url: d.url, style: c.style === "minimal" ? "classic" : c.style }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="lg:order-2">
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className="grid grid-cols-2 gap-4 rounded-2xl bg-gradient-to-br from-stone-200 to-stone-300 p-5">
            <div>
              <p className="mb-1.5 text-center text-xs font-medium text-stone-600">כריכה קדמית</p>
              <div className="aspect-[3/4] overflow-hidden rounded-r-md rounded-l-sm shadow-[0_15px_35px_-10px_rgba(0,0,0,.5)]">
                <FrontCover cover={cover} title={saved.event_title} subtitle={saved.event_subtitle} />
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-center text-xs font-medium text-stone-600">כריכה אחורית</p>
              <div className="aspect-[3/4] overflow-hidden rounded-l-md rounded-r-sm shadow-[0_15px_35px_-10px_rgba(0,0,0,.5)]">
                <BackCover cover={cover} title={saved.event_title} />
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || !dirty} className="btn flex-1 bg-violet-600 text-white">
              {busy ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />} שמירת הכריכה
            </button>
            <button onClick={() => setCover(base)} disabled={!dirty} className="btn border border-slate-200 bg-white text-slate-600" title="ביטול שינויים" aria-label="ביטול שינויים"><RotateCcw className="size-5" /></button>
            <a href={eventPath(saved.slug, "/album")} target="_blank" className="btn border border-slate-200 bg-white text-slate-600">צפייה באלבום</a>
          </div>
          {msg && (
            <p className={`rounded-xl px-4 py-2 text-sm font-medium ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {msg.ok && <Check className="mb-0.5 ml-1 inline size-4" />}{msg.text}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-5 lg:order-1">
        <Section title="📖 סגנון הכריכה">
          <Chips value={cover.style} onChange={(v) => set("style", v)} options={COVER_STYLES} />
          {cover.style === "photo" && !cover.image_url && <p className="text-sm text-amber-600">בסגנון הזה צריך להעלות תמונה לכריכה 👇</p>}
        </Section>

        <Section title="🖼️ תמונת כריכה">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="btn bg-violet-50 text-violet-700">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} {cover.image_url ? "החלפת תמונה" : "העלאת תמונה"}
            </button>
            {cover.image_url && (
              <button type="button" onClick={() => set("image_url", null)} className="btn px-3 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /> הסרה</button>
            )}
          </div>
          <p className="text-xs text-slate-400">למשל תמונה של {saved.celebrant_name}. בסגנון קלאסי היא מופיעה בחלון מקושת, ובסגנון ״תמונה״ היא ממלאת את כל הכריכה.</p>
        </Section>

        <Section title="✍️ טקסטים">
          <Field label="כותרת הכריכה">
            <input className={input} value={cover.title} maxLength={120} placeholder={saved.event_title} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="כותרת משנה">
            <input className={input} value={cover.subtitle} maxLength={160} placeholder={saved.event_subtitle || "למשל: האלבום של המסיבה · דצמבר 2026"} onChange={(e) => set("subtitle", e.target.value)} />
          </Field>
          <Field label="טקסט הכריכה האחורית">
            <input className={input} value={cover.back_text} maxLength={200} onChange={(e) => set("back_text", e.target.value)} />
          </Field>
          <Field label="גופן">
            <div className="grid grid-cols-3 gap-2">
              {COVER_FONTS.map((f) => (
                <button key={f} type="button" onClick={() => set("font_family", f)} style={{ fontFamily: `"${f}"` }}
                  className={`rounded-xl border-2 px-2 py-2 text-lg ${cover.font_family === f ? "border-violet-600 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-700"}`}>
                  האלבום <span className="block font-sans text-[10px] text-slate-400" dir="ltr">{f}</span>
                </button>
              ))}
            </div>
          </Field>
        </Section>

        <Section title="🎨 צבעים">
          <div className="flex flex-wrap gap-2">
            {PALETTES.map((p) => (
              <button key={p.name} type="button" onClick={() => setCover((c) => ({ ...c, bg_color: p.bg, text_color: p.text, accent_color: p.accent }))}
                className="flex items-center gap-2 rounded-full border border-slate-200 py-1 pl-3 pr-1 text-sm text-slate-600 hover:border-violet-400">
                <span className="flex size-6 items-center justify-center rounded-full text-[10px] font-bold" style={{ background: p.bg, color: p.accent }}>✦</span>{p.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <ColorInput label="רקע" value={cover.bg_color} onChange={(v) => set("bg_color", v)} />
            <ColorInput label="טקסט" value={cover.text_color} onChange={(v) => set("text_color", v)} />
            <ColorInput label="הדגשה" value={cover.accent_color} onChange={(v) => set("accent_color", v)} />
          </div>
        </Section>
      </div>
    </div>
  );
}
