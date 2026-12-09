"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BookOpen, Check, Download, Loader2, PenLine, Share2 } from "lucide-react";
import CompositionCanvas from "@/components/CompositionCanvas";
import KeyboardHint from "@/components/circus/KeyboardHint";
import { displayImage, PhotoSession, resolveLayout, SESSION_COLUMNS } from "@/lib/config";
import { makeT } from "@/lib/texts";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { saveToGallery, shareImage } from "@/lib/download";
import { Img } from "@/lib/compose";
import { loadSessionImages, MAX_BLESSING, saveBlessingText, sessionTemplate, stampPolaroidBlessing } from "@/lib/blessing";

type View = "final" | "gif" | "raw";

export default function GuestPage() {
  const { id } = useParams<{ id: string }>();
  const { config } = useBoothConfig();
  useThemeVars(config);
  const t = makeT(config);
  const [s, setS] = useState<PhotoSession | null>(null);
  const [missing, setMissing] = useState(false);
  const [view, setView] = useState<View>("final");
  const [busy, setBusy] = useState<string | null>(null);

  // blessing editor
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [shots, setShots] = useState<Img[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);

  // The polaroid preview redraws a full-resolution canvas. Doing that on every keystroke blocked the main
  // thread on mid-range Androids (laggy / dropped IME input) — so it follows the text after a short pause.
  useEffect(() => {
    const h = setTimeout(() => setPreviewText(text), 250);
    return () => clearTimeout(h);
  }, [text]);

  // sessionTemplate() builds a new object each call; memoise it so typing doesn't trigger canvas redraws
  const template = useMemo(() => (s && config ? sessionTemplate(s, config) ?? resolveLayout(config, "polaroid") : null), [s, config]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    let shown = false; // a row is on screen: catch-up re-fetches must never flip it to "not found"
    const sb = supabase();
    const load = async () => {
      const { data } = await sb.from("photo_sessions").select(SESSION_COLUMNS).eq("id", id).maybeSingle();
      if (!alive) return;
      if (data) { shown = true; setS(data as PhotoSession); setMissing(false); }
      else if (!shown) setMissing(true); // first load only; a later successful load clears it again
    };
    load();
    const ch = sb.channel(`p-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "photo_sessions", filter: `id=eq.${id}` },
        (p) => { if (p.eventType !== "DELETE") { shown = true; setS(p.new as PhotoSession); setMissing(false); } })
      .subscribe((status) => { if (status === "SUBSCRIBED") load(); }); // catch up after (re)connect

    // iPads/phones drop websockets when asleep — refetch when we come back.
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", load);

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", load);
      sb.removeChannel(ch);
    };
  }, [id]);

  const polaroid = s?.layout_mode === "polaroid";

  // load the original shots when the guest starts writing on a polaroid (for the live preview)
  useEffect(() => {
    if (!editing || !polaroid || shots || !s) return;
    loadSessionImages(s.raw_photo_urls).then(setShots).catch(() => setErr("לא הצלחנו לטעון את התמונה לעריכה"));
  }, [editing, polaroid, shots, s]);

  if (missing) return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
      <span className="text-6xl">🤔</span>
      <p className="text-2xl font-black" style={{ color: "var(--ink)" }}>התמונה לא נמצאה</p>
      <Link href="/album" className="btn btn-accent min-h-14 px-8 text-lg"><BookOpen className="size-5" /> לכל האלבום</Link>
    </main>
  );
  if (!s || !config || !template) return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-4">
      <Loader2 className="size-10 animate-spin" style={{ color: "var(--accent)" }} />
      <p className="font-bold" style={{ color: "var(--ink)" }}>מביאים את התמונה…</p>
    </main>
  );

  const mainImage = displayImage(s)!;
  const hasGif = !!s.gif_url;
  const hasRaw = s.raw_photo_urls.length > 1;
  const current = view === "gif" && s.gif_url ? s.gif_url : mainImage;
  const ext = view === "gif" ? "gif" : "jpg";
  const blessingFont = `"${config.blessing_font}", cursive`;

  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } finally { setBusy(null); } };

  const startEdit = () => { setText(s.guest_message ?? ""); setEditing(true); setDone(false); setErr(null); setView("final"); };

  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    setSaving(true); setErr(null);
    try {
      if (polaroid) {
        const url = await stampPolaroidBlessing({ id: s.id, template, text: t, shots: shots ?? undefined, rawUrls: s.raw_photo_urls });
        setS({ ...s, guest_message: t, blessing_image_url: url });
      } else {
        await saveBlessingText(s.id, t);
        setS({ ...s, guest_message: t });
      }
      setEditing(false); setDone(true);
    } catch (e) {
      setErr((e as Error).message || "משהו השתבש, נסו שוב");
    } finally { setSaving(false); }
  };

  const livePreview = editing && polaroid && shots;

  return (
    <main className="event-theme event-glow min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="animate-rise text-center">
          <p className="text-sm font-bold" style={{ color: "var(--ink)", opacity: .75 }}>
            {config.event_title}{config.event_subtitle ? ` · ${config.event_subtitle}` : ""}
          </p>
          <h1 className="text-[1.75rem] font-black leading-tight" style={{ color: "var(--page-text, var(--text))" }}>{t("p_title")}</h1>
        </header>

        {!editing && (hasGif || hasRaw) && (
          <div className="on-banner mx-auto flex gap-1 rounded-full p-1 shadow-sm" style={{ background: "var(--banner)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            {([["final", "התמונה"], ...(hasGif ? [["gif", "GIF מונפש"]] : []), ...(hasRaw ? [["raw", "תמונות בודדות"]] : [])] as [View, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className="min-h-11 rounded-full px-4 text-sm font-bold transition"
                style={view === k ? { background: "var(--accent)", color: "#fff" } : { color: "var(--ink)" }}>{l}</button>
            ))}
          </div>
        )}

        {view === "raw" && !editing ? (
          <div className="grid grid-cols-2 gap-3">
            {s.raw_photo_urls.map((u, i) => (
              <button key={u} onClick={() => run(`raw${i}`, () => saveToGallery(u, `photo-${s.id}-${i + 1}.jpg`))} className="animate-pop relative overflow-hidden rounded-2xl shadow-lg" style={{ animationDelay: `${i * 60}ms` }} aria-label={`הורדת תמונה ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="w-full" />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/55 p-2.5 text-white">
                  {busy === `raw${i}` ? <Loader2 className="size-5 animate-spin" /> : <Download className="size-5" />}
                </span>
              </button>
            ))}
          </div>
        ) : livePreview ? (
          <CompositionCanvas config={template} photos={shots} blessing={previewText || " "} className="!rounded-3xl !shadow-2xl" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={current} src={current} alt="התמונה שלכם" className="animate-reveal w-full rounded-3xl shadow-[0_24px_60px_-20px_rgb(0_0_0/.45)] ring-1 ring-black/5" />
        )}

        {/* ---- save / share: right under the photo, above the fold ---- */}
        {!editing && view !== "raw" && (
          <div className="grid grid-cols-[1.35fr_1fr] gap-3">
            <button onClick={() => run("dl", () => saveToGallery(current, `${config.event_title.slice(0, 20)}-${s.id}.${ext}`))} className="btn btn-accent min-h-16 whitespace-nowrap px-3 text-lg">
              {busy === "dl" ? <Loader2 className="size-6 animate-spin" /> : <Download className="size-6" />} {t("p_save")}
            </button>
            <button onClick={() => run("share", () => shareImage(current, `photo-${s.id}.${ext}`))}
              className="btn min-h-16 whitespace-nowrap px-3 text-lg text-white" style={{ background: "linear-gradient(180deg,#2fe07a,#1fae55)", boxShadow: "0 10px 24px -10px #1fae55", textShadow: "0 1px 2px rgb(0 0 0 / .2)" }}>
              {busy === "share" ? <Loader2 className="size-6 animate-spin" /> : <Share2 className="size-6" />} {t("p_share")}
            </button>
          </div>
        )}

        {/* ---- blessing ---- */}
        {editing ? (
          <div className="on-banner animate-rise space-y-3 rounded-3xl p-4 shadow-lg" style={{ background: "var(--banner)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent), 0 14px 34px -16px rgb(0 0 0 / .35)" }}>
            <p className="text-lg font-black" style={{ color: "var(--ink)" }}>{polaroid ? "✍️ כתבו ברכה, והיא תיכתב על הפולארויד" : "💌 כתבו ברכה, והיא תופיע לצד התמונה בספר האלבום"}</p>
            <textarea ref={areaRef} lang="he" dir="rtl" inputMode="text" enterKeyHint="done" autoComplete="off" aria-label="הברכה" value={text} autoFocus rows={3} maxLength={polaroid ? MAX_BLESSING : 280} onChange={(e) => setText(e.target.value)}
              placeholder={polaroid ? `מזל טוב ${config.celebrant_name}! 💕` : "כתבו כאן את הברכה…"}
              className="w-full resize-none rounded-2xl border-2 bg-white p-3 text-2xl leading-snug text-slate-800 outline-none transition focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_30%,transparent)]"
              style={{ borderColor: "var(--accent)", fontFamily: blessingFont }} />
            <KeyboardHint target={areaRef} />
            <div className="flex items-center justify-between text-xs" style={{ color: "var(--ink)", opacity: .7 }}>
              <span>{polaroid && !shots && !err ? "טוען תצוגה מקדימה…" : ""}</span>
              <span className="tabular-nums" dir="ltr">{text.length}/{polaroid ? MAX_BLESSING : 280}</span>
            </div>
            {err && <p role="alert" className="text-sm font-bold text-rose-700">{err}</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <button onClick={submit} disabled={saving || !text.trim()} className="btn btn-accent min-h-14 text-lg">
                {saving ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />}
                {polaroid ? "הצמידו לפולארויד" : "שמרו ברכה"}
              </button>
              <button onClick={() => setEditing(false)} className="btn btn-ghost min-h-14">ביטול</button>
            </div>
          </div>
        ) : (
          <section className="on-banner space-y-3 rounded-3xl p-4" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            {done && (
              <p className="animate-pop flex items-center justify-center gap-2 font-bold" style={{ color: "var(--ink)" }}><Check className="size-5" /> {polaroid ? "הברכה הוצמדה לפולארויד 💖" : "הברכה נשמרה באלבום 💖"}</p>
            )}
            {s.guest_message && !polaroid ? ( // on a polaroid the blessing is already written on the photo itself
              <figure className="relative rounded-2xl bg-white/70 px-5 pb-4 pt-6 text-center">
                <span aria-hidden className="absolute right-3 top-0 text-5xl leading-none" style={{ color: "var(--accent)" }}>”</span>
                <blockquote className="text-2xl leading-snug text-slate-700" style={{ fontFamily: blessingFont }}>{s.guest_message}</blockquote>
              </figure>
            ) : !s.guest_message && (
              <div className="text-center">
                <p className="text-lg font-black" style={{ color: "var(--ink)" }}>{t("p_blessing_card")}</p>
                <p className="text-sm" style={{ color: "var(--ink)", opacity: .75 }}>{polaroid ? "היא תיכתב בכתב יד על הפולארויד ותופיע בספר האלבום" : "היא תופיע לצד התמונה בספר האלבום"}</p>
              </div>
            )}
            <button onClick={startEdit} className={`btn min-h-14 w-full text-lg ${s.guest_message ? "btn-ghost" : "btn-accent"}`}>
              <PenLine className="size-5" />
              {s.guest_message ? "עריכת הברכה" : polaroid ? "כתבו ברכה על הפולארויד ✍️" : "הוסיפו ברכה לאלבום 💌"}
            </button>
          </section>
        )}

        <Link href="/album" className="btn btn-ghost min-h-14 text-lg">
          <BookOpen className="size-5" /> {t("p_album")}
        </Link>
        <Link href="/queue" className="btn btn-ghost min-h-14 text-lg">{t("p_again")}</Link>
      </div>
    </main>
  );
}
