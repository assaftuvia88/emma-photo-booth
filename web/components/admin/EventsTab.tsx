"use client";
import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Archive, ArchiveRestore, Check, Copy, ExternalLink, FileDown, Loader2, Plus } from "lucide-react";
import { BoothConfig, siteUrl } from "@/lib/config";
import { eventPath, SLUG_RE } from "@/lib/eventPaths";
import { downloadSign, renderSign, SIGN_SIZES, SignKind, SignSize } from "@/lib/signPdf";
import { THEME_IDS, THEMES, ThemeId, themePatch } from "@/lib/themes";
import { Chips, Field, input, Section } from "./ui";

const LINKS: { path: string; label: string; hint: string }[] = [
  { path: "/booth", label: "📷 מסך העמדה", hint: "לאייפד שעל החצובה" },
  { path: "/queue", label: "⏳ תור לצילום", hint: "האורחים סורקים מהשלט" },
  { path: "/album", label: "📖 האלבום החי", hint: "לשתף עם כולם" },
  { path: "/remote", label: "📱 שלט רחוק", hint: "צילום מהטלפון בלי תור" },
];

/** Events: links of the chosen event, printable PDF signs, a new event, archive. */
export default function EventsTab({ pin, current, events, onSwitch, onChanged }: {
  pin: string; current: BoothConfig; events: BoothConfig[]; onSwitch: (id: number) => void; onChanged: (newId?: number) => void;
}) {
  const base = siteUrl();
  const url = (p: string) => `${base}${eventPath(current.slug, p)}`;
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (u: string) => { try { await navigator.clipboard.writeText(u); setCopied(u); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ } };

  // ---- PDF signs ----
  const [kind, setKind] = useState<SignKind>("queue");
  const [size, setSize] = useState<SignSize>("a4");
  const qrRef = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const signUrl = url(kind === "queue" ? "/queue" : "/album");
  useEffect(() => {
    let alive = true;
    const qr = qrRef.current;
    if (!qr) return;
    renderSign(current, kind, size, qr, signUrl)
      .then((c) => { if (alive) setPreview(c.toDataURL("image/jpeg", 0.8)); })
      .catch(() => { if (alive) setPreview(null); });
    return () => { alive = false; };
  }, [current, kind, size, signUrl]);
  const pdf = async () => {
    if (!qrRef.current) return;
    setPdfBusy(true);
    try { await downloadSign(current, kind, size, qrRef.current, signUrl); } finally { setPdfBusy(false); }
  };

  // ---- new event ----
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [theme, setTheme] = useState<ThemeId | "copy">("copy");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const slugOk = SLUG_RE.test(slug);
  const create = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/events", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin, action: "create", name, slug, copy_from: current.id }),
      });
      const d = await r.json().catch(() => ({ error: `שגיאת שרת (${r.status})` }));
      if (!r.ok) throw new Error(d.error);
      const ev = d.event as BoothConfig;
      if (theme !== "copy") {
        // dress the new event in the chosen concept
        const patch = themePatch(THEMES[theme], { ...current, ...ev });
        const r2 = await fetch("/api/admin/config", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ pin, event: ev.id, config: patch }),
        });
        if (!r2.ok) throw new Error((await r2.json().catch(() => ({}))).error ?? "האירוע נוצר, אבל הקונספט לא הוחל");
      }
      setName(""); setSlug(""); setTheme("copy");
      setMsg({ ok: true, text: `האירוע «${ev.event_title}» נוצר ✨` });
      onChanged(ev.id);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || "שגיאה" });
    } finally { setBusy(false); }
  };

  const archive = async (ev: BoothConfig, archived: boolean) => {
    if (archived && !confirm(`להעביר את «${ev.event_title}» לארכיון? התמונות נשמרות, והעמדה והתור נסגרים.`)) return;
    const r = await fetch("/api/admin/events", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ pin, action: "archive", event: ev.id, archived }),
    });
    if (r.ok) onChanged(); else alert((await r.json().catch(() => ({}))).error ?? "שגיאה");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-5">
        <Section title={`🔗 הלינקים של «${current.event_title}»`}>
          <p className="-mt-2 text-sm text-slate-500">לכל אירוע כתובות משלו: <b dir="ltr">{eventPath(current.slug, "/…")}</b>. התמונות, התור והעיצוב נפרדים לגמרי.</p>
          <ul className="space-y-2">
            {LINKS.map((l) => {
              const u = url(l.path);
              return (
                <li key={l.path} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-700">{l.label} <span className="text-xs font-normal text-slate-400">· {l.hint}</span></p>
                    <p dir="ltr" className="truncate text-left text-xs text-slate-500">{u}</p>
                  </div>
                  <button type="button" onClick={() => copy(u)} className="btn px-2.5 py-2 text-slate-600 hover:bg-slate-100" aria-label={`העתקת ${l.label}`}>
                    {copied === u ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                  </button>
                  <a href={u} target="_blank" rel="noreferrer" className="btn px-2.5 py-2 text-slate-600 hover:bg-slate-100" aria-label={`פתיחת ${l.label}`}><ExternalLink className="size-4" /></a>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="🖨️ שלטים להדפסה (PDF)">
          <Field label="איזה שלט">
            <Chips value={kind} onChange={setKind} options={[{ value: "queue", label: "⏳ QR לתור" }, { value: "album", label: "📖 QR לאלבום" }]} />
          </Field>
          <Field label="גודל">
            <Chips value={size} onChange={setSize} options={SIGN_SIZES} />
          </Field>
          <button type="button" onClick={pdf} disabled={pdfBusy || !preview} className="btn w-full bg-violet-600 text-white">
            {pdfBusy ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />} הורדת PDF
          </button>
          {size === "tent" && <p className="text-xs text-slate-500">מדפיסים A4 לרוחב, מקפלים בקו המקווקו ומעמידים על השולחן: רואים את השלט משני הצדדים.</p>}
          <div className="flex justify-center rounded-xl bg-slate-100 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- generated preview (data URL) */}
            {preview ? <img src={preview} alt="תצוגה מקדימה של השלט" className="max-h-[420px] w-auto rounded shadow-lg" /> : <Loader2 className="my-16 size-8 animate-spin text-violet-500" />}
          </div>
          {/* the QR drawn at print resolution (hidden, used for the PDF) */}
          <div className="hidden"><QRCodeCanvas ref={qrRef} value={signUrl} size={900} level="M" marginSize={0} /></div>
        </Section>
      </div>

      <div className="space-y-5">
        <Section title="➕ אירוע חדש">
          <p className="-mt-2 text-sm text-slate-500">האירוע החדש מקבל עותק של ההגדרות של «{current.event_title}» (טקסטים, לוגו, עיצוב). אפשר לבחור לו קונספט אחר כבר עכשיו.</p>
          <Field label="שם האירוע">
            <input className={input} value={name} maxLength={120} placeholder="למשל: יום הולדת 5 לנועה" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="כתובת (באנגלית)" hint="אותיות קטנות באנגלית, ספרות ומקף. זה מה שיופיע בלינק ובקוד ה-QR.">
            <div className="flex items-center gap-2" dir="ltr">
              <span className="shrink-0 text-sm text-slate-400">/e/</span>
              <input className={input} dir="ltr" value={slug} maxLength={40} placeholder="noa-5"
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} />
            </div>
          </Field>
          <Field label="קונספט">
            <Chips value={theme} onChange={setTheme}
              options={[{ value: "copy" as const, label: "כמו האירוע הנוכחי" }, ...THEME_IDS.map((id) => ({ value: id, label: `${THEMES[id].emoji} ${THEMES[id].name}` }))]} />
          </Field>
          {msg && <p className={`rounded-xl px-3 py-2 text-sm font-bold ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{msg.text}</p>}
          <button type="button" onClick={create} disabled={busy || !name.trim() || !slugOk} className="btn w-full bg-violet-600 text-white">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} יצירת האירוע
          </button>
        </Section>

        <Section title="📚 כל האירועים">
          <ul className="space-y-2">
            {events.map((ev) => (
              <li key={ev.id} className={`flex items-center gap-2 rounded-xl border p-2.5 ${ev.id === current.id ? "border-violet-400 bg-violet-50" : "border-slate-200 bg-white"} ${ev.archived ? "opacity-60" : ""}`}>
                <span className="text-xl">{THEMES[ev.theme]?.emoji ?? "🎉"}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-700">{ev.event_title}{ev.archived && <span className="mr-1 text-xs font-normal text-slate-400">(בארכיון)</span>}</p>
                  <p dir="ltr" className="truncate text-left text-xs text-slate-500">/e/{ev.slug}</p>
                </div>
                {ev.id === current.id ? (
                  <span className="rounded-full bg-violet-600 px-2.5 py-1 text-xs font-bold text-white">פתוח בניהול</span>
                ) : (
                  <button type="button" onClick={() => onSwitch(ev.id)} className="btn border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700">מעבר</button>
                )}
                {ev.id !== 1 && (
                  <button type="button" onClick={() => archive(ev, !ev.archived)} className="btn px-2 py-1.5 text-slate-500 hover:bg-slate-100"
                    title={ev.archived ? "החזרה מהארכיון" : "העברה לארכיון"} aria-label={ev.archived ? "החזרה מהארכיון" : "העברה לארכיון"}>
                    {ev.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
