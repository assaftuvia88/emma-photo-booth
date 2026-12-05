"use client";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { AlertTriangle, Camera, Check, Loader2, Maximize, RefreshCw, Send } from "lucide-react";
import { BoothConfig, isLayout, LayoutMode, layoutLabel, newSessionId, pickTemplate, resolveLayout, shotCount, siteUrl } from "@/lib/config";
import CompositionCanvas from "@/components/CompositionCanvas";
import { MAX_BLESSING, saveBlessingText, stampPolaroidBlessing } from "@/lib/blessing";
import { canvasToBlob, ensureFonts, Img, loadImage, renderFinal } from "@/lib/compose";
import { makeGif } from "@/lib/gif";
import { beep, shutter, unlockAudio } from "@/lib/beep";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { BUCKET, supabase } from "@/lib/supabase";
import { BoothPhase, BoothStatus, EV_STATUS, EV_TRIGGER, REMOTE_CHANNEL } from "@/lib/remote";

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
  const runSession = useCallback(async (requested?: LayoutMode) => {
    const live = configRef.current;
    if (busyRef.current || !live) return;
    const layouts = live.enabled_layouts;
    const layout = requested && layouts.includes(requested) ? requested : layouts[Math.min(choiceRef.current, layouts.length - 1)];
    const cfg = resolveLayout(live, layout);
    if (phaseRef.current !== "ready" && phaseRef.current !== "done") return;
    if (phaseRef.current === "done" && pendingRef.current) return; // never drop an un-uploaded session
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
        if (!aliveRef.current) return;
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
      pendingRef.current = { id, finalBlob, gifBlob, rawBlobs, layout, template };
      setResult({ id, layout, template: cfg, shots: caps, localUrl: URL.createObjectURL(finalBlob), finalUrl: null, status: "uploading" });
      setPhase("done");
      upload();
    } catch (e) {
      console.error(e);
      setPhase("ready");
      setCamError(`משהו השתבש בצילום: ${(e as Error).message}`);
      startCamera();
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
    <main className="event-theme relative h-dvh select-none overflow-hidden" style={{ touchAction: "manipulation" }}>
      {/* live mirrored preview */}
      <video ref={videoRef} playsInline muted autoPlay
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${showCamera && phase !== "setup" ? "opacity-100" : "opacity-0"}`}
        style={{ transform: "scaleX(-1)" }} />

      {/* top title bar */}
      {phase !== "done" && (
        <header className="absolute inset-x-0 top-0 z-10 px-6 pb-10 pt-5 text-center"
          style={{ background: phase === "setup" ? undefined : "linear-gradient(to bottom, color-mix(in srgb, var(--bg) 92%, transparent), transparent)" }}>
          <h1 className="text-[clamp(1.8rem,4.5vw,3.6rem)] font-black leading-tight">{config.event_title}</h1>
          {config.event_subtitle && <p className="text-[clamp(1rem,2vw,1.5rem)] opacity-80">{config.event_subtitle}</p>}
        </header>
      )}

      {phase === "setup" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 p-8 text-center">
          <Camera className="animate-floaty size-20" style={{ color: "var(--accent)" }} />
          <button onClick={activate} className="btn btn-accent px-10 py-6 text-3xl">הפעלת העמדה</button>
          <p className="max-w-md opacity-70">לחיצה אחת מאפשרת מצלמה, צלילים ומסך מלא. אחר כך אפשר לצלם במגע, בשלט Bluetooth או מהטלפון בכתובת <b dir="ltr">/remote</b></p>
          {camError && <CamError msg={camError} onRetry={activate} />}
        </div>
      )}

      {phase === "ready" && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16"
          style={{ background: "linear-gradient(to top, color-mix(in srgb, var(--bg) 90%, transparent), transparent)" }}>
          {camError && <CamError msg={camError} onRetry={() => { setCamError(null); startCamera(); }} />}
          {layouts.length > 1 ? (
            <>
              <p className="animate-pop rounded-full px-5 py-1.5 text-[clamp(1.3rem,3vw,2rem)] font-black" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)" }}>
                איך מצטלמים? בחרו עיצוב 👇
              </p>
              <div className="flex max-w-full items-end justify-center gap-5 overflow-x-auto px-6 py-4">
                {layouts.map((l, i) => {
                  const t = resolveLayout(config, l);
                  const sel = i === choice;
                  return (
                    <button key={l} onClick={() => { setChoice(i); runSession(l); }} onMouseEnter={() => setChoice(i)}
                      className={`animate-pop flex shrink-0 flex-col items-center gap-2 rounded-3xl p-3 transition ${sel ? "scale-105" : "opacity-90"}`}
                      style={{ background: "color-mix(in srgb, var(--banner) 92%, transparent)", boxShadow: sel ? "0 0 0 5px var(--accent), 0 20px 40px -12px rgba(0,0,0,.4)" : "0 10px 30px -12px rgba(0,0,0,.35)" }}>
                      <div className="flex h-[clamp(7rem,20vh,12rem)] items-center">
                        <div className="h-full" style={{ aspectRatio: t.aspect_ratio.replace(":", "/") }}>
                          <CompositionCanvas config={t} className="!rounded-lg !shadow-md" />
                        </div>
                      </div>
                      <span className="text-[clamp(1.1rem,2.2vw,1.6rem)] font-black">{layoutLabel(l)}</span>
                      <span className="-mt-1.5 text-sm opacity-70">{shotCount(l) === 1 ? "צילום אחד" : `${shotCount(l)} צילומים`}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-sm opacity-70">לחצו על עיצוב כדי להתחיל · בשלט: ⬆️ מחליף עיצוב, ⬇️ מתחיל</p>
            </>
          ) : (
            <>
              <button onClick={() => runSession()} className="btn btn-accent animate-pop rounded-full px-12 py-7 text-[clamp(1.8rem,4vw,2.8rem)] shadow-2xl">
                התחילו להצטלם 📸
              </button>
              <p className="text-lg font-medium opacity-80">
                {n === 1 ? "צילום אחד" : `${n} צילומים ברצף`} · ספירה של {config.countdown_seconds} שניות לפני כל אחד
              </p>
            </>
          )}
        </div>
      )}

      {phase === "shooting" && (
        <>
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p key={`p${shotIdx}`} className="animate-pop rounded-3xl px-8 py-4 text-[clamp(2rem,5.5vw,4.5rem)] font-black leading-tight shadow-xl"
              style={{ background: "color-mix(in srgb, var(--banner) 88%, transparent)" }}>
              {config.prompts[shotIdx] || "חייכו! 📸"}
            </p>
            {count !== null && (
              <span key={`c${shotIdx}-${count}`} className="animate-count text-[clamp(8rem,28vw,20rem)] font-black leading-none text-white"
                style={{ textShadow: "0 6px 40px rgba(0,0,0,.45)", WebkitTextStroke: "6px var(--accent)" }}>{count}</span>
            )}
            <p className="mt-2 rounded-full bg-black/35 px-4 py-1 text-lg font-bold text-white">צילום {shotIdx + 1} מתוך {n}</p>
          </div>
          <ThumbStrip n={n} thumbs={thumbs} active={shotIdx} />
        </>
      )}

      {phase === "processing" && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-8 p-6 text-center">
          <Loader2 className="size-16 animate-spin" style={{ color: "var(--accent)" }} />
          <p className="text-[clamp(1.6rem,4vw,3rem)] font-bold">מכינים את התמונה שלכם… ✨</p>
          <div className="flex gap-3">
            {thumbs.map((t, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={t} alt="" className="animate-pop h-24 rounded-xl shadow-lg" />
            ))}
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

function ThumbStrip({ n, thumbs, active }: { n: number; thumbs: string[]; active: number }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex justify-center gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className={`relative h-[clamp(4rem,11vh,7rem)] aspect-[4/3] overflow-hidden rounded-xl border-4 shadow-lg transition ${i === active && !thumbs[i] ? "scale-110" : ""}`}
          style={{ borderColor: i === active && !thumbs[i] ? "var(--accent)" : "color-mix(in srgb, var(--banner) 80%, transparent)", background: "color-mix(in srgb, var(--banner) 55%, transparent)" }}>
          {thumbs[i] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbs[i]} alt="" className="animate-pop size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center text-2xl font-black opacity-60">{i + 1}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function CamError({ msg, onRetry }: { msg: string; onRetry: () => void }) {
  return (
    <div className="flex max-w-md items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-right text-sm text-rose-700 shadow">
      <AlertTriangle className="size-5 shrink-0" />
      <span className="flex-1">{msg}</span>
      <button onClick={onRetry} className="rounded-lg bg-rose-600 p-2 text-white" aria-label="נסו שוב" title="נסו שוב"><RefreshCw className="size-4" /></button>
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
    <div className="absolute inset-0 z-10 grid grid-cols-1 items-center gap-6 overflow-y-auto p-6 md:grid-cols-[1.5fr_1fr]">
      <div className="flex min-h-0 items-center justify-center md:h-full">
        {showLive ? (
          // live preview: the blessing is written on the polaroid while typing
          <div className="max-h-[45vh] md:max-h-full" style={{ aspectRatio: result.template.aspect_ratio.replace(":", "/"), height: "min(100%, 80vh)" }}>
            <CompositionCanvas config={result.template} photos={result.shots} blessing={msg} className="!rounded-2xl !shadow-2xl" />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={result.localUrl} alt="" className="animate-pop max-h-[45vh] max-w-full rounded-2xl object-contain shadow-2xl md:max-h-full" />
        )}
      </div>
      <div className="flex flex-col items-center gap-4 text-center">
        <h2 className="text-[clamp(1.6rem,3.5vw,2.6rem)] font-black leading-tight">{config.event_title}</h2>

        <div className="animate-pop flex size-[252px] items-center justify-center rounded-3xl bg-white p-4 shadow-xl">
          {ready ? (
            <QRCodeSVG value={url} size={220} level="M" marginSize={1} />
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
        <p className="text-2xl font-black">{ready ? "סרקו וקחו את התמונה 📲" : "עוד שנייה…"}</p>

        {sent ? (
          <p className="flex items-center gap-2 rounded-2xl px-4 py-3 font-bold" style={{ background: "var(--banner)" }}>
            <Check className="size-5" /> {polaroid ? "הברכה נכתבה על הפולארויד! 💖" : "הברכה נוספה לאלבום, תודה! 💖"}
          </p>
        ) : (
          <div className="w-full max-w-sm space-y-1.5">
            <div className="flex gap-2">
              <input value={msg} maxLength={polaroid ? MAX_BLESSING : 280} disabled={!ready || sending}
                placeholder={polaroid ? "כתבו ברכה על הפולארויד ✍️" : "כתבו ברכה קצרה לאמה 💌"}
                onFocus={bump} onChange={(e) => { setMsg(e.target.value); bump(); }}
                onKeyDown={(e) => e.key === "Enter" && sendBlessing()}
                className="min-w-0 flex-1 rounded-2xl border-2 bg-white/90 px-4 py-3 text-lg text-slate-800 outline-none disabled:opacity-50"
                style={{ borderColor: "var(--accent)", fontFamily: `"${config.blessing_font}", cursive` }} />
              <button onClick={sendBlessing} disabled={sending || !msg.trim() || !ready} className="btn btn-accent px-4" aria-label="שליחת הברכה">
                {sending ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5 -scale-x-100" />}
              </button>
            </div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
            {!err && <p className="text-xs opacity-60">{polaroid ? "אפשר גם אחר כך מהטלפון, בסריקת הקוד" : "הברכה תופיע לצד התמונה בספר האלבום"}</p>}
          </div>
        )}

        {ready && (
          <button onClick={onReset} className="mt-2 text-sm opacity-70">
            חוזרים למצלמה בעוד <b className="tabular-nums">{left}</b> שניות · לחצו לצילום הבא
          </button>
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
