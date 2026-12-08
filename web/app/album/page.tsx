"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Download, LayoutGrid, Loader2, X } from "lucide-react";
import Book from "@/components/album/Book";
import { BackCover, FrontCover } from "@/components/album/Covers";
import { BoothConfig, displayImage, PhotoSession, SESSION_COLUMNS } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { saveToGallery } from "@/lib/download";

const tilt = (id: string) => ((id.charCodeAt(0) + id.charCodeAt(3) * 7) % 7) - 3; // -3..3 deg

/** Photo-corner mounts (four small paper triangles) that hold a print on the page. */
const CORNERS = [
  { pos: "right-0 top-0", clip: "polygon(0 0,100% 0,100% 100%)" },
  { pos: "left-0 top-0", clip: "polygon(0 0,100% 0,0 100%)" },
  { pos: "right-0 bottom-0", clip: "polygon(100% 0,100% 100%,0 100%)" },
  { pos: "left-0 bottom-0", clip: "polygon(0 0,100% 100%,0 100%)" },
];
const cornerColor = "color-mix(in srgb, var(--accent) 30%, #3a2a22)";
/** Washi tape with torn, zig-zag ends. */
const TAPE_CLIP = "polygon(0 0,100% 0,96% 25%,100% 50%,96% 75%,100% 100%,0 100%,4% 75%,0 50%,4% 25%)";
const tapeBg = "repeating-linear-gradient(-45deg, color-mix(in srgb, var(--accent) 34%, transparent) 0 6px, color-mix(in srgb, var(--accent) 20%, transparent) 6px 12px), rgb(255 255 255 / .45)";

