"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BookOpen, Check, Download, Loader2, PenLine, Share2 } from "lucide-react";
import CompositionCanvas from "@/components/CompositionCanvas";
import { displayImage, PhotoSession, resolveLayout, SESSION_COLUMNS, siteUrl } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { saveToGallery, shareWhatsApp } from "@/lib/download";
import { Img } from "@/lib/compose";
import { loadSessionImages, MAX_BLESSING, saveBlessingText, sessionTemplate, stampPolaroidBlessing } from "@/lib/blessing";

type View = "final" | "gif" | "raw";

export default function GuestPage() {
  const { id } = useParams<{ id: string }>();
  const { config } = useBoothConfig();
  useThemeVars(config);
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
    <main className="event-theme flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-2xl font-bold">התמונה לא נמצאה 🤔</p>
      <Link href="/album" className="btn btn-accent">לכל האלבום 📸</Link>
    </main>
  );
  if (!s || !config) return <main className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></main>;

  const template = sessionTemplate(s, config) ?? resolveLayout(config, "polaroid");
  const mainImage = displayImage(s)!;
  const hasGif = !!s.gif_url;
  const hasRaw = s.raw_photo_urls.length > 1;
  const pageUrl = `${siteUrl()}/p/${s.id}`;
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
    <main className="event-theme min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <header className="text-center">
          <h1 className="text-3xl font-black leading-tight">{config.event_title}</h1>
          {config.event_subtitle && <p className="mt-1 opacity-80">{config.event_subtitle}</p>}
        </header>

        {!editing && (hasGif || hasRaw) && (
          <div className="mx-auto flex gap-1 rounded-2xl p-1" style={{ background: "var(--banner)" }}>
            {([["final", "התמונה"], ...(hasGif ? [["gif", "GIF מונפש"]] : []), ...(hasRaw ? [["raw", "תמונות בודדות"]] : [])] as [View, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setView(k)} className="rounded-xl px-4 py-2 text-sm font-bold transition"
                style={view === k ? { background: "var(--accent)", color: "#fff" } : undefined}>{l}</button>
            ))}
          </div>
        )}

        {view === "raw" && !editing ? (
          <div className="grid grid-cols-2 gap-3">
            {s.raw_photo_urls.map((u, i) => (
              <button key={u} onClick={() => run(`raw${i}`, () => saveToGallery(u, `photo-${s.id}-${i + 1}.jpg`))} className="relative overflow-hidden rounded-2xl shadow-lg" aria-label={`הורדת תמונה ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="w-full" />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/50 p-2 text-white">
                  {busy === `raw${i}` ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                </span>
              </button>
            ))}
          </div>
        ) : livePreview ? (
          <CompositionCanvas config={template} photos={shots} blessing={text || " "} className="!rounded-3xl !shadow-2xl" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={current} src={current} alt="" className="animate-pop w-full rounded-3xl shadow-2xl" />
        )}

        {/* ---- blessing ---- */}
        {editing ? (
          <div className="space-y-3 rounded-3xl p-4 shadow-lg" style={{ background: "var(--banner)" }}>
            <p className="font-bold">{polaroid ? "✍️ כתבו ברכה, והיא תיכתב על הפולארויד" : "💌 כתבו ברכה, והיא תופיע לצד התמונה בספר האלבום"}</p>
            <textarea value={text} autoFocus rows={3} maxLength={polaroid ? MAX_BLESSING : 280} onChange={(e) => setText(e.target.value)}
              placeholder={polaroid ? "מזל טוב אמה! 💕" : "כתבו כאן את הברכה…"}
              className="w-full resize-none rounded-2xl border-2 bg-white p-3 text-2xl leading-snug text-slate-800 outline-none"
              style={{ borderColor: "var(--accent)", fontFamily: blessingFont }} />
            <div className="flex items-center justify-between text-xs opacity-60">
              <span>{polaroid && !shots && !err ? "טוען תצוגה מקדימה…" : ""}</span>
              <span className="tabular-nums">{text.length}/{polaroid ? MAX_BLESSING : 280}</span>
            </div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <button onClick={submit} disabled={saving || !text.trim()} className="btn btn-accent text-lg">
                {saving ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />}
                {polaroid ? "הצמידו לפולארויד" : "שמרו ברכה"}
              </button>
              <button onClick={() => setEditing(false)} className="btn btn-ghost">ביטול</button>
            </div>
          </div>
        ) : (
          <>
            {s.guest_message && !s.blessing_image_url && (
              <p className="rounded-2xl px-5 py-4 text-center text-2xl leading-snug" style={{ background: "var(--banner)", fontFamily: blessingFont }}>{s.guest_message}</p>
            )}
            {done && (
              <p className="flex items-center justify-center gap-2 font-bold"><Check className="size-5" /> {polaroid ? "הברכה הוצמדה לפולארויד 💖" : "הברכה נשמרה באלבום 💖"}</p>
            )}
            <button onClick={startEdit} className="btn btn-ghost text-lg">
              <PenLine className="size-5" />
              {s.guest_message ? "עריכת הברכה" : polaroid ? "כתבו ברכה על הפולארויד ✍️" : "הוסיפו ברכה לאלבום 💌"}
            </button>
          </>
        )}

        {!editing && view !== "raw" && (
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => run("dl", () => saveToGallery(current, `${config.event_title.slice(0, 20)}-${s.id}.${ext}`))} className="btn btn-accent text-lg">
              {busy === "dl" ? <Loader2 className="size-5 animate-spin" /> : <Download className="size-5" />} הורדה לגלריה ⬇️
            </button>
            <button onClick={() => run("share", () => shareWhatsApp({ url: pageUrl, imageUrl: current, text: config.event_title, filename: `photo-${s.id}.${ext}` }))}
              className="btn text-lg text-white" style={{ background: "#25D366" }}>
              {busy === "share" ? <Loader2 className="size-5 animate-spin" /> : <Share2 className="size-5" />} שיתוף בוואטסאפ 📲
            </button>
          </div>
        )}

        <Link href="/album" className="btn btn-ghost py-4 text-xl">
          <BookOpen className="size-6" /> לכל האלבום 📸
        </Link>
      </div>
    </main>
  );
}
