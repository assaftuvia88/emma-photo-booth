"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BookOpen, Check, Download, Eye, EyeOff, Loader2, Palette, PenLine, Share2, Trash2 } from "lucide-react";
import CompositionCanvas from "@/components/CompositionCanvas";
import KeyboardHint from "@/components/circus/KeyboardHint";
import { BLESSING_FRAMES, FRAME_OPTIONS, GuestStyle, displayImage, normalizeConfig, PHOTO_SHAPES, PhotoSession, resolveLayout, SESSION_COLUMNS } from "@/lib/config";
import PhotoPage, { POLAROID_STYLE_NAMES, PRINT_STYLE_NAMES, usesPolaroidRecipes } from "@/components/album/PhotoPage";
import { makeT } from "@/lib/texts";
import { eventPath } from "@/lib/eventPaths";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { saveToGallery, shareImage } from "@/lib/download";
import { Img } from "@/lib/compose";
import { cleanGuestStyle, deletePhoto, loadSessionImages, MAX_BLESSING, saveAlbumStyle, setPhotoHidden, saveBlessingText, sessionTemplate, stampPolaroidBlessing } from "@/lib/blessing";

type View = "final" | "gif" | "raw";

export default function GuestPage() {
  const { id } = useParams<{ id: string }>();
  const [s, setS] = useState<PhotoSession | null>(null);
  // the photo's own event (known once the row is loaded)
  const { config } = useBoothConfig({ id: s ? s.event_id ?? 1 : null });
  useThemeVars(config);
  const t = makeT(config);
  const [missing, setMissing] = useState(false);
  // the guest deleted the photo: remember where to shoot again (the row, and so its event, is gone)
  const [deleted, setDeleted] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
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

  // guest restyle (when the admin allows it)
  const [styling, setStyling] = useState(false);
  const [draft, setDraft] = useState<GuestStyle>({});
  const [styleMsg, setStyleMsg] = useState<string | null>(null);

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
    if (!((editing && polaroid) || styling) || shots || !s) return;
    loadSessionImages(s.raw_photo_urls).then(setShots).catch(() => setErr("לא הצלחנו לטעון את התמונה לעריכה"));
  }, [editing, styling, polaroid, shots, s]);

  // the template with the guest's not-yet-saved choices, for the live preview
  const styled = useMemo(() => (template && styling ? normalizeConfig({ ...template, ...draft }) : null), [template, styling, draft]);

  if (deleted) return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
      <span className="text-6xl">🗑️</span>
      <p className="text-2xl font-black" style={{ color: "var(--ink)" }}>התמונה נמחקה</p>
      <p style={{ color: "var(--ink)", opacity: .75 }}>היא כבר לא מופיעה באלבום</p>
      <Link href={deleted} className="btn btn-accent min-h-14 px-8 text-lg">📸 להצטלם שוב</Link>
    </main>
  );
  if (missing) return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
      <span className="text-6xl">🤔</span>
      <p className="text-2xl font-black" style={{ color: "var(--ink)" }}>התמונה לא נמצאה</p>
      <Link href="/" className="btn btn-accent min-h-14 px-8 text-lg"><BookOpen className="size-5" /> לדף הבית</Link>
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
        let album = s.album_style ?? null;
        if (album !== null && !usesPolaroidRecipes(s)) { await saveAlbumStyle(s.id, null).catch(() => {}); album = null; }
        setS({ ...s, guest_message: t, blessing_image_url: url, album_style: album });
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

  const albumNames = usesPolaroidRecipes(s) ? POLAROID_STYLE_NAMES : PRINT_STYLE_NAMES;
  const startStyle = () => { setDraft(cleanGuestStyle(s.guest_style)); setStyling(true); setStyleMsg(null); setErr(null); setView("final"); };
  const saveStyle = async () => {
    if (!styled || !shots) return;
    setSaving(true); setErr(null);
    try {
      const g: GuestStyle = { frame_style: styled.frame_style, photo_shape: styled.photo_shape, blessing_frame: styled.blessing_frame };
      const url = await stampPolaroidBlessing({ id: s.id, template: styled, text: polaroid ? s.guest_message ?? "" : "", shots, guestStyle: g });
      let album = s.album_style ?? null;
      // a polaroid that just got its blessing stamped switches to the polaroid page designs — restart from automatic
      if (album !== null && !usesPolaroidRecipes(s) && usesPolaroidRecipes({ ...s, blessing_image_url: url })) {
        await saveAlbumStyle(s.id, null).catch(() => {}); album = null;
      }
      setS({ ...s, blessing_image_url: url, guest_style: g, album_style: album });
      setStyling(false); setStyleMsg("העיצוב נשמר 🎉");
    } catch (e) {
      setErr((e as Error).message || "משהו השתבש, נסו שוב");
    } finally { setSaving(false); }
  };
  const pickAlbum = (v: number | null) => run("album", async () => {
    const prev = s.album_style ?? null;
    setS({ ...s, album_style: v });
    try { await saveAlbumStyle(s.id, v); setStyleMsg("העמוד באלבום עודכן 📖"); }
    catch { setS({ ...s, album_style: prev }); setStyleMsg("לא הצלחנו לשמור, נסו שוב"); }
  });

  return (
    <main className="event-theme event-glow min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="animate-rise text-center">
          {config.logo_image_url && (
            // eslint-disable-next-line @next/next/no-img-element -- public Storage logo
            <img src={config.logo_image_url} alt="" className="mx-auto mb-1 h-14 w-auto max-w-[70vw] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,.25)]" />
          )}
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
        ) : styling && styled ? (
          shots
            ? <CompositionCanvas config={styled} photos={shots} blessing={polaroid ? s.guest_message || " " : undefined} className="!rounded-3xl !shadow-2xl" />
            : <div className="flex aspect-[4/5] items-center justify-center rounded-3xl bg-white/50"><Loader2 className="size-10 animate-spin" style={{ color: "var(--accent)" }} /></div>
        ) : livePreview ? (
          <CompositionCanvas config={template} photos={shots} blessing={previewText || " "} className="!rounded-3xl !shadow-2xl" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={current} src={current} alt="התמונה שלכם" className="animate-reveal w-full rounded-3xl shadow-[0_24px_60px_-20px_rgb(0_0_0/.45)] ring-1 ring-black/5" />
        )}

        {/* ---- save / share: right under the photo, above the fold ---- */}
        {!editing && !styling && view !== "raw" && (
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

        {/* ---- 1. blessing (first), then 2. the personal design with the album page ---- */}
        {styling ? null : editing ? (
          <div className="on-banner animate-rise space-y-3 rounded-3xl p-4 shadow-lg" style={{ background: "var(--banner)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent), 0 14px 34px -16px rgb(0 0 0 / .35)" }}>
            <p className="text-lg font-black" style={{ color: "var(--ink)" }}>{polaroid ? "✍️ כתבו ברכה, והיא תיכתב על הפולארויד" : "💌 כתבו ברכה, והיא תופיע לצד התמונה בספר האלבום"}</p>
            <textarea ref={areaRef} lang="he" dir="rtl" inputMode="text" enterKeyHint="done" autoComplete="off" aria-label="הברכה" value={text} autoFocus rows={3} maxLength={polaroid ? MAX_BLESSING : 280} onChange={(e) => setText(e.target.value)}
              placeholder={polaroid ? `מזל טוב ${config.celebrant_name}! 💕` : "כתבו כאן את הברכה…"}
              className="w-full resize-none rounded-2xl border-2 bg-white p-3 text-2xl leading-snug text-slate-800 outline-none transition focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_30%,transparent)]"
              style={{ borderColor: "var(--accent)", fontFamily: blessingFont }} />
            <KeyboardHint target={areaRef} />
            {!polaroid && (
              // how the blessing will look in the album book (updates while typing)
              <div className="pointer-events-none mx-auto w-[min(70%,17rem)]" aria-hidden>
                <p className="mb-1 text-center text-xs font-bold" style={{ color: "var(--ink)", opacity: .7 }}>כך זה ייראה באלבום 📖</p>
                <div className="paper relative aspect-[3/4] overflow-hidden rounded-md shadow-[0_14px_30px_-14px_rgb(0_0_0/.5)]" dir="rtl" style={{ containerType: "inline-size", background: "#fbf7ee" }}>
                  <PhotoPage s={{ ...s, guest_message: previewText.trim() || null }} n={1} config={config} onDownload={() => {}} />
                </div>
              </div>
            )}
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

        {/* ---- guest's own design (admin toggle) ---- */}
        {config.guest_restyle && !editing && view !== "raw" && (styling ? (
          <div className="on-banner animate-rise space-y-4 rounded-3xl p-4 shadow-lg" style={{ background: "var(--banner)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent), 0 14px 34px -16px rgb(0 0 0 / .35)" }}>
            <p className="text-lg font-black" style={{ color: "var(--ink)" }}>🎨 בחרו עיצוב לתמונה</p>
            <ChipRow title="✂️ צורת התמונה" options={PHOTO_SHAPES} value={styled?.photo_shape} onPick={(v) => setDraft((d) => ({ ...d, photo_shape: v }))} />
            <ChipRow title="🖼️ מסגרת" options={FRAME_OPTIONS.filter((o) => o.value !== "custom_png" || template.frame_style === "custom_png")} value={styled?.frame_style} onPick={(v) => setDraft((d) => ({ ...d, frame_style: v }))} />
            {polaroid && <ChipRow title="💌 מסגרת לברכה" options={BLESSING_FRAMES} value={styled?.blessing_frame} onPick={(v) => setDraft((d) => ({ ...d, blessing_frame: v }))} />}
            {err && <p role="alert" className="text-sm font-bold text-rose-700">{err}</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <button onClick={saveStyle} disabled={saving || !shots} className="btn btn-accent min-h-14 text-lg">
                {saving ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />} שמירת העיצוב
              </button>
              <button onClick={() => setStyling(false)} className="btn btn-ghost min-h-14">ביטול</button>
            </div>
          </div>
        ) : (
          <section className="on-banner space-y-3 rounded-3xl p-4" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            {styleMsg && <p className="animate-pop flex items-center justify-center gap-2 font-bold" style={{ color: "var(--ink)" }}><Check className="size-5" /> {styleMsg}</p>}
            <button onClick={startStyle} className="btn btn-ghost min-h-14 w-full text-lg"><Palette className="size-5" /> עיצוב אישי לתמונה</button>
            <p className="pt-1 text-center text-lg font-black" style={{ color: "var(--ink)" }}>📖 העמוד שלכם בספר האלבום</p>
            <div className="flex flex-wrap justify-center gap-2">
              {[["✨ אוטומטי", null] as const, ...albumNames.map((l, i) => [l, i] as const)].map(([l, v]) => (
                <button key={l} onClick={() => pickAlbum(v)} aria-pressed={(s.album_style ?? null) === v} disabled={busy === "album"}
                  className="min-h-11 rounded-full px-3.5 text-sm font-bold transition"
                  style={(s.album_style ?? null) === v ? { background: "var(--accent)", color: "#fff" } : { background: "rgb(255 255 255 / .7)", color: "#44403c" }}>{l}</button>
              ))}
            </div>
            <div className="pointer-events-none mx-auto w-[min(78%,20rem)]" aria-hidden>
              <div className="paper relative aspect-[3/4] overflow-hidden rounded-md shadow-[0_14px_30px_-14px_rgb(0_0_0/.5)]" dir="rtl" style={{ containerType: "inline-size", background: "#fbf7ee" }}>
                <PhotoPage s={s} n={1} config={config} onDownload={() => {}} />
              </div>
            </div>
          </section>
        ))}

        {/* ---- privacy: hide from the album, or delete ---- */}
        {!editing && !styling && (
          <section className="on-banner space-y-2 rounded-3xl p-4" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            <p className="text-center font-black" style={{ color: "var(--ink)" }}>🔒 מי רואה את התמונה?</p>
            <p className="text-center text-sm" style={{ color: "var(--ink)", opacity: .75 }}>
              {s.hidden ? "התמונה מוסתרת: רק מי שיש לו את הקישור הזה רואה אותה." : "התמונה מופיעה באלבום של כל האורחים."}
            </p>
            <button onClick={() => run("hide", async () => { await setPhotoHidden(s.id, !s.hidden); setS({ ...s, hidden: !s.hidden }); })}
              disabled={busy === "hide"} className="btn btn-ghost min-h-12 w-full">
              {busy === "hide" ? <Loader2 className="size-5 animate-spin" /> : s.hidden ? <Eye className="size-5" /> : <EyeOff className="size-5" />}
              {s.hidden ? "להחזיר לאלבום" : "להסתיר מהאלבום"}
            </button>
            {confirmDel ? (
              <div className="animate-pop space-y-2 rounded-2xl bg-rose-50 p-3 text-center">
                <p className="font-bold text-rose-700">למחוק את התמונה? אי אפשר לבטל את זה.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => run("del", async () => { const back = eventPath(config.slug, "/queue"); await deletePhoto(s.id); setDeleted(back); })}
                    disabled={busy === "del"} className="btn min-h-12 bg-rose-600 text-white">
                    {busy === "del" ? <Loader2 className="size-5 animate-spin" /> : <Trash2 className="size-5" />} כן, למחוק
                  </button>
                  <button onClick={() => setConfirmDel(false)} className="btn btn-ghost min-h-12">ביטול</button>
                </div>
              </div>
            ) : (
              <button onClick={() => setConfirmDel(true)} className="flex min-h-11 w-full items-center justify-center gap-1.5 text-sm font-semibold text-rose-700 underline-offset-4 hover:underline">
                <Trash2 className="size-4" /> מחיקת התמונה
              </button>
            )}
          </section>
        )}

        <Link href={eventPath(config.slug, "/album")} className="btn btn-ghost min-h-14 text-lg">
          <BookOpen className="size-5" /> {t("p_album")}
        </Link>
        <Link href={eventPath(config.slug, "/queue")} className="btn btn-ghost min-h-14 text-lg">{t("p_again")}</Link>
      </div>
    </main>
  );
}

function ChipRow<T extends string>({ title, options, value, onPick }: { title: string; options: { value: T; label: string }[]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-black" style={{ color: "var(--ink)" }}>{title}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} onClick={() => onPick(o.value)} aria-pressed={value === o.value}
            className="min-h-11 rounded-full px-3.5 text-sm font-bold transition"
            style={value === o.value ? { background: "var(--accent)", color: "#fff" } : { background: "rgb(255 255 255 / .75)", color: "#44403c" }}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}
