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

/** One book page per photo session. */
function PhotoPage({ s, n, config, onDownload }: { s: PhotoSession; n: number; config: BoothConfig; onDownload: (s: PhotoSession) => void }) {
  const img = displayImage(s)!;
  const isPolaroid = s.layout_mode === "polaroid";
  const time = new Date(s.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  const font = `"${config.blessing_font}", cursive`;

  return (
    <div className="relative flex size-full flex-col items-center p-[7cqw] pb-[11cqw]" dir="rtl">
      {isPolaroid ? (
        <div className="flex flex-1 items-center justify-center">
          <div className="relative" style={{ transform: `rotate(${tilt(s.id)}deg)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt="" loading="lazy" className="max-h-[96cqw] w-[78cqw] object-contain shadow-[0_8px_20px_-6px_rgba(0,0,0,.35)]" />
            <span className="absolute -top-[2.5cqw] left-1/2 h-[6cqw] w-[24cqw] -translate-x-1/2 rotate-[-4deg] bg-amber-100/70 shadow-sm" />
            {!s.blessing_image_url && s.guest_message && (
              <p className="mt-[3cqw] text-center text-[6cqw] leading-tight text-slate-700" style={{ fontFamily: font }}>{s.guest_message}</p>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-[1.6] items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt="" loading="lazy" className="max-h-full max-w-full rounded-[1cqw] border-[1.6cqw] border-white object-contain shadow-[0_8px_20px_-6px_rgba(0,0,0,.35)]" style={{ transform: `rotate(${tilt(s.id) * 0.4}deg)` }} />
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-[3cqw] text-center">
            {s.guest_message ? (
              <p className="text-[7cqw] leading-[1.15] text-slate-700" style={{ fontFamily: font }}>{s.guest_message}</p>
            ) : (
              <span className="text-[6cqw] text-slate-300">✦</span>
            )}
          </div>
        </>
      )}

      <div className="absolute inset-x-[6cqw] bottom-[3.5cqw] flex items-center justify-between text-[3cqw] text-slate-400">
        <span>{n}</span>
        <button onClick={(e) => { e.stopPropagation(); onDownload(s); }} className="relative z-30 flex items-center gap-[1cqw] rounded-full px-[3cqw] py-[1cqw] hover:bg-black/5">
          <Download className="size-[3.5cqw]" /> הורדה
        </button>
        <span>{time}</span>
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
    <main className="event-theme min-h-dvh">
      <header className="px-4 pb-3 pt-6 text-center">
        <h1 className="text-[clamp(1.8rem,4.5vw,3rem)] font-black leading-tight">{config?.event_title ?? "האלבום"}</h1>
        <div className="mt-2 flex items-center justify-center gap-3 text-sm">
          <span className="opacity-60">{n} רגעים · מתעדכן בזמן אמת 🔴</span>
          <div className="flex rounded-full p-0.5" style={{ background: "var(--banner)" }}>
            {([["book", "ספר", BookOpen], ["grid", "גלריה", LayoutGrid]] as const).map(([k, l, Icon]) => (
              <button key={k} onClick={() => setView(k)} className="flex items-center gap-1 rounded-full px-3 py-1 font-bold"
                style={view === k ? { background: "var(--accent)", color: "#fff" } : undefined}>
                <Icon className="size-4" /> {l}
              </button>
            ))}
          </div>
        </div>
      </header>

      {items === null || !config ? (
        <div className="flex justify-center py-24"><Loader2 className="size-10 animate-spin" /></div>
      ) : view === "book" ? (
        <div className="pb-6"><Book pages={pages} controlsColor="var(--text)" reserveTop={130} /></div>
      ) : !n ? (
        <p className="py-24 text-center text-xl opacity-70">התמונות הראשונות בדרך… 📸</p>
      ) : (
        <div className="masonry mx-auto max-w-7xl columns-2 px-3 pb-10 sm:columns-3 lg:columns-4">
          {items.map((s, i) => (
            <figure key={s.id} className="animate-pop overflow-hidden rounded-2xl shadow-lg" style={{ background: "var(--banner)" }}>
              <button onClick={() => setOpen(i)} className="block w-full" aria-label={`הגדלת תמונה ${n - i}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={displayImage(s)!} alt="" loading="lazy" className="w-full" />
              </button>
              <figcaption className="flex items-start gap-2 p-3">
                <p className="flex-1 text-lg leading-snug" style={{ fontFamily: `"${config.blessing_font}", cursive` }}>
                  {s.guest_message && !s.blessing_image_url ? s.guest_message : ""}
                </p>
                <button onClick={() => dl(s)} className="shrink-0 rounded-full p-2" style={{ background: "var(--accent)", color: "#fff" }} aria-label="הורדה">
                  {busy === s.id ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {cur && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white" onClick={() => setOpen(null)}>
          <div className="flex items-center justify-between p-3" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOpen(null)} className="rounded-full p-2 hover:bg-white/10" aria-label="סגירה"><X className="size-7" /></button>
            <span className="text-sm opacity-60">{(open ?? 0) + 1} / {n}</span>
            <button onClick={() => dl(cur)} className="btn btn-accent px-4 py-2 text-sm">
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
