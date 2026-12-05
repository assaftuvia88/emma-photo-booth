"use client";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { AlertTriangle, ArrowLeft, Camera, Check, GalleryVertical, Hand, Image as ImageIcon, LayoutGrid, Loader2, LucideIcon, Maximize, QrCode, RefreshCw, Send, Smile, SquareUser } from "lucide-react";
import { BoothConfig, isLayout, LayoutMode, layoutLabel, newSessionId, pickTemplate, resolveLayout, shotCount, siteUrl } from "@/lib/config";
import CompositionCanvas from "@/components/CompositionCanvas";
import { MAX_BLESSING, saveBlessingText, stampPolaroidBlessing } from "@/lib/blessing";
import { canvasToBlob, ensureFonts, Img, loadImage, renderFinal } from "@/lib/compose";
import { makeGif } from "@/lib/gif";
import { beep, shutter, unlockAudio } from "@/lib/beep";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { BUCKET, supabase } from "@/lib/supabase";
import { BoothPhase, BoothStatus, EV_STATUS, EV_TRIGGER, REMOTE_CHANNEL } from "@/lib/remote";
import { finishTurn, QUEUE_COLUMNS, QueueRow, tickQueue } from "@/lib/queue";

/** Keys sent by Bluetooth presentation clickers / page-turner remotes. */
const TRIGGER_KEYS = new Set(["Enter", " ", "Spacebar", "ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "PageDown", "PageUp"]);
/** When guests choose between designs: these keys move the selection, the rest start the session. */
const SELECT_NEXT = new Set(["PageUp", "ArrowUp", "ArrowLeft"]);
const SELECT_PREV = new Set(["ArrowRight"]);

/**
 * Raw getUserMedia frames from the front camera are NOT mirrored — the mirror look comes only
 * from the CSS scaleX(-1) on the <video>. Drawing the frame as-is therefore already saves text
 * the right way round. Set to true only if a specific device/browser delivers pre-mirrored frames.
 */
const FLIP_ON_CAPTURE = false;

const RAW_MAX_EDGE = 2048;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Result {
  id: string;
  layout: LayoutMode;
  template: BoothConfig;
  shots: Img[];
  localUrl: string;          // instant display while uploading
  finalUrl: string | null;   // public URL once uploaded
  status: "uploading" | "ready" | "failed";
  error?: string;
}

interface Pending {
  id: string;
  finalBlob: Blob;
  gifBlob: Blob | null;
  rawBlobs: Blob[];
  layout: LayoutMode;
  template: Partial<BoothConfig>;
  queueEntryId: string | null; // the queue turn this session belongs to (guest pressed on their phone)
}

export default function BoothPage() {
  const { config, error } = useBoothConfig();
  useThemeVars(config);

  const [phase, setPhase] = useState<BoothPhase>("setup");
  const [camError, setCamError] = useState<string | null>(null);
  const [shotIdx, setShotIdx] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [flash, setFlash] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [choice, setChoice] = useState(0); // selected design when several are enabled
  const choiceRef = useRef(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const configRef = useRef<BoothConfig | null>(null);
  const overlayRef = useRef<{ url: string; img: Img } | null>(null);
  const busyRef = useRef(false);
  const phaseRef = useRef<BoothPhase>("setup");
  const aliveRef = useRef(true);
  const pendingRef = useRef<Pending | null>(null);
  const chanRef = useRef<RealtimeChannel | null>(null);
  const [runLayout, setRunLayout] = useState<LayoutMode | null>(null); // design of the session being shot

  // Mirror the latest committed state into refs for the async session loop and the window/Broadcast handlers.
  // Done in a layout effect (right after commit, before any later event) instead of during render.
  useLayoutEffect(() => {
    choiceRef.current = choice;
    configRef.current = config;
    phaseRef.current = phase;
  });

  // set (not just cleared) here so React Strict Mode's mount → unmount → mount in dev leaves it true
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  // ---------- preload overlay PNG + fonts whenever the design changes ----------
  useEffect(() => {
    if (!config) return;
    ensureFonts(config.font_family);
    const url = config.frame_style === "custom_png" ? config.custom_overlay_url : null;
    if (url && overlayRef.current?.url !== url) {
      loadImage(url).then((img) => { overlayRef.current = { url, img }; }).catch(() => {});
    }
  }, [config]);

  // ---------- camera ----------
  const startCamera = useCallback(async () => {
    setCamError(null);
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => aliveRef.current && startCamera());
      const v = videoRef.current;
      if (v) { v.srcObject = stream; await v.play().catch(() => {}); }
      return true;
    } catch (e) {
      const name = (e as Error).name;
      setCamError(name === "NotAllowedError"
        ? "אין הרשאה למצלמה. בהגדרות Safari ← מצלמה ← אפשרו לאתר הזה, ואז רעננו."
        : name === "NotFoundError" ? "לא נמצאה מצלמה במכשיר." : `שגיאת מצלמה: ${(e as Error).message}`);
      return false;
    }
  }, []);

  // revive the camera after the iPad sleeps / the tab is backgrounded
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible" || phaseRef.current === "setup") return;
      const live = streamRef.current?.getVideoTracks().some((t) => t.readyState === "live");
      if (!live) startCamera();
      else videoRef.current?.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [startCamera]);

  // keep the screen awake
  const awake = phase !== "setup";
  useEffect(() => {
    if (!awake) return;
    type WL = { release: () => Promise<void> };
    let lock: WL | null = null;
    const req = async () => {
      try { lock = await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WL> } }).wakeLock?.request("screen") ?? null; } catch { /* unsupported */ }
    };
    req();
    const onVis = () => document.visibilityState === "visible" && req();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); lock?.release().catch(() => {}); };
  }, [awake]);

  const activate = async () => {
    unlockAudio();
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try { if (el.requestFullscreen) await el.requestFullscreen(); else el.webkitRequestFullscreen?.(); } catch { /* optional */ }
    if (await startCamera()) setPhase("ready");
  };

  // ---------- capture one frame (un-mirrored) ----------
  const capture = (): Img | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const w = v.videoWidth, h = v.videoHeight;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    if (FLIP_ON_CAPTURE) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0, w, h);
    return { el: c, w, h };
  };

  // ---------- upload (idempotent: safe to retry) ----------
  const upload = useCallback(async () => {
    const p = pendingRef.current;
    if (!p) return;
    const sb = supabase();
    const store = sb.storage.from(BUCKET);
    const put = async (path: string, blob: Blob) => {
      const { error } = await store.upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
      const status = (error as { statusCode?: string } | null)?.statusCode;
      if (error && status !== "409" && !/exist/i.test(error.message)) throw error;
      return store.getPublicUrl(path).data.publicUrl;
    };

    setResult((r) => (r ? { ...r, status: "uploading", error: undefined } : r));
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const dir = `sessions/${p.id}`;
        const [finalUrl, gifUrl, ...rawUrls] = await Promise.all([
          put(`${dir}/final.jpg`, p.finalBlob),
          p.gifBlob ? put(`${dir}/anim.gif`, p.gifBlob) : Promise.resolve(null),
          ...p.rawBlobs.map((b, i) => put(`${dir}/raw_${i + 1}.jpg`, b)),
        ]);
        const { error } = await sb.from("photo_sessions").insert({
          id: p.id, final_image_url: finalUrl, gif_url: gifUrl, raw_photo_urls: rawUrls,
          layout_mode: p.layout, template: p.template,
        });
        if (error && error.code !== "23505") throw error;
        pendingRef.current = null;
        // tell the queue this turn is done → the guest's phone opens the photo
        if (p.queueEntryId) finishTurn(p.queueEntryId, p.id).catch(() => {});
        if (aliveRef.current) setResult((r) => (r && r.id === p.id ? { ...r, finalUrl, status: "ready" } : r));
        return;
      } catch (e) {
        console.warn("upload attempt", attempt, e);
        if (attempt < 5) await sleep(1500 * attempt);
        else if (aliveRef.current)
          setResult((r) => (r && r.id === p.id ? { ...r, status: "failed", error: (e as Error).message } : r));
      }
    }
  }, []);

  // ---------- the full automated session ----------
  /** Starts a full session; resolves false when the booth could not start one right now. */
  const runSession = useCallback(async (requested?: LayoutMode, queueEntryId: string | null = null): Promise<boolean> => {
    const live = configRef.current;
    if (busyRef.current || !live) return false;
    const layouts = live.enabled_layouts;
    const layout = requested && layouts.includes(requested) ? requested : layouts[Math.min(choiceRef.current, layouts.length - 1)];
    const cfg = resolveLayout(live, layout);
    if (phaseRef.current !== "ready" && phaseRef.current !== "done") return false;
    if (phaseRef.current === "done" && pendingRef.current) return false; // never drop an un-uploaded session
    busyRef.current = true;
    unlockAudio();

    try {
      const n = shotCount(cfg.layout_mode);
      const caps: Img[] = [];
      setResult((r) => { if (r) URL.revokeObjectURL(r.localUrl); return null; });
      setThumbs([]);
      setRunLayout(layout);
      setPhase("shooting");

      for (let i = 0; i < n; i++) {
        if (!aliveRef.current) return true;
        setShotIdx(i);
        setCount(null);
        await sleep(i === 0 ? 1200 : 900);                 // read the prompt
        for (let s = cfg.countdown_seconds; s >= 1; s--) {
          setCount(s);
          beep(s === 1 ? 990 : 784, 160);
          await sleep(1000);
        }
        setCount(null);
        const cap = capture();
        if (!cap) throw new Error("המצלמה עוד לא מוכנה");
        shutter();
        setFlash((f) => f + 1);
        caps.push(cap);
        const thumb = document.createElement("canvas");
        const k = 360 / Math.max(cap.w, cap.h);
        thumb.width = Math.round(cap.w * k); thumb.height = Math.round(cap.h * k);
        thumb.getContext("2d")!.drawImage(cap.el, 0, 0, thumb.width, thumb.height);
        setThumbs((t) => [...t, thumb.toDataURL("image/jpeg", 0.7)]);
        await sleep(i < n - 1 ? 1300 : 600);
      }

      setPhase("processing");
      await sleep(30);
      let overlay: Img | null = null;
      if (cfg.frame_style === "custom_png" && cfg.custom_overlay_url) {
        overlay = overlayRef.current?.url === cfg.custom_overlay_url
          ? overlayRef.current.img
          : await loadImage(cfg.custom_overlay_url).catch(() => null);
      }
      const finalCanvas = await renderFinal(cfg, caps, overlay);
      const finalBlob = await canvasToBlob(finalCanvas, "image/jpeg", 0.92);

      const rawBlobs: Blob[] = [];
      for (const c of caps) {
        const k = Math.min(1, RAW_MAX_EDGE / Math.max(c.w, c.h));
        let src = c.el as HTMLCanvasElement;
        if (k < 1) {
          src = document.createElement("canvas");
          src.width = Math.round(c.w * k); src.height = Math.round(c.h * k);
          src.getContext("2d")!.drawImage(c.el, 0, 0, src.width, src.height);
        }
        rawBlobs.push(await canvasToBlob(src, "image/jpeg", 0.88));
      }
      const gifBlob = cfg.enable_gif && caps.length > 1 ? await makeGif(caps).catch(() => null) : null;

      const id = newSessionId();
      // snapshot of the design, so the guest page can re-render a polaroid with a blessing later
      const template = { ...pickTemplate(cfg), layout_mode: layout, event_title: cfg.event_title, event_subtitle: cfg.event_subtitle, blessing_font: cfg.blessing_font };
      pendingRef.current = { id, finalBlob, gifBlob, rawBlobs, layout, template, queueEntryId };
      setResult({ id, layout, template: cfg, shots: caps, localUrl: URL.createObjectURL(finalBlob), finalUrl: null, status: "uploading" });
      setPhase("done");
      upload();
      return true;
    } catch (e) {
      console.error(e);
      setPhase("ready");
      setCamError(`משהו השתבש בצילום: ${(e as Error).message}`);
      startCamera();
      return true;
    } finally {
      busyRef.current = false;
      setCount(null);
    }
  }, [upload, startCamera]);

  const backToReady = useCallback(() => {
    if (pendingRef.current) return;
    setResult((r) => { if (r) URL.revokeObjectURL(r.localUrl); return null; });
    setThumbs([]);
    setPhase("ready");
  }, []);

  // ---------- triggers: Bluetooth clicker / keyboard ----------
  // an effect event: registered once, but always runs with the latest `activate` / `backToReady` / `runSession`
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!TRIGGER_KEYS.has(e.key) || e.repeat) return;
    e.preventDefault();
    if (phaseRef.current === "setup") { activate(); return; }
    const count = configRef.current?.enabled_layouts.length ?? 1;
    if (count > 1) {
      // several designs: the next guest should pick first
      if (phaseRef.current === "done") { backToReady(); return; }
      if (phaseRef.current === "ready" && SELECT_NEXT.has(e.key)) { setChoice((c) => (c + 1) % count); return; }
      if (phaseRef.current === "ready" && SELECT_PREV.has(e.key)) { setChoice((c) => (c - 1 + count) % count); return; }
    }
    runSession();
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // ---------- trigger: /remote via Supabase Realtime Broadcast ----------
  const onRemoteTrigger = useEffectEvent((layout: LayoutMode | undefined) => { runSession(layout); });
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(REMOTE_CHANNEL, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_TRIGGER }, ({ payload }) => {
        const l = (payload as { layout?: string } | undefined)?.layout;
        onRemoteTrigger(isLayout(l) ? l : undefined);
      })
      .subscribe();
    chanRef.current = ch;
    return () => { chanRef.current = null; sb.removeChannel(ch); };
  }, []);

  // ---------- trigger: the camera queue (a guest pressed "shoot" on their phone) ----------
  const queueOn = !!config?.queue_enabled;
  const [queueActive, setQueueActive] = useState<QueueRow | null>(null);
  const [queueWaiting, setQueueWaiting] = useState(0);
  const [clock, setClock] = useState(0);
  const handledRef = useRef(new Set<string>());
  const onQueueShoot = useEffectEvent(async (row: QueueRow) => {
    if (handledRef.current.has(row.id)) return;
    handledRef.current.add(row.id);
    const started = await runSession(row.layout_mode ?? undefined, row.id);
    if (!started) handledRef.current.delete(row.id); // booth busy → picked up again on the next refresh
  });
  useEffect(() => {
    if (!queueOn) return;
    const sb = supabase();
    let alive = true;
    const load = async () => {
      const { data } = await sb.from("booth_queue").select(QUEUE_COLUMNS)
        .in("status", ["waiting", "active", "shooting"]).order("created_at", { ascending: true });
      if (!alive || !data) return;
      const rows = data as QueueRow[];
      const current = rows.find((r) => r.status === "active" || r.status === "shooting") ?? null;
      setQueueActive(current);
      setQueueWaiting(rows.filter((r) => r.status === "waiting").length);
      if (current?.status === "shooting") onQueueShoot(current);
    };
    const beat = () => tickQueue().catch(() => {}).then(load);
    beat();
    const t = setInterval(beat, 4000);
    const c = setInterval(() => setClock(Date.now()), 1000);
    const ch = sb.channel("booth-queue")
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_queue" }, (p) => {
        const row = p.new as QueueRow | undefined;
        if (row?.status === "shooting") onQueueShoot(row);
        load();
      })
      .subscribe((st) => st === "SUBSCRIBED" && load());
    return () => { alive = false; clearInterval(t); clearInterval(c); sb.removeChannel(ch); };
  }, [queueOn]);
  /** while someone holds (or waits for) a turn, the iPad's own start button is replaced by the queue card */
  const queueBusy = queueOn && (!!queueActive || queueWaiting > 0);
  const turnLeft = queueActive?.status === "active" && queueActive.turn_expires_at && clock
    ? Math.max(0, Math.ceil((new Date(queueActive.turn_expires_at).getTime() - clock) / 1000)) : null;

  // tell the remote what the booth is doing (on change + heartbeat for late joiners)
  const layouts = config?.enabled_layouts ?? [];
  const selected = layouts[Math.min(choice, Math.max(0, layouts.length - 1))];
  const status: BoothStatus = {
    phase, shot: shotIdx + 1, total: shotCount(result?.layout ?? selected ?? "collage_2x2"), sessionId: result?.id ?? null,
    layouts: layouts.map((l) => ({ value: l, label: layoutLabel(l) })), selected,
  };
  // the heartbeat always sends the latest status
  const currentStatus = useEffectEvent(() => status);
  useEffect(() => {
    const send = () => chanRef.current?.send({ type: "broadcast", event: EV_STATUS, payload: currentStatus() }).catch(() => {});
    send();
    const t = setInterval(send, 10_000);
    return () => clearInterval(t);
  }, [phase, shotIdx, config, result?.id, choice]);

  // ---------- render ----------
  if (error) return <div className="flex min-h-dvh items-center justify-center p-10 text-center text-rose-600">שגיאת חיבור: {error}</div>;
  if (!config) return <div className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></div>;

  const activeLayout = (phase === "shooting" || phase === "processing") && runLayout ? runLayout : selected;
  const n = shotCount(activeLayout);
  const showCamera = phase === "setup" || phase === "ready" || phase === "shooting";

  return (
    <main className="event-theme event-glow relative h-dvh select-none overflow-hidden" style={{ touchAction: "manipulation" }}>
      {/* live mirrored preview */}
      <video ref={videoRef} playsInline muted autoPlay
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${showCamera && phase !== "setup" ? "opacity-100" : "opacity-0"}`}
        style={{ transform: "scaleX(-1)" }} />

      {/* scrim over the camera: soft vignette + top/bottom fades in the event colour, so text stays legible */}
      {(phase === "ready" || phase === "shooting") && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[5]"
          style={{
            background:
              "linear-gradient(to bottom, color-mix(in srgb, var(--bg) 55%, transparent) 0%, transparent 28%, transparent 52%, color-mix(in srgb, var(--bg) 70%, transparent) 100%)," +
              "radial-gradient(130% 95% at 50% 50%, transparent 55%, rgb(0 0 0 / .28) 100%)",
          }} />
      )}

      {/* top title */}
      {phase !== "done" && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center px-6 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <div className={`animate-rise relative text-center ${phase === "setup" || phase === "processing" ? "px-6 py-3" : "glass rounded-[2rem] px-[clamp(1.5rem,4vw,3rem)] py-[clamp(.6rem,1.6vh,1.1rem)]"}`}>
            {(phase === "setup" || phase === "ready") && <Sparkles />}
            <h1 className={`font-black leading-[1.08] ${phase === "shooting" ? "text-[clamp(1.5rem,3.4vw,2.6rem)]" : "text-[clamp(2.3rem,5.8vw,4.8rem)]"}`}
              style={{ color: "var(--text)", textShadow: "0 1px 0 rgb(255 255 255 / .5)" }}>{config.event_title}</h1>
            {config.event_subtitle && phase !== "shooting" && (
              <p className="mt-1 text-[clamp(1.05rem,2.1vw,1.6rem)] font-semibold" style={{ color: "var(--ink)" }}>{config.event_subtitle}</p>
            )}
          </div>
        </header>
      )}

      {phase === "setup" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-7 p-8 pt-40 text-center">
          <div className="relative flex size-28 items-center justify-center rounded-full" style={{ background: "var(--accent-soft)" }}>
            <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 4px var(--accent)" }} />
            <Camera className="size-14" style={{ color: "var(--accent-deep)" }} />
          </div>
          <button onClick={activate} className="btn btn-accent min-h-20 rounded-full px-14 text-[clamp(1.8rem,3.4vw,2.6rem)]">הפעלת העמדה</button>
          <p className="max-w-lg text-lg leading-relaxed" style={{ color: "var(--ink)" }}>
            לחיצה אחת מאפשרת מצלמה, צלילים ומסך מלא. אחר כך אפשר לצלם במגע, בשלט Bluetooth או מהטלפון בכתובת <b dir="ltr">/remote</b>
          </p>
          {camError && <CamError msg={camError} onRetry={activate} />}
        </div>
      )}

      {phase === "ready" && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-[clamp(.75rem,2vh,1.25rem)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16">
          {camError && <CamError msg={camError} onRetry={() => { setCamError(null); startCamera(); }} />}
          {queueBusy ? (
            <QueueCard active={queueActive} waiting={queueWaiting} secondsLeft={turnLeft} />
          ) : layouts.length > 1 ? (
            <>
              <p className="glass animate-pop rounded-full px-8 py-2.5 text-[clamp(1.5rem,3.3vw,2.4rem)] font-black" style={{ color: "var(--ink)" }}>
                איך מצטלמים? בחרו עיצוב 👇
              </p>
              <div className="flex max-w-full items-end justify-center gap-[clamp(1rem,2.6vw,2.25rem)] overflow-x-auto px-8 pb-2 pt-7">
                {layouts.map((l, i) => {
                  const t = resolveLayout(config, l);
                  const sel = i === choice;
                  const Icon = LAYOUT_ICON[l];
                  return (
                    <button key={l} onClick={() => { setChoice(i); runSession(l); }} onMouseEnter={() => setChoice(i)} aria-pressed={sel}
                      className={`animate-pop relative flex shrink-0 flex-col items-center gap-3 rounded-[2rem] p-4 pb-5 transition duration-300 ease-out ${sel ? "-translate-y-2 scale-[1.04]" : "scale-[.96] opacity-90"}`}
                      style={{
                        animationDelay: `${i * 70}ms`,
                        background: "color-mix(in srgb, var(--banner) 94%, transparent)",
                        boxShadow: sel
                          ? "0 0 0 6px var(--accent), 0 0 0 14px color-mix(in srgb, var(--accent) 28%, transparent), 0 30px 60px -18px rgb(0 0 0 / .55)"
                          : "0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent), 0 14px 34px -14px rgb(0 0 0 / .45)",
                      }}>
                      {sel && (
                        <span className="btn-accent absolute -top-5 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full px-4 py-1 text-base font-black">
                          <Check className="size-4" strokeWidth={3} /> נבחר
                        </span>
                      )}
                      <div className="flex h-[clamp(8.5rem,25vh,14rem)] items-center">
                        <div className="h-full" style={{ aspectRatio: t.aspect_ratio.replace(":", "/") }}>
                          <CompositionCanvas config={t} className="!rounded-xl !shadow-md" />
                        </div>
                      </div>
                      <span className="flex items-center gap-2.5">
                        <span className="flex size-[clamp(2.4rem,4.4vw,3rem)] items-center justify-center rounded-full"
                          style={{ background: sel ? "var(--accent)" : "var(--accent-soft)", color: sel ? "#fff" : "var(--accent-deep)" }}>
                          <Icon className="size-[55%]" />
                        </span>
                        <span className="text-[clamp(1.35rem,2.6vw,2rem)] font-black leading-none" style={{ color: "var(--ink)" }}>{layoutLabel(l)}</span>
                      </span>
                      <span className="-mt-1 text-[clamp(.95rem,1.6vw,1.15rem)] font-semibold" style={{ color: "var(--ink)", opacity: .75 }}>
                        {shotCount(l) === 1 ? "צילום אחד" : `${shotCount(l)} צילומים`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="glass rounded-full px-5 py-1.5 text-[clamp(.9rem,1.5vw,1.05rem)] font-medium" style={{ color: "var(--ink)" }}>
                לחצו על עיצוב כדי להתחיל · בשלט: ⬆️ מחליף עיצוב, ⬇️ מתחיל
              </p>
            </>
          ) : (
            <>
              <div className="relative mb-2">
                <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 5px var(--accent)" }} />
                <span aria-hidden className="animate-ring absolute inset-0 rounded-full [animation-delay:1.3s]" style={{ boxShadow: "0 0 0 5px var(--accent)" }} />
                <button onClick={() => runSession()}
                  className="btn btn-accent animate-breathe relative min-h-24 gap-4 rounded-full px-[clamp(2.5rem,6vw,4.5rem)] py-6 text-[clamp(2rem,4.6vw,3.4rem)] shadow-2xl">
                  <Camera className="size-[1.05em]" strokeWidth={2.25} /> התחילו להצטלם
                </button>
              </div>
              <HowItWorks shots={n} seconds={config.countdown_seconds} />
            </>
          )}
          {queueOn && !queueBusy && <QueueJoinHint />}
        </div>
      )}

      {phase === "shooting" && (
        <>
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 p-6 pt-28 text-center">
            <div key={`p${shotIdx}`} className="glass animate-pop flex flex-col items-center gap-1 rounded-[2rem] px-[clamp(1.5rem,4vw,3rem)] py-[clamp(.75rem,2vh,1.25rem)]">
              <span className="text-[clamp(1rem,1.8vw,1.3rem)] font-bold" style={{ color: "var(--ink)" }}>צילום {shotIdx + 1} מתוך {n}</span>
              <p className="text-[clamp(2.2rem,5.6vw,4.6rem)] font-black leading-tight" style={{ color: "var(--text)" }}>
                {config.prompts[shotIdx] || "חייכו! 📸"}
              </p>
            </div>
            <div className="relative flex size-[clamp(12rem,36vh,18rem)] items-center justify-center">
              {count !== null && (
                <>
                  <svg key={`r${shotIdx}-${count}`} viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90 drop-shadow-lg">
                    <circle cx="50" cy="50" r="46" strokeWidth="5" style={{ fill: "rgb(0 0 0 / .18)", stroke: "rgb(255 255 255 / .5)" }} />
                    <circle cx="50" cy="50" r="46" fill="none" strokeWidth="5" strokeLinecap="round" style={{ stroke: "var(--accent)" }}
                      pathLength={100} strokeDasharray="100" className="animate-deplete" />
                  </svg>
                  <span key={`c${shotIdx}-${count}`} className="animate-count relative text-[clamp(8rem,27vh,13.5rem)] font-black leading-none text-white"
                    style={{ textShadow: "0 6px 40px rgba(0,0,0,.45)", WebkitTextStroke: "5px var(--accent)" }}>{count}</span>
                </>
              )}
            </div>
          </div>
          <ThumbStrip n={n} thumbs={thumbs} active={shotIdx} />
        </>
      )}

      {phase === "processing" && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-10 p-6 pt-32 text-center">
          <div className="flex items-center justify-center">
            {thumbs.map((t, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={t} alt="" className="animate-pop -mx-4 h-[clamp(6rem,17vh,9.5rem)] rounded-md border-[6px] border-white shadow-xl first:mx-0"
                style={{ transform: `rotate(${(i - (thumbs.length - 1) / 2) * 7}deg)`, animationDelay: `${i * 90}ms` }} />
            ))}
          </div>
          <div className="glass flex items-center gap-4 rounded-full px-8 py-4">
            <Loader2 className="size-10 animate-spin" style={{ color: "var(--accent)" }} />
            <p className="text-[clamp(1.6rem,3.6vw,2.8rem)] font-black" style={{ color: "var(--ink)" }}>מכינים את התמונה שלכם… ✨</p>
          </div>
        </div>
      )}

      {phase === "done" && result && (
        <DoneScreen key={result.id} config={config} result={result} onReset={backToReady} onRetryUpload={upload} />
      )}

      {/* capture flash */}
      {flash > 0 && <div key={flash} className="animate-flash pointer-events-none absolute inset-0 z-40 bg-white" />}

      {phase !== "setup" && <FullscreenButton />}
    </main>
  );
}

/** Icon per design for the picker cards. */
const LAYOUT_ICON: Record<LayoutMode, LucideIcon> = {
  single: ImageIcon,
  polaroid: SquareUser,
  strip_3: GalleryVertical,
  collage_2x2: LayoutGrid,
};

/** A few twinkling sparkles around the title (decoration only). */
function Sparkles() {
  const spots = [
    { c: "-right-6 -top-3", s: "1.6rem", d: "0s" },
    { c: "-left-7 top-1/3", s: "1.2rem", d: ".8s" },
    { c: "-right-9 bottom-0", s: "1rem", d: "1.6s" },
    { c: "-left-3 -top-4", s: ".9rem", d: "2.2s" },
  ];
  return (
    <>
      {spots.map((p, i) => (
        <span key={i} aria-hidden className={`animate-twinkle absolute ${p.c}`} style={{ color: "var(--accent)", fontSize: p.s, animationDelay: p.d }}>✦</span>
      ))}
    </>
  );
}

/** Three-step "how it works" strip; the highlighted step cycles slowly as an attract loop. */
/** Queue mode, someone holds or waits for a turn: the phone is the shutter, the iPad shows whose turn it is. */
function QueueCard({ active, waiting, secondsLeft }: { active: QueueRow | null; waiting: number; secondsLeft: number | null }) {
  const who = active?.name?.trim() || "האורח/ת הבא/ה";
  return (
    <div className="flex items-end gap-[clamp(1rem,3vw,2rem)]">
      <div className="glass animate-pop flex max-w-[min(36rem,70vw)] flex-col items-center gap-2 rounded-[2rem] px-[clamp(1.5rem,4vw,3rem)] py-[clamp(1rem,2.5vh,1.75rem)] text-center">
        {active?.status === "shooting" ? (
          <p className="text-[clamp(1.8rem,4.2vw,3rem)] font-black leading-tight" style={{ color: "var(--text)" }}>מתחילים! 📸</p>
        ) : active ? (
          <>
            <p className="text-[clamp(1.1rem,2vw,1.5rem)] font-bold" style={{ color: "var(--ink)" }}>עכשיו התור של</p>
            <p className="text-[clamp(2.2rem,5.4vw,4rem)] font-black leading-none" style={{ color: "var(--text)" }}>{who} 🎉</p>
            <p className="text-[clamp(1.1rem,2.2vw,1.6rem)] font-bold" style={{ color: "var(--ink)" }}>עמדו מול המצלמה ולחצו על הכפתור בטלפון 📲</p>
            {secondsLeft !== null && (
              <p className="mt-1 rounded-full px-4 py-1 text-base font-bold tabular-nums" style={{ background: "var(--accent-soft)", color: "var(--accent-deep)" }}>
                נשארו {secondsLeft} שניות ללחוץ
              </p>
            )}
          </>
        ) : (
          <p className="text-[clamp(1.6rem,3.6vw,2.6rem)] font-black leading-tight" style={{ color: "var(--text)" }}>עוד רגע הבא/ה בתור…</p>
        )}
        {waiting > 0 && (
          <p className="text-[clamp(.95rem,1.6vw,1.15rem)] font-semibold" style={{ color: "var(--ink)" }}>
            {waiting === 1 ? "עוד אדם אחד ממתין בתור" : `עוד ${waiting} ממתינים בתור`}
          </p>
        )}
      </div>
      <QueueJoinQr />
    </div>
  );
}

function QueueJoinQr() {
  return (
    <div className="glass flex flex-col items-center gap-1.5 rounded-[1.5rem] p-3">
      <div className="rounded-xl bg-white p-2"><QRCodeSVG value={`${siteUrl()}/queue`} size={128} level="M" marginSize={1} /></div>
      <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>סרקו לתור</span>
    </div>
  );
}

/** Queue mode with an empty line: walk-ups can still tap, and the QR invites everyone else. */
function QueueJoinHint() {
  return (
    <div className="glass flex items-center gap-3 rounded-[1.25rem] py-2 pe-5 ps-2">
      <div className="rounded-lg bg-white p-1.5"><QRCodeSVG value={`${siteUrl()}/queue`} size={72} level="M" marginSize={1} /></div>
      <span className="text-[clamp(.95rem,1.6vw,1.15rem)] font-bold" style={{ color: "var(--ink)" }}>יש תור? סרקו ונכנסים לתור מהטלפון 📲</span>
    </div>
  );
}

function HowItWorks({ shots, seconds }: { shots: number; seconds: number }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => (s + 1) % 3), 2400);
    return () => clearInterval(t);
  }, []);
  const steps = [
    { Icon: Hand, title: "לוחצים", sub: "על הכפתור או בשלט" },
    { Icon: Smile, title: "מחייכים", sub: `${shots === 1 ? "צילום אחד" : `${shots} צילומים`} · ${seconds} שניות ספירה` },
    { Icon: QrCode, title: "סורקים", sub: "ולוקחים לטלפון" },
  ];
  return (
    <ol className="glass flex items-stretch gap-1 rounded-[1.75rem] p-1.5">
      {steps.map(({ Icon, title, sub }, i) => {
        const on = i === step;
        return (
          <li key={title} className="flex items-center gap-3 rounded-[1.4rem] px-4 py-2.5 transition-colors duration-500"
            style={{ background: on ? "color-mix(in srgb, var(--accent) 22%, var(--banner))" : "transparent" }}>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-500"
              style={{ background: on ? "var(--accent)" : "var(--accent-soft)", color: on ? "#fff" : "var(--accent-deep)" }}>
              <Icon className="size-6" />
            </span>
            <span className="text-right leading-tight">
              <b className="block text-[clamp(1.1rem,2vw,1.4rem)] font-black" style={{ color: "var(--ink)" }}>{i + 1}. {title}</b>
              <span className="text-sm font-medium" style={{ color: "var(--ink)", opacity: .75 }}>{sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ThumbStrip({ n, thumbs, active }: { n: number; thumbs: string[]; active: number }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="glass flex gap-3 rounded-[1.75rem] p-2.5">
        {Array.from({ length: n }).map((_, i) => {
          const now = i === active && !thumbs[i];
          return (
            <div key={i} className={`relative aspect-[4/3] h-[clamp(4.25rem,11vh,7rem)] overflow-hidden rounded-2xl transition duration-300 ${now ? "scale-105" : ""}`}
              style={{
                background: "color-mix(in srgb, var(--banner) 60%, transparent)",
                boxShadow: now ? "0 0 0 4px var(--accent), 0 8px 20px -8px rgb(0 0 0 / .5)" : "inset 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent)",
              }}>
              {thumbs[i] ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbs[i]} alt="" className="animate-pop size-full object-cover" />
                  <span className="absolute bottom-1 left-1 flex size-6 items-center justify-center rounded-full text-white shadow" style={{ background: "var(--accent)" }}>
                    <Check className="size-4" strokeWidth={3} />
                  </span>
                </>
              ) : (
                <span className="flex size-full items-center justify-center text-3xl font-black" style={{ color: "var(--ink)", opacity: now ? .9 : .45 }}>{i + 1}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CamError({ msg, onRetry }: { msg: string; onRetry: () => void }) {
  return (
    <div className="flex max-w-md items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-right text-sm text-rose-700 shadow-lg">
      <AlertTriangle className="size-5 shrink-0" />
      <span className="flex-1">{msg}</span>
      <button onClick={onRetry} className="rounded-xl bg-rose-600 p-3 text-white" aria-label="נסו שוב" title="נסו שוב"><RefreshCw className="size-5" /></button>
    </div>
  );
}

function DoneScreen({ config, result, onReset, onRetryUpload }: {
  config: BoothConfig; result: Result; onReset: () => void; onRetryUpload: () => void;
}) {
  const seconds = config.auto_reset_seconds;
  const [left, setLeft] = useState(seconds);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = result.status === "ready";
  const polaroid = result.layout === "polaroid";
  const url = `${siteUrl()}/p/${result.id}`;

  // countdown only runs once the photo is safely uploaded
  useEffect(() => {
    if (!ready || sending) return;
    if (left <= 0) { onReset(); return; }
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left, ready, sending, onReset]);

  const bump = () => setLeft((s) => Math.max(s, 30)); // typing keeps the screen alive

  const sendBlessing = async () => {
    const text = msg.trim().slice(0, polaroid ? MAX_BLESSING : 280);
    if (!text || !ready) return;
    setSending(true); setErr(null);
    try {
      if (polaroid) await stampPolaroidBlessing({ id: result.id, template: result.template, text, shots: result.shots });
      else await saveBlessingText(result.id, text);
      setSent(true);
      setLeft((s) => Math.min(Math.max(s, 12), 15));
    } catch (e) {
      setErr((e as Error).message || "לא הצלחנו לשמור, נסו שוב");
    } finally { setSending(false); }
  };

  const showLive = polaroid && msg.trim().length > 0;

  return (
    <div className="absolute inset-0 z-10 grid grid-cols-1 items-center gap-[clamp(1.25rem,3vw,2.5rem)] overflow-y-auto p-[clamp(1rem,3vw,2.5rem)] md:grid-cols-[1.45fr_1fr]">
      <div className="relative flex min-h-0 items-center justify-center md:h-full">
        {showLive ? (
          // live preview: the blessing is written on the polaroid while typing
          <div className="max-h-[45vh] md:max-h-full" style={{ aspectRatio: result.template.aspect_ratio.replace(":", "/"), height: "min(100%, 82vh)" }}>
            <CompositionCanvas config={result.template} photos={result.shots} blessing={msg} className="!rounded-2xl !shadow-[0_30px_70px_-20px_rgb(0_0_0/.5)]" />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={result.localUrl} alt="" className="animate-reveal max-h-[45vh] max-w-full rounded-2xl object-contain shadow-[0_30px_70px_-20px_rgb(0_0_0/.5)] ring-1 ring-black/5 md:max-h-[calc(100dvh-5rem)]" />
        )}
      </div>

      <div className="flex flex-col items-center gap-4 text-center">
        <div className="animate-rise">
          <p className="text-[clamp(1rem,1.7vw,1.25rem)] font-bold" style={{ color: "var(--ink)", opacity: .8 }}>{config.event_title}</p>
          <h2 className="text-[clamp(2rem,4vw,3.1rem)] font-black leading-tight" style={{ color: "var(--text)" }}>התמונה מוכנה! 🎉</h2>
        </div>

        <div className="animate-pop relative flex size-[264px] items-center justify-center rounded-[1.75rem] bg-white p-4"
          style={{ boxShadow: "0 0 0 4px color-mix(in srgb, var(--accent) 55%, transparent), 0 24px 50px -18px rgb(0 0 0 / .45)" }}>
          {/* scanner-style corner brackets */}
          {["right-2 top-2 border-r-4 border-t-4 rounded-tr-xl", "left-2 top-2 border-l-4 border-t-4 rounded-tl-xl", "right-2 bottom-2 border-r-4 border-b-4 rounded-br-xl", "left-2 bottom-2 border-l-4 border-b-4 rounded-bl-xl"].map((c) => (
            <span key={c} aria-hidden className={`absolute size-7 ${c}`} style={{ borderColor: "var(--accent)" }} />
          ))}
          {ready ? (
            <QRCodeSVG value={url} size={216} level="M" marginSize={1} />
          ) : result.status === "failed" ? (
            <div className="flex flex-col items-center gap-3 text-sm text-rose-600">
              <AlertTriangle className="size-8" />
              <span>ההעלאה נכשלה. בדקו את ה-Wi-Fi.</span>
              <button onClick={onRetryUpload} className="btn bg-rose-600 px-4 py-2 text-white"><RefreshCw className="size-4" /> נסו שוב</button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 text-slate-500"><Loader2 className="size-10 animate-spin" />מעלה את התמונה…</div>
          )}
        </div>
        <p className="flex items-center gap-2 text-[clamp(1.4rem,2.5vw,1.9rem)] font-black" style={{ color: "var(--ink)" }}>
          {ready ? "סרקו וקחו את התמונה 📲" : "עוד שנייה…"}
        </p>

        {sent ? (
          <p className="animate-pop flex items-center gap-2 rounded-2xl px-5 py-3.5 text-lg font-bold" style={{ background: "var(--accent-soft)", color: "var(--ink)" }}>
            <Check className="size-5" /> {polaroid ? "הברכה נכתבה על הפולארויד! 💖" : "הברכה נוספה לאלבום, תודה! 💖"}
          </p>
        ) : (
          <div className="w-full max-w-md space-y-2 rounded-3xl p-3" style={{ background: "color-mix(in srgb, var(--banner) 75%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            <p className="text-right text-base font-bold" style={{ color: "var(--ink)" }}>💌 {polaroid ? "רוצים לכתוב משהו על התמונה?" : "רוצים להשאיר ברכה?"}</p>
            <div className="flex gap-2">
              <input value={msg} maxLength={polaroid ? MAX_BLESSING : 280} disabled={!ready || sending}
                placeholder={polaroid ? "כתבו ברכה על הפולארויד ✍️" : "כתבו ברכה קצרה לאמה 💌"}
                onFocus={bump} onChange={(e) => { setMsg(e.target.value); bump(); }}
                onKeyDown={(e) => e.key === "Enter" && sendBlessing()}
                className="h-16 min-w-0 flex-1 rounded-2xl border-2 bg-white px-4 text-xl text-slate-800 outline-none transition focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_30%,transparent)] disabled:opacity-50"
                style={{ borderColor: "var(--accent)", fontFamily: `"${config.blessing_font}", cursive` }} />
              <button onClick={sendBlessing} disabled={sending || !msg.trim() || !ready} className="btn btn-accent size-16 shrink-0 p-0" aria-label="שליחת הברכה">
                {sending ? <Loader2 className="size-6 animate-spin" /> : <Send className="size-6 -scale-x-100" />}
              </button>
            </div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
            {!err && <p className="text-sm" style={{ color: "var(--ink)", opacity: .7 }}>{polaroid ? "אפשר גם אחר כך מהטלפון, בסריקת הקוד" : "הברכה תופיע לצד התמונה בספר האלבום"}</p>}
          </div>
        )}

        {ready && (
          <div className="flex w-full max-w-md flex-col items-center gap-2">
            <button onClick={onReset} className="btn btn-ghost min-h-14 w-full text-lg">
              לצילום הבא <ArrowLeft className="size-5" />
            </button>
            <div className="flex w-full items-center gap-3 text-sm" style={{ color: "var(--ink)" }}>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--accent-soft)" }}>
                <span className="block h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (left / seconds) * 100))}%`, background: "var(--accent)" }} />
              </span>
              <span className="whitespace-nowrap opacity-75">חוזרים למצלמה בעוד <b className="tabular-nums">{left}</b> שניות</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FullscreenButton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(!!document.documentElement.requestFullscreen && !document.fullscreenElement);
    on();
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  if (!show) return null;
  return (
    <button onClick={() => document.documentElement.requestFullscreen().catch(() => {})}
      className="absolute left-3 top-3 z-30 rounded-full bg-black/20 p-2 text-white opacity-40 hover:opacity-90" title="מסך מלא" aria-label="מסך מלא">
      <Maximize className="size-5" />
    </button>
  );
}