/** One book page per photo session. */
function PhotoPage({ s, n, config, onDownload }: { s: PhotoSession; n: number; config: BoothConfig; onDownload: (s: PhotoSession) => void }) {
  const img = displayImage(s)!;
  const isPolaroid = s.layout_mode === "polaroid";
  const time = new Date(s.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  const font = `"${config.blessing_font}", cursive`;

  return (
    <div className="relative flex size-full flex-col items-center px-[7cqw] pb-[12cqw] pt-[10cqw]" dir="rtl">
      {/* running head */}
      <p className="absolute inset-x-[10cqw] top-[3.6cqw] truncate text-center text-[2.6cqw] tracking-normal text-stone-400" style={{ fontFamily: "var(--font), Heebo, sans-serif" }}>
        {config.event_title}
      </p>

      {isPolaroid ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <div className="relative" style={{ transform: `rotate(${tilt(s.id)}deg)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt="" loading="lazy" className="max-h-[96cqw] w-[76cqw] object-contain shadow-[0_1px_2px_rgba(0,0,0,.2),0_12px_24px_-8px_rgba(0,0,0,.4)]" />
            <span aria-hidden className="absolute -top-[3cqw] left-1/2 h-[7cqw] w-[28cqw] -translate-x-1/2 rotate-[-4deg] shadow-[0_1px_2px_rgba(0,0,0,.12)]"
              style={{ background: tapeBg, clipPath: TAPE_CLIP }} />
            {!s.blessing_image_url && s.guest_message && (
              <p className="mt-[3cqw] text-center text-[6cqw] leading-tight text-stone-700" style={{ fontFamily: font }}>{s.guest_message}</p>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-[1.6] items-center justify-center">
            <div className="relative max-h-full bg-white p-[1.4cqw] shadow-[0_1px_2px_rgba(0,0,0,.18),0_12px_24px_-10px_rgba(0,0,0,.4)]" style={{ transform: `rotate(${tilt(s.id) * 0.4}deg)` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt="" loading="lazy" className="block max-h-[62cqw] max-w-full object-contain" />
              {CORNERS.map((c) => (
                <span key={c.pos} aria-hidden className={`absolute size-[6cqw] ${c.pos}`}
                  style={{ background: cornerColor, clipPath: c.clip, margin: "-0.8cqw", boxShadow: "inset 0 0 0 1px rgb(255 255 255 / .15)" }} />
              ))}
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-[3cqw] text-center">
            {s.guest_message ? (
              <figure className="relative">
                <span aria-hidden className="absolute -right-[4cqw] -top-[6cqw] text-[12cqw] leading-none" style={{ color: "color-mix(in srgb, var(--accent) 70%, transparent)", fontFamily: "Georgia, serif" }}>”</span>
                <blockquote className="text-[7cqw] leading-[1.15] text-stone-700" style={{ fontFamily: font }}>{s.guest_message}</blockquote>
              </figure>
            ) : (
              <span aria-hidden className="text-[5cqw] tracking-[2cqw]" style={{ color: "color-mix(in srgb, var(--accent) 60%, #d6d3d1)" }}>✦✦✦</span>
            )}
          </div>
        </>
      )}

      {/* footer: time · page number · download */}
      <div className="absolute inset-x-[6cqw] bottom-[3.2cqw] grid grid-cols-3 items-center text-[3cqw] text-stone-400">
        <span className="text-right tabular-nums" dir="ltr">{time}</span>
        <span className="text-center font-semibold tabular-nums text-stone-500" style={{ fontFamily: "Georgia, 'Frank Ruhl Libre', serif" }}>— {n} —</span>
        <span className="flex justify-end">
          <button onClick={(e) => { e.stopPropagation(); onDownload(s); }} aria-label={`הורדת תמונה ${n}`}
            className="relative z-30 flex items-center gap-[1cqw] rounded-full border border-stone-300/70 bg-white/60 px-[2.6cqw] py-[1cqw] text-stone-500 transition hover:bg-white">
            <Download className="size-[3.4cqw]" /> הורדה
          </button>
        </span>
      </div>
    </div>
  );
}

export default function AlbumPage() {
  const { config } = useBoothConfig();
  useThemeVars(config);
  const [items, setItems] = useState<PhotoSession[] | null>(null);
  const [view, setView] = useState<"book" | "grid">("book");
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const sb = supabase();
    const load = async () => {
      const { data, error } = await sb.from("photo_sessions").select(SESSION_COLUMNS).order("created_at", { ascending: false }).limit(1000);
      if (!alive) return;
      // a failed catch-up (e.g. still offline) keeps what is already shown
      if (error) { setItems((xs) => xs ?? []); return; }
      setItems((data as PhotoSession[]) ?? []);
    };
    load();
    const ch = sb.channel("album")
      .on("postgres_changes", { event: "*", schema: "public", table: "photo_sessions" }, (p) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as { id?: string }).id;
          setItems((xs) => xs?.filter((x) => x.id !== id) ?? xs);
          return;
        }
        const row = p.new as PhotoSession;
        setItems((xs) => {
          if (!xs) return xs;
          if (!row.final_image_url) return xs.filter((x) => x.id !== row.id);
          return xs.some((x) => x.id === row.id) ? xs.map((x) => (x.id === row.id ? row : x)) : [row, ...xs];
        });
      })
      .subscribe((status) => { if (status === "SUBSCRIBED") load(); }); // catch up after (re)connect

    // iPads drop websockets when asleep — refetch when we come back.
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", load);

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", load);
      sb.removeChannel(ch);
    };
  }, []);

  const n = items?.length ?? 0;
  const go = useCallback((d: number) => setOpen((i) => (i === null || !n ? i : (i + d + n) % n)), [n]);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowLeft") go(1);
      if (e.key === "ArrowRight") go(-1);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, go]);

  const dl = useCallback(async (s: PhotoSession) => {
    setBusy(s.id);
    try { await saveToGallery(displayImage(s)!, `photo-${s.id}.jpg`); } finally { setBusy(null); }
  }, []);

  const pages = useMemo(() => {
    if (!config || !items) return [];
    const chrono = [...items].reverse(); // a book reads from the first photo of the evening
    return [
      <FrontCover key="cover" cover={config.album_cover} title={config.event_title} subtitle={config.event_subtitle} />,
      ...chrono.map((s, i) => <PhotoPage key={s.id} s={s} n={i + 1} config={config} onDownload={dl} />),
      <BackCover key="back" cover={config.album_cover} title={config.event_title} />,
    ];
  }, [config, items, dl]);

  const cur = open !== null && items ? items[open] : null;

  return (
    <main className="event-theme event-glow min-h-dvh overflow-x-hidden">
      <header className="px-4 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))] text-center">
        <h1 className="text-[clamp(1.7rem,4.2vw,2.8rem)] font-black leading-tight" style={{ color: "var(--page-text, var(--text))" }}>{config?.event_title ?? "האלבום"}</h1>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-sm">
          <span className="on-banner flex items-center gap-2 rounded-full px-3 py-1.5 font-semibold" style={{ background: "color-mix(in srgb, var(--banner) 80%, transparent)", color: "var(--ink)" }}>
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-500 opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-rose-500" />
            </span>
            {n === 0 ? "עוד אין תמונות" : n === 1 ? "רגע אחד" : `${n} רגעים`} · מתעדכן בזמן אמת
          </span>
          <div className="on-banner flex rounded-full p-1" style={{ background: "var(--banner)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            {([["book", "ספר", BookOpen], ["grid", "גלריה", LayoutGrid]] as const).map(([k, l, Icon]) => (
              <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className="flex min-h-11 items-center gap-1.5 rounded-full px-4 font-bold transition"
                style={view === k ? { background: "var(--accent)", color: "#fff" } : { color: "var(--ink)" }}>
                <Icon className="size-4" /> {l}
              </button>
            ))}
          </div>
        </div>
      </header>

      {items === null || !config ? (
        <div className="flex justify-center py-24"><Loader2 className="size-10 animate-spin" /></div>
      ) : view === "book" ? (
        <div className="pb-6"><Book pages={pages} controlsColor="var(--ink)" reserveTop={150} /></div>
      ) : !n ? (
        <p className="py-24 text-center text-xl" style={{ color: "var(--ink)", opacity: .75 }}>התמונות הראשונות בדרך… 📸</p>
      ) : (
        <div className="masonry mx-auto max-w-7xl columns-2 px-3 pb-10 sm:columns-3 lg:columns-4">
          {items.map((s, i) => (
            <figure key={s.id} className="animate-pop overflow-hidden rounded-2xl bg-white p-2 shadow-[0_10px_30px_-12px_rgb(0_0_0/.35)]">
              <button onClick={() => setOpen(i)} className="block w-full overflow-hidden rounded-xl" aria-label={`הגדלת תמונה ${n - i}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={displayImage(s)!} alt="" loading="lazy" className="w-full" />
              </button>
              <figcaption className="flex items-start gap-2 px-1.5 pb-1 pt-2.5">
                <p className="flex-1 text-lg leading-snug text-stone-700" style={{ fontFamily: `"${config.blessing_font}", cursive` }}>
                  {s.guest_message && !s.blessing_image_url ? s.guest_message : ""}
                </p>
                <button onClick={() => dl(s)} className="shrink-0 rounded-full p-3" style={{ background: "var(--accent)", color: "#fff" }} aria-label="הורדה">
                  {busy === s.id ? <Loader2 className="size-5 animate-spin" /> : <Download className="size-5" />}
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {cur && (
        <div role="dialog" aria-modal="true" aria-label="תמונה מוגדלת" className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white" onClick={() => setOpen(null)}>
          <div className="flex items-center justify-between p-3" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOpen(null)} className="rounded-full p-2.5 hover:bg-white/10" aria-label="סגירה"><X className="size-7" /></button>
            <span className="text-sm opacity-75" dir="ltr">{(open ?? 0) + 1} / {n}</span>
            <button onClick={() => dl(cur)} className="btn btn-accent min-h-11 px-4 text-sm">
              {busy === cur.id ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} הורדה
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => go(-1)} className="absolute right-2 z-10 rounded-full bg-white/10 p-3 hover:bg-white/20" aria-label="התמונה הקודמת"><ChevronRight className="size-6" /></button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={cur.id} src={displayImage(cur)!} alt="" className="animate-pop max-h-full max-w-full object-contain" />
            <button onClick={() => go(1)} className="absolute left-2 z-10 rounded-full bg-white/10 p-3 hover:bg-white/20" aria-label="התמונה הבאה"><ChevronLeft className="size-6" /></button>
          </div>
          {cur.guest_message && !cur.blessing_image_url && (
            <p className="p-4 text-center text-2xl" style={{ fontFamily: `"${config?.blessing_font}", cursive` }} onClick={(e) => e.stopPropagation()}>{cur.guest_message}</p>
          )}
        </div>
      )}
    </main>
  );
}
