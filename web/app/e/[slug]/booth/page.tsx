"use client";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { AlertTriangle, ArrowLeft, Camera, Check, GalleryVertical, Hand, Image as ImageIcon, LayoutGrid, Loader2, LucideIcon, Maximize, QrCode, RefreshCw, Send, Smile, SquareUser, Trash2, Star } from "lucide-react";
import { BoothConfig, Figure, isLayout, StarTemplate, LayoutMode, layoutLabel, newSessionId, pickPrompts, pickTemplate, resolveLayout, shotCount, siteUrl } from "@/lib/config";
import Screensaver from "@/components/circus/Screensaver";
import { makeT, T } from "@/lib/texts";
import { themeOf } from "@/lib/themes";
import { eventPath } from "@/lib/eventPaths";
import { ChromaKeyer } from "@/lib/chroma";
import { loadSegmenter, PersonMask, segmentFrame } from "@/lib/segment";
import { figureImage, figurePreviewUrl, placeFigure } from "@/lib/figures";
import { computeGeometry } from "@/lib/geometry";
import { composeStar, drawStarLive, loadStar, StarHint, StarImages } from "@/lib/star";

/** The figure for a turn: the guest's choice; not chosen = the first one; "" = none. */
function pickFigure(cfg: BoothConfig, id: string | null | undefined): Figure | null {
  if (!cfg.figures_enabled) return null;
  if (id === "") return null;
  return cfg.figures.find((f) => f.id === id) ?? cfg.figures[0] ?? null;
}

/** True when a frame came back (almost) entirely black, e.g. after the iPad dropped a GPU context mid-shot. */
function looksBlack(img: Img): boolean {
  const c = document.createElement("canvas");
  c.width = 8; c.height = 8;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img.el, 0, 0, 8, 8);
  const d = ctx.getImageData(0, 0, 8, 8).data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
  return max < 10;
}

/** Width ÷ height of a design's photo slot (the captured frame is centre-cropped to it). */
function slotAspect(cfg: BoothConfig): number {
  const s = computeGeometry(cfg).slots[0];
  return s && s.h > 0 ? s.w / s.h : 16 / 9;
}

/** The star template for a turn: the guest's choice, otherwise the first one. */
function pickStar(cfg: BoothConfig, id: string | null | undefined): StarTemplate | null {
  return cfg.star_templates.find((t) => t.id === id) ?? cfg.star_templates[0] ?? null;
}

/** "no mask yet": the whole frame counts as person, i.e. the plain camera picture */
const FULL_MASK: PersonMask = { data: new Uint8Array([255]), w: 1, h: 1 };
import { backdropImage, findBackdrop } from "@/lib/backdrops";
import CompositionCanvas from "@/components/CompositionCanvas";
import { MAX_BLESSING, saveBlessingText, stampPolaroidBlessing, deletePhoto } from "@/lib/blessing";
import { canvasToBlob, ensureFonts, Img, loadDecor, loadImage, renderFinal } from "@/lib/compose";
import { makeGif } from "@/lib/gif";
import { beep, shutter, unlockAudio } from "@/lib/beep";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { BUCKET, supabase } from "@/lib/supabase";
import { BoothPhase, BoothStatus, EV_CHECKIN, EV_QUEUE_POKE, EV_STATUS, EV_TRIGGER, remoteChannel } from "@/lib/remote";
import { checkIn, fetchCheckinOptions, fetchShootingMessage, finishTurn, lockTurn, QUEUE_COLUMNS, QueueRow, tickQueue } from "@/lib/queue";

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
  eventId: number;
  queueEntryId: string | null; // the queue turn this session belongs to (guest pressed on their phone)
  /** raws + GIF are encoded after the result is on screen; upload() waits for this before saving the row */
  encoded: Promise<void>;
  /** one upload per storage path, shared across retries and the early final.jpg upload */
  inflight: Map<string, Promise<string>>;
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
  const [prompt, setPrompt] = useState<string | null>(null);   // this shot's instruction (tablet + guest's phone)
  const [stage, setStage] = useState<"instruction" | "countdown">("instruction"); // inside a shot
  const [runBackdrop, setRunBackdrop] = useState<string | null>(null); // backdrop of the session being shot
  const [runFigure, setRunFigure] = useState<Figure | null>(null);       // cardboard figure of the session being shot
  const [runStar, setRunStar] = useState<string | null>(null);           // star template of the session being shot
  const starHintRef = useRef<StarHint | null>(null);
  const [starHint, setStarHint] = useState<StarHint | null>(null);
  const [runEntry, setRunEntry] = useState<string | null>(null); // queue turn being shot
  const boothId = useRef(Math.random().toString(36).slice(2, 12)).current;
  const previewRef = useRef<HTMLCanvasElement>(null);           // green-screen live preview
  const previewKeyer = useRef<ChromaKeyer | null>(null);
  const captureKeyer = useRef<ChromaKeyer | null>(null);
  const stageRef = useRef<"instruction" | "countdown">("instruction");
  const queueReloadRef = useRef<(() => void) | null>(null);   // re-reads the queue (used by the phone's poke)
  const queueTurnRef = useRef(false);                          // queue mode and a guest holds the turn

  // Mirror the latest committed state into refs for the async session loop and the window/Broadcast handlers.
  // Done in a layout effect (right after commit, before any later event) instead of during render.
  useLayoutEffect(() => {
    choiceRef.current = choice;
    configRef.current = config;
    phaseRef.current = phase;
    stageRef.current = stage;
  });

  // set (not just cleared) here so React Strict Mode's mount → unmount → mount in dev leaves it true
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);
  // free the off-screen full-resolution GL context when leaving the booth (iOS caps live WebGL contexts)
  useEffect(() => () => { captureKeyer.current?.dispose(); captureKeyer.current = null; }, []);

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
      // only the visible page takes the camera back: two open booth pages (Safari tab + Home Screen app, split view)
      // would otherwise steal it from each other forever; the visibilitychange handler revives it on return
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (aliveRef.current && streamRef.current === stream && document.visibilityState === "visible") startCamera();
      });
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

  // iPad Safari keeps the pre-fullscreen viewport height for CSS (dvh / inset-0), leaving a strip at
  // the bottom in fullscreen. Measure the real height on every resize / fullscreen change instead.
  const mainRef = useRef<HTMLElement>(null);
  // ?debug=1 shows the measured sizes (to tune fullscreen on a specific iPad)
  const debugRef = useRef<HTMLParagraphElement>(null);
  const [debug] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug"));
  useEffect(() => {
    // a fixed probe pinned to the top and bottom edges: in fullscreen Safari lays it out against the real
    // visible area, even while window.innerHeight / 100vh still report the old (pre-fullscreen) height
    const probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;top:0;bottom:0;left:0;width:1px;visibility:hidden;pointer-events:none;z-index:-1";
    document.body.appendChild(probe);
    const fit = () => {
      const el = mainRef.current;
      if (!el) return;
      const inner = Math.max(window.innerHeight, window.visualViewport?.height ?? 0, document.documentElement.clientHeight);
      const probeH = probe.getBoundingClientRect().height;
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
      const fs = document.fullscreenElement ?? (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      const landscape = window.innerWidth > window.innerHeight;
      const screenH = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height); // iOS reports screen.* in portrait
      let h = Math.max(inner, probeH);
      // Home Screen app (black-translucent status bar): the page runs under the status bar, so the screen is the limit
      if (standalone) h = Math.max(h, screenH);
      // fullscreen: never taller than the screen (that cut the bottom off)
      if (fs) h = Math.min(h, screenH);
      // "important": globals.css gives :fullscreen `height: 100vh !important` (in @layer base), and iPadOS keeps
      // 100vh at the pre-fullscreen height → the bottom strip. Only an inline !important beats a layered !important.
      el.style.setProperty("height", `${Math.round(h)}px`, "important");
      // if the page is still shorter than the screen, keep it flush with the bottom edge: the leftover strip
      // then sits at the top, under the clock / battery bar, instead of a gap under the content
      const gap = fs || standalone ? Math.max(0, Math.round(screenH - h)) : 0;
      el.style.setProperty("top", `${gap}px`, "important");
      if (debugRef.current) debugRef.current.textContent =
        `inner ${window.innerHeight} · vv ${Math.round(window.visualViewport?.height ?? 0)} · client ${document.documentElement.clientHeight} · probe ${Math.round(probeH)} · screen ${screenH} · fs ${fs ? 1 : 0} · app ${standalone ? 1 : 0} → ${Math.round(h)} @${gap}`;
    };
    // iPadOS reports the new size late after rotation / fullscreen / returning to the Home Screen app
    const later = () => { fit(); setTimeout(fit, 150); setTimeout(fit, 600); setTimeout(fit, 1200); };
    const onVis = () => document.visibilityState === "visible" && later();
    fit();
    window.addEventListener("resize", later);
    window.visualViewport?.addEventListener("resize", later);
    document.addEventListener("fullscreenchange", later);
    document.addEventListener("webkitfullscreenchange", later);
    window.addEventListener("orientationchange", later);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pageshow", later);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pageshow", later);
      window.removeEventListener("resize", later);
      window.visualViewport?.removeEventListener("resize", later);
      document.removeEventListener("fullscreenchange", later);
      document.removeEventListener("webkitfullscreenchange", later);
      window.removeEventListener("orientationchange", later);
      probe.remove();
    };
  }, []);
  const [activating, setActivating] = useState(false);
  // fullscreen could not start by itself (the camera prompt used up the tap): ask for one more tap
  const [fsPrompt, setFsPrompt] = useState(false);
  const isFullscreen = () => {
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    return !!(d.fullscreenElement ?? d.webkitFullscreenElement);
  };
  /** Fullscreen on the booth element itself (not <html>): the browser then sizes it to the whole screen,
   *  which avoids iPad Safari's stale-viewport strip at the bottom. Resolves true when it is on. */
  const goFullscreen = async (): Promise<boolean> => {
    if (isFullscreen()) return true;
    const el = (mainRef.current ?? document.documentElement) as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else return false;
    } catch { return false; }
    await sleep(250);
    return isFullscreen();
  };
  const canFullscreen = () => {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    return !!(el.requestFullscreen || el.webkitRequestFullscreen);
  };
  const activate = async () => {
    if (activating) return;
    setActivating(true);
    try { unlockAudio(); } catch { /* sound is optional */ }
    // camera already allowed (no prompt will show): go fullscreen right away, while the tap still counts
    let fsStarted: Promise<boolean> | null = null;
    try {
      const st = await navigator.permissions?.query({ name: "camera" as PermissionName });
      if (st?.state === "granted") fsStarted = goFullscreen();
    } catch { /* Permissions API without "camera" (older Safari): decide after the camera starts */ }
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError(window.isSecureContext
          ? "הדפדפן הזה לא מאפשר מצלמה. פתחו את הקישור ישירות ב-Safari (באייפד) או ב-Chrome, ולא מתוך וואטסאפ או אפליקציה אחרת."
          : "המצלמה עובדת רק בכתובת מאובטחת (https).");
        return;
      }
      // if the permission prompt never answers, tell the user instead of looking frozen
      const slow = setTimeout(() => setCamError("מחכים לאישור המצלמה… אם לא הופיעה שאלה, בדקו בהגדרות הדפדפן שהמצלמה מותרת לאתר הזה ונסו שוב."), 8000);
      const ok = await startCamera();
      clearTimeout(slow);
      if (ok) {
        setCamError(null); setPhase("ready");
        // camera permission first, then fullscreen. If the permission prompt used up the tap, Safari refuses
        // fullscreen here; then a big "מסך מלא" button asks for one more tap.
        const on = (await fsStarted) || (await goFullscreen());
        if (!on && canFullscreen()) setFsPrompt(true);
      }
    } catch (e) {
      setCamError(`לא הצלחנו להפעיל: ${(e as Error).message}`);
    } finally {
      setActivating(false);
    }
  };

  // ---------- capture one frame (un-mirrored); with the green screen it is composited at full resolution ----------
  const capture = (keyed: { keyer: ChromaKeyer; seg?: Awaited<ReturnType<typeof loadSegmenter>> | null; ai?: boolean } | null): Img | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const w = v.videoWidth, h = v.videoHeight;
    if (keyed) {
      // AI mode: find the people in exactly this frame (no green screen)
      if (keyed.ai) {
        let mask: PersonMask | null = null;
        try { mask = keyed.seg ? segmentFrame(keyed.seg, v, null) : null; } catch (e) { console.warn("segment failed", e); }
        keyed.keyer.setMask(mask ?? FULL_MASK);
      } else keyed.keyer.setMask(null);
      if (keyed.keyer.render(v, w, h)) {
        const shot = keyed.keyer.snapshot();
        if (!looksBlack(shot)) return shot;
        console.warn("chroma: compositor returned a black frame, capturing the raw frame"); // never a black photo
      }
      console.warn("chroma: GPU context lost, capturing the raw frame"); // never lose the shot
    }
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
    const putOnce = async (path: string, blob: Blob) => {
      const { error } = await store.upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
      const status = (error as { statusCode?: string } | null)?.statusCode;
      if (error && status !== "409" && !/exist/i.test(error.message)) throw error;
      return store.getPublicUrl(path).data.publicUrl;
    };
    // an upload that already succeeded (or is still running) is never sent twice; a failed one is retried
    const put = (path: string, blob: Blob) => {
      const hit = p.inflight.get(path);
      if (hit) return hit;
      const pr = putOnce(path, blob);
      p.inflight.set(path, pr);
      pr.catch(() => { if (p.inflight.get(path) === pr) p.inflight.delete(path); });
      return pr;
    };

    setResult((r) => (r ? { ...r, status: "uploading", error: undefined } : r));
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const dir = `sessions/${p.id}`;
        // the final photo goes up while the raws/GIF are still being encoded
        const finalUp = put(`${dir}/final.jpg`, p.finalBlob);
        finalUp.catch(() => {}); // awaited below; avoid an "unhandled rejection" while we wait for encoding
        await p.encoded;
        const [finalUrl, gifUrl, ...rawUrls] = await Promise.all([
          finalUp,
          p.gifBlob ? put(`${dir}/anim.gif`, p.gifBlob) : Promise.resolve(null),
          ...p.rawBlobs.map((b, i) => put(`${dir}/raw_${i + 1}.jpg`, b)),
        ]);
        const { error } = await sb.from("photo_sessions").insert({
          id: p.id, event_id: p.eventId, final_image_url: finalUrl, gif_url: gifUrl, raw_photo_urls: rawUrls,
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
  const runSession = useCallback(async (
    requested?: LayoutMode, queueEntryId: string | null = null,
    opts: { backdropId?: string | null; message?: string | null; figureId?: string | null; starId?: string | null } = {},
  ): Promise<boolean> => {
    const live = configRef.current;
    if (busyRef.current || !live) return false;
    const layouts = live.enabled_layouts;
    const layout = requested && layouts.includes(requested) ? requested : layouts[Math.min(choiceRef.current, layouts.length - 1)];
    const cfg = resolveLayout(live, layout);
    if (phaseRef.current !== "ready" && phaseRef.current !== "done") return false;
    if (phaseRef.current === "done" && pendingRef.current) return false; // never drop an un-uploaded session
    // a queue turn never cuts the previous guest's result/QR short: retried once the done screen ends
    if (queueEntryId && phaseRef.current === "done") return false;
    busyRef.current = true;
    unlockAudio();

    try {
      const n = shotCount(cfg.layout_mode);
      const prompts = pickPrompts(live.prompts, n); // different instruction for every shot, no repeats
      const caps: Img[] = [];
      // green screen: prepare the full-resolution compositor with the guest's backdrop
      let keyed: { keyer: ChromaKeyer; seg?: Awaited<ReturnType<typeof loadSegmenter>> | null; ai?: boolean } | null = null;
      // "star" photo: its own scene (template) instead of a backdrop / figure
      const tmpl = layout === "star" ? pickStar(live, opts.starId) : null;
      let star: { t: StarTemplate; imgs: StarImages; seg: Awaited<ReturnType<typeof loadSegmenter>> | null } | null = null;
      if (tmpl) {
        const [imgs, seg] = await Promise.all([
          loadStar(tmpl),
          Promise.race([loadSegmenter(), sleep(4000).then(() => null)]).catch(() => null),
        ]);
        star = { t: tmpl, imgs, seg };
        setRunStar(tmpl.id);
      } else setRunStar(null);
      if (live.chroma_enabled && !tmpl) {
        const bd = findBackdrop(live.backdrops, opts.backdropId);
        if (bd) {
          try {
            captureKeyer.current ??= new ChromaKeyer();
            const k = captureKeyer.current;
            k.setBackdrop(await backdropImage(bd, live.logo_text));
            k.setParams({ keyColor: live.chroma_key_color, similarity: live.chroma_similarity, smoothness: live.chroma_smoothness, spill: live.chroma_spill, realism: live.realism });
            const ai = live.chroma_mode === "ai";
            // the AI model is normally warm already (the live preview loaded it); never wait more than a few seconds
            const seg = ai ? await Promise.race([loadSegmenter(), sleep(2500).then(() => null)]).catch(() => null) : null;
            keyed = { keyer: k, seg, ai };
            setRunBackdrop(bd.id);
          } catch (e) { console.warn("chroma unavailable", e); }
        }
      }
      // the cardboard figure the guests pose with (stands in every shot)
      const fig = tmpl ? null : pickFigure(live, opts.figureId);
      const figImg = fig ? await figureImage(fig, live).catch(() => null) : null;
      setRunFigure(fig && figImg ? fig : null);
      setResult((r) => { if (r) URL.revokeObjectURL(r.localUrl); return null; });
      setThumbs([]);
      setRunLayout(layout);
      setRunEntry(queueEntryId);
      setPhase("shooting");

      for (let i = 0; i < n; i++) {
        if (!aliveRef.current) return true;
        setShotIdx(i);
        setCount(null);
        setPrompt(prompts[i]);
        setStage("instruction");                           // big instruction first…
        await sleep(i === 0 ? 2400 : 2000);
        setStage("countdown");                             // …then the camera and 3-2-1
        // star photo: first guide the guest into the outline (up to 10 s), then count down
        if (star) {
          const until = Date.now() + 10_000;
          let okSince = 0;
          while (aliveRef.current && Date.now() < until) {
            if (starHintRef.current?.ok) { okSince ||= Date.now(); if (Date.now() - okSince > 700) break; } else okSince = 0;
            await sleep(150);
          }
        }
        for (let s = cfg.countdown_seconds; s >= 1; s--) {
          setCount(s);
          beep(s === 1 ? 990 : 784, 160);
          await sleep(1000);
        }
        setCount(null);
        const raw = capture(keyed);
        if (!raw) throw new Error("המצלמה עוד לא מוכנה");
        let cap = fig && figImg ? placeFigure(raw, figImg, fig.side, fig.scale, slotAspect(cfg)) : raw;
        if (star) {
          let mask: PersonMask | null = null;
          try { mask = star.seg && videoRef.current ? segmentFrame(star.seg, videoRef.current, null) : null; } catch (e) { console.warn("segment failed", e); }
          cap = composeStar(raw, mask, star.imgs, star.t);
        }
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
      // a blessing written in the queue is written straight onto a polaroid
      const blessing = cfg.layout_mode === "polaroid" ? opts.message ?? null : null;
      const decor = await loadDecor(cfg);
      const finalCanvas = await renderFinal(cfg, caps, overlay, { blessing, ...decor });
      const finalBlob = await canvasToBlob(finalCanvas, "image/jpeg", 0.9);
      finalCanvas.width = finalCanvas.height = 0; // release the big canvas now (iOS canvas memory budget)

      const id = newSessionId();
      // snapshot of the design, so the guest page can re-render a polaroid with a blessing later
      const template = { ...pickTemplate(cfg), layout_mode: layout, event_title: cfg.event_title, event_subtitle: cfg.event_subtitle, photo_title: cfg.photo_title, photo_subtitle: cfg.photo_subtitle, blessing_font: cfg.blessing_font };
      const pending: Pending = { id, eventId: cfg.id, finalBlob, gifBlob: null, rawBlobs: [], layout, template, queueEntryId, encoded: Promise.resolve(), inflight: new Map() };
      // the photo is on screen (and final.jpg uploading) right away; raws + GIF are encoded meanwhile
      pending.encoded = (async () => {
        await sleep(0);
        for (const c of caps) {
          const k = Math.min(1, RAW_MAX_EDGE / Math.max(c.w, c.h));
          let src = c.el as HTMLCanvasElement;
          if (k < 1) {
            src = document.createElement("canvas");
            src.width = Math.round(c.w * k); src.height = Math.round(c.h * k);
            src.getContext("2d")!.drawImage(c.el, 0, 0, src.width, src.height);
          }
          pending.rawBlobs.push(await canvasToBlob(src, "image/jpeg", 0.85));
          await sleep(0); // let the done screen animate between encodes
        }
        pending.gifBlob = cfg.enable_gif && caps.length > 1 ? await makeGif(caps).catch(() => null) : null;
      })().catch((e) => console.warn("encoding raws/GIF failed; saving the final photo only", e));
      pendingRef.current = pending;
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
      setPrompt(null);
      setStage("instruction");
    }
  }, [upload, startCamera]);

  const backToReady = useCallback(() => {
    if (pendingRef.current) return;
    setResult((r) => { if (r) URL.revokeObjectURL(r.localUrl); return null; });
    setThumbs([]);
    setRunEntry(null); // stop announcing the finished turn in the status heartbeat
    setPhase("ready");
    setTimeout(() => queueReloadRef.current?.(), 300); // a guest waiting to start goes right away
  }, []);

  // ---------- triggers: Bluetooth clicker / keyboard ----------
  // an effect event: registered once, but always runs with the latest `activate` / `backToReady` / `runSession`
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!TRIGGER_KEYS.has(e.key) || e.repeat) return;
    e.preventDefault();
    if (phaseRef.current === "setup") { activate(); return; }
    // queue mode: shoots start only from a guest's phone (a Bluetooth remote / keyboard must not start
    // an extra session — it cut the result screen short and replayed the countdown sound)
    if (configRef.current?.queue_enabled || queueTurnRef.current) return;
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
  const onRemoteTrigger = useEffectEvent((layout: LayoutMode | undefined) => {
    if (configRef.current?.queue_enabled || queueTurnRef.current) return; // queue mode: only the guest's phone starts a shoot
    runSession(layout);
  });
  const eventId = config?.id ?? null;
  useEffect(() => {
    if (!eventId) return;
    const sb = supabase();
    const ch = sb.channel(remoteChannel(eventId), { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_TRIGGER }, ({ payload }) => {
        const l = (payload as { layout?: string } | undefined)?.layout;
        onRemoteTrigger(isLayout(l) ? l : undefined);
      })
      // a guest just pressed the shutter on their phone: re-read the queue now (the DB row is the authority)
      .on("broadcast", { event: EV_QUEUE_POKE }, () => queueReloadRef.current?.())
      .subscribe();
    chanRef.current = ch;
    return () => { chanRef.current = null; sb.removeChannel(ch); };
  }, [eventId]);

  // ---------- trigger: the camera queue (a guest pressed "shoot" on their phone) ----------
  const queueOn = !!config?.queue_enabled;
  const t = makeT(config);
  const [queueActive, setQueueActive] = useState<QueueRow | null>(null);
  const [queueWaiting, setQueueWaiting] = useState(0);
  // check-in at the tablet: 2 pictures for the active guest (null = no check)
  const [checkin, setCheckin] = useState<{ entry: string; options: number[]; checked_in: boolean } | null>(null);
  const [checkinMsg, setCheckinMsg] = useState<string | null>(null);
  const [clock, setClock] = useState(0);
  useLayoutEffect(() => { queueTurnRef.current = queueOn && !!queueActive; });
  const handledRef = useRef(new Set<string>());
  const onQueueShoot = useEffectEvent(async (row: QueueRow) => {
    if (handledRef.current.has(row.id)) return;
    handledRef.current.add(row.id);
    if (busyRef.current) { handledRef.current.delete(row.id); return; } // finish the current guest first
    // only one open booth may shoot a turn (e.g. a Safari tab + the Home Screen app both open)
    let mine: boolean;
    try { mine = await lockTurn(row.id, boothId); } catch { handledRef.current.delete(row.id); return; } // retry next refresh
    if (!mine) return;
    // the guest's blessing draft is private: readable only while their own turn is shooting
    const message = row.pending_message ?? await fetchShootingMessage(row.id);
    const started = await runSession(row.layout_mode ?? undefined, row.id, { backdropId: row.backdrop_id, message, figureId: row.figure_id ?? null, starId: row.star_id ?? null });
    if (!started) handledRef.current.delete(row.id); // booth busy → picked up again on the next refresh
  });
  useEffect(() => {
    if (!queueOn || !eventId) return;
    const sb = supabase();
    let alive = true;
    // bursts of Realtime events / pokes collapse into one in-flight read plus at most one follow-up
    let loading = false, again = false;
    const load = async () => {
      if (loading) { again = true; return; }
      loading = true;
      try {
        do {
          again = false;
          const { data } = await sb.from("booth_queue").select(QUEUE_COLUMNS).eq("event_id", eventId)
            .in("status", ["waiting", "active", "shooting"]).order("created_at", { ascending: true });
          if (!alive || !data) return;
          const rows = data as QueueRow[];
          const current = rows.find((r) => r.status === "active" || r.status === "shooting") ?? null;
          setQueueActive((prev) => (prev && current && JSON.stringify(prev) === JSON.stringify(current) ? prev : current));
          setQueueWaiting(rows.filter((r) => r.status === "waiting").length);
          if (current?.status === "shooting") onQueueShoot(current);
          // "be at the booth" check: show the picture of the active turn (it can change after 3 misses)
          if (current?.status === "active" && configRef.current?.proximity_check) {
            const o = await fetchCheckinOptions(current.id);
            if (alive) setCheckin(o ? { entry: current.id, ...o } : null);
          } else setCheckin(null);
        } while (again && alive);
      } finally { loading = false; }
    };
    queueReloadRef.current = () => { load(); };
    const beat = () => tickQueue(eventId).catch(() => {}).then(load);
    beat();
    const t = setInterval(beat, 4000);
    // back from sleep / background: catch up immediately instead of waiting for the next beat
    const onVis = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", onVis);
    const ch = sb.channel(`booth-queue-${eventId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_queue", filter: `event_id=eq.${eventId}` }, (p) => {
        const row = p.new as QueueRow | undefined;
        if (row?.status === "shooting") onQueueShoot(row);
        load();
      })
      .subscribe((st) => st === "SUBSCRIBED" && load());
    return () => {
      alive = false; clearInterval(t); queueReloadRef.current = null;
      document.removeEventListener("visibilitychange", onVis); sb.removeChannel(ch);
    };
  }, [queueOn, eventId]);
  // the 1 s clock re-renders the whole page: run it only while a turn timer is on screen
  const turnTicking = queueActive?.status === "active" && !!queueActive.turn_expires_at;
  useEffect(() => {
    if (!turnTicking) return;
    const tick = () => setClock(Date.now());
    tick();
    const c = setInterval(tick, 1000);
    return () => clearInterval(c);
  }, [turnTicking]);
  const turnLeft = queueActive?.status === "active" && queueActive.turn_expires_at && clock
    ? Math.max(0, Math.ceil((new Date(queueActive.turn_expires_at).getTime() - clock) / 1000)) : null;

  // ---------- green screen live preview: guests see themselves in the circus before and during the shoot ----------
  const chromaOn = !!config?.chroma_enabled;
  const previewBackdropId = phase === "shooting" ? runBackdrop : queueActive?.backdrop_id ?? null;
  const previewOn = chromaOn && ((phase === "ready" && !!queueActive) || phase === "shooting" || (phase === "ready" && !queueOn));
  useEffect(() => {
    const cfg = configRef.current;
    const canvas = previewRef.current;
    if (!previewOn || !cfg || !canvas) return;
    let alive = true, raf = 0;
    try { previewKeyer.current ??= new ChromaKeyer(canvas); } catch { return; }
    const k = previewKeyer.current;
    k.mirrorVideo = true; // guests see themselves like a mirror; the circus sign stays readable
    // AI mode (no green screen): load the person detector; until it is ready the plain camera shows
    const ai = cfg.chroma_mode === "ai";
    let seg: Awaited<ReturnType<typeof loadSegmenter>> | null = null;
    let prevMask: PersonMask | null = null;
    k.setMask(ai ? FULL_MASK : null);
    if (ai) loadSegmenter().then((s) => { if (alive) seg = s; }).catch((e) => console.warn("AI background unavailable", e));
    k.setParams({ keyColor: cfg.chroma_key_color, similarity: cfg.chroma_similarity, smoothness: cfg.chroma_smoothness, spill: cfg.chroma_spill, realism: cfg.realism });
    const bd = findBackdrop(cfg.backdrops, previewBackdropId);
    if (bd) backdropImage(bd, cfg.logo_text).then((img) => {
      if (!alive) return;
      k.setBackdrop(img);
      // warm the full-resolution capture keyer now (GL context, shader compile, backdrop upload),
      // so pressing the shutter on the phone starts the session without a stall
      try {
        captureKeyer.current ??= new ChromaKeyer();
        captureKeyer.current.setBackdrop(img);
      } catch { /* runSession retries and falls back */ }
    }).catch(() => {});

    // Render only when the camera delivered a new frame (≈30 fps), not on every 60/120 Hz display refresh:
    // halves the texture uploads + shader work. requestVideoFrameCallback (Safari 15.4+) flags fresh frames;
    // a 120 ms watchdog keeps rendering if it never fires (older iOS, or a video WebKit considers hidden).
    type RVFC = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (h: number) => void };
    const video = videoRef.current as RVFC | null;
    const hasRvfc = typeof video?.requestVideoFrameCallback === "function";
    let fresh = true, vfc = 0, last = 0, lastSeg = 0, segEvery = 120;
    const onFrame = () => { fresh = true; if (alive && video) vfc = video.requestVideoFrameCallback!(onFrame); };
    if (hasRvfc && video) vfc = video.requestVideoFrameCallback!(onFrame);

    const loop = (now: number) => {
      if (alive) raf = requestAnimationFrame(loop);
      const v = videoRef.current;
      // behind the opaque instruction curtain nobody sees the preview: skip the GPU work
      if (phaseRef.current === "shooting" && stageRef.current === "instruction") return;
      if (!v || !v.videoWidth || v.readyState < 2) return;
      if (hasRvfc && !fresh && now - last < 120) return;
      fresh = false; last = now;
      const scale = Math.min(1, 1280 / v.videoWidth); // preview at ≤1280px wide keeps the iPad cool
      // person detection ~8–10×/s (adaptive to how long it takes on this iPad); frames in between reuse the mask
      if (ai && seg && now - lastSeg >= segEvery) {
        const t0 = performance.now();
        try { prevMask = segmentFrame(seg, v, prevMask) ?? prevMask; } catch { /* keep the last mask */ }
        const took = performance.now() - t0;
        segEvery = Math.min(400, Math.max(100, took * 4));
        lastSeg = now;
        k.setMask(prevMask ?? FULL_MASK);
      }
      k.render(v, v.videoWidth, v.videoHeight, Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale));
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); if (vfc) video?.cancelVideoFrameCallback?.(vfc); };
  }, [previewOn, previewBackdropId, config?.chroma_mode, config?.chroma_key_color, config?.chroma_similarity, config?.chroma_smoothness, config?.chroma_spill, config?.realism, config?.logo_text, config?.backdrops]);

  // ---------- "star" photo live view: the scene, the guest in it, the outline to step into, and directions ----------
  const starRef = useRef<HTMLCanvasElement>(null);
  const starLiveId = !config ? null
    : phase === "shooting" ? runStar
    : phase === "ready" && queueOn && queueActive?.layout_mode === "star" ? (pickStar(config, queueActive.star_id)?.id ?? null)
    : phase === "ready" && !queueOn && config.enabled_layouts[Math.min(choice, config.enabled_layouts.length - 1)] === "star" ? (pickStar(config, null)?.id ?? null)
    : null;
  useEffect(() => {
    const cfg = configRef.current;
    const t = starLiveId && cfg ? cfg.star_templates.find((x) => x.id === starLiveId) : null;
    const canvas = starRef.current;
    if (!t || !canvas) { starHintRef.current = null; setStarHint(null); return; }
    let alive = true, raf = 0, lastSeg = 0, segEvery = 120, lastText = "";
    let seg: Awaited<ReturnType<typeof loadSegmenter>> | null = null;
    let mask: PersonMask | null = null;
    let imgs: StarImages | null = null;
    loadSegmenter().then((s) => { if (alive) seg = s; }).catch(() => {});
    loadStar(t).then((s) => {
      if (!alive) return;
      imgs = s;
      const k = Math.min(1, 1280 / s.w);
      canvas.width = Math.round(s.w * k); canvas.height = Math.round(s.h * k);
    });
    const loop = (now: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      const v = videoRef.current;
      if (!imgs || !v || !v.videoWidth || v.readyState < 2) return;
      if (phaseRef.current === "shooting" && stageRef.current === "instruction") return;
      if (seg && now - lastSeg >= segEvery) {
        const t0 = performance.now();
        try { mask = segmentFrame(seg, v, mask) ?? mask; } catch { /* keep the last mask */ }
        segEvery = Math.min(400, Math.max(100, (performance.now() - t0) * 4));
        lastSeg = now;
      }
      const hint = drawStarLive(canvas, imgs, t, v, mask);
      starHintRef.current = hint;
      if (hint.text + hint.arrow !== lastText) { lastText = hint.text + hint.arrow; setStarHint(hint); }
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [starLiveId]);

  // AI background: start loading the person detector as soon as the booth runs, so the first shot never waits
  const aiBg = !!config?.chroma_enabled && config?.chroma_mode === "ai";
  useEffect(() => {
    if (!aiBg || phase === "setup") return;
    loadSegmenter().catch((e) => console.warn("AI background unavailable", e));
  }, [aiBg, phase]);

  // ---------- the figure shown next to the guests in the live view ----------
  const shownFigure = !config || starLiveId ? null
    : phase === "shooting" ? runFigure
    : phase === "ready" ? (queueOn ? (queueActive ? pickFigure(config, queueActive.figure_id) : null) : pickFigure(config, null))
    : null;
  const [figureUrl, setFigureUrl] = useState<{ id: string; url: string } | null>(null);
  const figKey = shownFigure ? `${shownFigure.id}|${shownFigure.src}` : null;
  useEffect(() => {
    const cfg = configRef.current;
    if (!shownFigure || !figKey || !cfg) return;
    let alive = true;
    figurePreviewUrl(shownFigure, cfg).then((url) => { if (alive) setFigureUrl({ id: figKey, url }); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by figKey (the figure object is rebuilt on every render)
  }, [figKey, config?.celebrant_name, config?.accent_color]);

  // tell the remote what the booth is doing (on change + heartbeat for late joiners)
  const layouts = config?.enabled_layouts ?? [];
  const selected = layouts[Math.min(choice, Math.max(0, layouts.length - 1))];
  const status: BoothStatus = {
    phase, shot: shotIdx + 1, total: shotCount(runLayout ?? result?.layout ?? selected ?? "collage_2x2"), sessionId: result?.id ?? null,
    count, prompt, entry: runEntry, booth: boothId,
    layouts: layouts.map((l) => ({ value: l, label: layoutLabel(l) })), selected,
  };
  // the heartbeat always sends the latest status
  const currentStatus = useEffectEvent(() => status);
  useEffect(() => {
    const send = () => chanRef.current?.send({ type: "broadcast", event: EV_STATUS, payload: currentStatus() }).catch(() => {});
    send();
    const t = setInterval(send, 10_000);
    return () => clearInterval(t);
  }, [phase, shotIdx, config, result?.id, choice, count, prompt, runEntry]);

  // ---------- render ----------
  // only before the first config: a transient reload error (reconnect / visibility / online) must not unmount
  // the live <video> mid-session — that blanked the camera and failed the shot
  if (error && !config) return <div className="flex min-h-dvh items-center justify-center p-10 text-center text-rose-600">שגיאת חיבור: {error}</div>;
  if (!config) return <div className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></div>;

  const activeLayout = (phase === "shooting" || phase === "processing") && runLayout ? runLayout : selected;
  const n = shotCount(activeLayout);
  // nobody's turn → circus screensaver; during a guest's turn the camera shows (with their backdrop) so they can pose
  const attract = phase === "ready" && !queueActive;
  const showCamera = (phase === "ready" && !attract) || (phase === "shooting" && stage === "countdown");
  const chroma = config.chroma_enabled;
  const viewLayout = phase === "shooting" ? runLayout : (queueActive?.layout_mode && isLayout(queueActive.layout_mode) ? queueActive.layout_mode : selected);
  const figureView = shownFigure && figureUrl?.id === `${shownFigure.id}|${shownFigure.src}`
    ? { ...shownFigure, url: figureUrl.url, aspect: viewLayout ? slotAspect(resolveLayout(config, viewLayout)) : 16 / 9 } : null;

  return (
    <main ref={mainRef} id="booth-root" className="event-theme event-glow fixed inset-x-0 top-0 h-dvh select-none overflow-hidden" style={{ touchAction: "manipulation" }}>
      {/* live mirrored preview */}
      <video ref={videoRef} playsInline muted autoPlay
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${showCamera && !chroma ? "opacity-100" : "opacity-0"}`}
        style={{ transform: "scaleX(-1)" }} />
      {/* green screen: the guests already standing in the circus (same compositor as the final photo) */}
      {chroma && (
        <canvas ref={previewRef} aria-hidden
          className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${showCamera ? "opacity-100" : "opacity-0"}`} />
      )}

      {/* the cardboard figure standing next to the guests, live (the final photo gets the same figure) */}
      {figureView && showCamera && (
        // eslint-disable-next-line @next/next/no-img-element -- generated cutout (data URL)
        <img src={figureView.url} alt="" aria-hidden
          className="pointer-events-none absolute bottom-0 z-[4] w-auto object-contain object-bottom drop-shadow-[0_1.5vh_2vh_rgba(0,0,0,.45)]"
          style={{
            // same place as in the photo: inside the part of the frame the design keeps (centre crop)
            [figureView.side === "left" ? "left" : "right"]: `calc(50% - min(50%, ${(figureView.aspect * 50).toFixed(1)}vh) + min(5vw, ${(figureView.aspect * 5).toFixed(1)}vh))`,
            height: `${Math.round(94 * Math.max(0.4, Math.min(1.3, figureView.scale)))}%`,
            maxWidth: `calc(min(100vw, ${(figureView.aspect * 100).toFixed(1)}vh) * 0.45)`,
          }} />
      )}

      {/* star photo: the scene with the guest in it + where to stand */}
      {starLiveId && (
        <div className="absolute inset-0 z-[4] flex items-center justify-center bg-black">
          <canvas ref={starRef} aria-hidden className="max-h-full max-w-full object-contain" />
          {starHint && (phase === "ready" || stage === "countdown") && (
            <div className={`absolute left-1/2 top-[5vh] flex -translate-x-1/2 items-center gap-3 rounded-full px-7 py-3 text-[clamp(1.5rem,3.6vw,2.6rem)] font-black shadow-2xl ${starHint.ok ? "bg-emerald-500 text-white" : "bg-white/95 text-slate-900"}`}>
              {starHint.arrow === "left" && <span className="animate-pulse text-[1.4em]">⬅️</span>}
              <span>{starHint.text}</span>
              {starHint.arrow === "right" && <span className="animate-pulse text-[1.4em]">➡️</span>}
            </div>
          )}
        </div>
      )}

      {/* scrim over the camera: soft vignette + top/bottom fades in the event colour, so text stays legible */}
      {phase === "ready" && !attract && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[5]"
          style={{
            background:
              "linear-gradient(to bottom, color-mix(in srgb, var(--bg) 55%, transparent) 0%, transparent 28%, transparent 52%, color-mix(in srgb, var(--bg) 70%, transparent) 100%)," +
              "radial-gradient(130% 95% at 50% 50%, transparent 55%, rgb(0 0 0 / .28) 100%)",
          }} />
      )}

      {attract && (
        <Screensaver style={config.screensaver_style} theme={config.theme} eventId={config.id} logoImage={config.logo_image_url} tagline={config.screensaver_tagline}
          logo={config.logo_text} name={config.celebrant_name} compact={!queueOn}
          hint={queueOn ? t("b_hint_queue") : t("b_hint_noqueue")} greeting={t("ss_greeting")} />
      )}

      {/* top title (hidden while shooting — the tablet stays minimal — and on the attract loop, which shows the name) */}
      {phase === "setup" && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center px-6 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <div className={`animate-rise relative text-center ${phase === "setup" || phase === "processing" ? "px-6 py-3" : "glass rounded-[2rem] px-[clamp(1.5rem,4vw,3rem)] py-[clamp(.6rem,1.6vh,1.1rem)]"}`}>
            <Sparkles />
            <h1 className="text-[clamp(2.3rem,5.8vw,4.8rem)] font-black leading-[1.08]"
              style={{ color: "var(--page-text, var(--text))", textShadow: "0 1px 0 rgb(255 255 255 / .5)" }}>{config.event_title}</h1>
            {config.event_subtitle && (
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
          <button onClick={activate} disabled={activating} className="btn btn-accent min-h-20 rounded-full px-14 text-[clamp(1.8rem,3.4vw,2.6rem)]">
            {activating ? <><Loader2 className="size-9 animate-spin" /> מפעילים…</> : "הפעלת העמדה"}
          </button>
          <p className="max-w-lg text-lg leading-relaxed" style={{ color: "var(--ink)" }}>
            לחיצה אחת מאפשרת מצלמה, צלילים ומסך מלא. אחר כך אפשר לצלם במגע, בשלט Bluetooth או מהטלפון בכתובת <b dir="ltr">{eventPath(config.slug, "/remote")}</b>
          </p>
          {camError && <CamError msg={camError} onRetry={activate} />}
        </div>
      )}

      {phase === "ready" && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-[clamp(.75rem,2vh,1.25rem)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16">
          {camError && <CamError msg={camError} onRetry={() => { setCamError(null); startCamera(); }} />}
          {queueOn ? (
            // queue mode: the guest's phone is the button, so the tablet only shows whose turn it is / the join QR
            queueActive ? <QueueCard t={t} pics={themeOf(config).pics} checkin={checkin} checkinMsg={checkinMsg} onPick={async (c) => {
              if (!checkin) return;
              unlockAudio();
              try {
                const r = await checkIn(checkin.entry, c);
                if (r === "ok") { beep(880, 140, 0.35); setCheckinMsg(null); }
                else if (r === "wrong") { beep(220, 260, 0.3); setCheckinMsg(t("b_pick_wrong")); setTimeout(() => setCheckinMsg(null), 4000); }
                else setCheckinMsg(null); // forfeited / not active: the next guest comes up
              } catch { /* network: the guest simply taps again */ }
              // tell that guest's phone right away (unlocks the shutter / shows the new picture)
              chanRef.current?.send({ type: "broadcast", event: EV_CHECKIN, payload: { entry: checkin.entry } }).catch(() => {});
              queueReloadRef.current?.();
            }} active={queueActive} waiting={queueWaiting} secondsLeft={turnLeft} total={config.queue_turn_seconds} /> : null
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
        </div>
      )}

      {phase === "shooting" && stage === "instruction" && (
        // step 1 of every shot: the instruction, big, on a circus curtain
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-[4vh] p-8 text-center"
          style={{ background: "radial-gradient(70% 60% at 50% 45%, #b3122b, #5a0818 70%, #2a0710)" }}>
          {n > 1 && (
            <span className="rounded-full px-7 py-2 text-[clamp(1.5rem,3.2vw,2.4rem)] font-black tabular-nums"
              style={{ background: "#fff4e0", color: "#7a0a1c" }}>צילום {shotIdx + 1} מתוך {n}</span>
          )}
          <p key={`i${shotIdx}`} className="animate-bounce-in max-w-[90vw] text-[clamp(3.4rem,9vw,8rem)] font-black leading-[1.08]"
            style={{ color: "#fff4e0", fontFamily: '"Suez One", "Secular One", sans-serif', textShadow: "0 6px 0 #4a0a14, 0 18px 40px rgba(0,0,0,.5)" }}>
            {prompt}
          </p>
          <p className="text-[clamp(1.2rem,2.4vw,1.8rem)] font-bold" style={{ color: "#f6d06a" }}>{t("b_preparing")}</p>
        </div>
      )}

      {phase === "shooting" && stage === "countdown" && (
        // step 2: camera + 3-2-1 only
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center">
          {n > 1 && (
            <span className="glass absolute top-[max(1.25rem,env(safe-area-inset-top))] rounded-full px-6 py-2 text-[clamp(1.4rem,3vw,2.2rem)] font-black tabular-nums" style={{ color: "var(--ink)" }}>
              {shotIdx + 1} מתוך {n}
            </span>
          )}
          <div className="relative flex size-[clamp(14rem,44vh,22rem)] items-center justify-center">
            {count !== null && (
              <>
                <svg key={`r${shotIdx}-${count}`} viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90 drop-shadow-lg">
                  <circle cx="50" cy="50" r="46" strokeWidth="5" style={{ fill: "rgb(0 0 0 / .18)", stroke: "rgb(255 255 255 / .5)" }} />
                  <circle cx="50" cy="50" r="46" fill="none" strokeWidth="5" strokeLinecap="round" style={{ stroke: "var(--accent)" }}
                    pathLength={100} strokeDasharray="100" className="animate-deplete" />
                </svg>
                <span key={`c${shotIdx}-${count}`} className="animate-count relative text-[clamp(9rem,32vh,16rem)] font-black leading-none text-white"
                  style={{ textShadow: "0 6px 40px rgba(0,0,0,.45)", WebkitTextStroke: "5px var(--accent)" }}>{count}</span>
              </>
            )}
          </div>
          {prompt && (
            <p key={`p${shotIdx}`} className="glass absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] rounded-full px-7 py-2.5 text-[clamp(1.3rem,2.8vw,2rem)] font-black" style={{ color: "var(--ink)" }}>
              {prompt}
            </p>
          )}
        </div>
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
            <p className="text-[clamp(1.6rem,3.6vw,2.8rem)] font-black" style={{ color: "var(--ink)" }}>{t("b_processing")}</p>
          </div>
        </div>
      )}

      {phase === "done" && result && (
        <DoneScreen key={result.id} config={config} result={result} onReset={backToReady} onRetryUpload={upload} minimal={queueOn} />
      )}

      {/* capture flash */}
      {flash > 0 && <div key={flash} className="animate-flash pointer-events-none absolute inset-0 z-40 bg-white" />}

      {phase !== "setup" && <FullscreenButton />}
      {debug && <p ref={debugRef} dir="ltr" className="pointer-events-none absolute bottom-2 left-2 z-[60] rounded bg-black/70 px-2 py-1 font-mono text-xs text-white" />}
      {fsPrompt && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-black/60 backdrop-blur-sm">
          <button type="button" onClick={async () => { await goFullscreen(); setFsPrompt(false); }}
            className="btn btn-accent min-h-24 px-14 text-[clamp(1.8rem,4vw,2.8rem)] font-black shadow-2xl">
            <Maximize className="size-10" /> מסך מלא
          </button>
          <button type="button" onClick={() => setFsPrompt(false)} className="text-lg font-bold text-white/80 underline underline-offset-4">לא עכשיו</button>
        </div>
      )}
    </main>
  );
}

/** Icon per design for the picker cards. */
const LAYOUT_ICON: Record<LayoutMode, LucideIcon> = {
  single: ImageIcon,
  polaroid: SquareUser,
  strip_3: GalleryVertical,
  collage_2x2: LayoutGrid,
  star: Star,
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

/** Queue mode, a guest holds the turn: their name, a big 60-second ring, and "press the button on your phone". */
function QueueCard({ t, pics, checkin, checkinMsg, onPick, active, waiting, secondsLeft, total }: {
  t: T; pics: string[]; checkin: { entry: string; options: number[]; checked_in: boolean } | null; checkinMsg: string | null;
  onPick: (choice: number) => void; active: QueueRow | null; waiting: number; secondsLeft: number | null; total: number;
}) {
  const needPick = !!checkin && checkin.entry === active?.id && !checkin.checked_in && checkin.options.length > 0;
  const picked = !!checkin && checkin.entry === active?.id && checkin.checked_in;
  const who = active?.name?.trim() || "האורחים הבאים";
  const frac = secondsLeft !== null && total > 0 ? Math.max(0, Math.min(1, secondsLeft / total)) : 1;
  return (
    <div className="flex flex-col items-center gap-[2vh]">
      {active?.status === "shooting" ? (
        <p className="glass animate-pop rounded-full px-10 py-4 text-[clamp(2rem,4.6vw,3.4rem)] font-black" style={{ color: "var(--text)" }}>{t("b_starting")}</p>
      ) : (
        <div className="glass animate-pop flex items-center gap-[clamp(1rem,3vw,2.25rem)] rounded-[2.25rem] py-[clamp(.8rem,2vh,1.3rem)] pe-[clamp(1.5rem,4vw,3rem)] ps-[clamp(.8rem,2vw,1.4rem)]">
          {/* 60-second ring */}
          <div className="relative flex size-[clamp(6.5rem,17vh,9.5rem)] shrink-0 items-center justify-center">
            <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90">
              <circle cx="50" cy="50" r="44" fill="none" strokeWidth="9" style={{ stroke: "color-mix(in srgb, var(--accent) 20%, transparent)" }} />
              <circle cx="50" cy="50" r="44" fill="none" strokeWidth="9" strokeLinecap="round" pathLength={100}
                strokeDasharray="100" strokeDashoffset={100 - frac * 100}
                style={{ stroke: frac < 0.25 ? "#c8102e" : "var(--accent)", transition: "stroke-dashoffset 1s linear" }} />
            </svg>
            <span className="text-[clamp(2.2rem,5.5vh,3.4rem)] font-black tabular-nums" style={{ color: "var(--text)" }}>{secondsLeft ?? total}</span>
          </div>
          <div className="text-start">
            <p className="text-[clamp(1.05rem,2vw,1.4rem)] font-bold" style={{ color: "var(--ink)" }}>{t("b_on_stage")}</p>
            <p className="text-[clamp(2.2rem,5.4vw,4rem)] font-black leading-none" style={{ color: "var(--text)" }}>{who}</p>
            {!needPick && (
              <p className="mt-1.5 text-[clamp(1.3rem,2.7vw,2rem)] font-bold" style={{ color: "var(--ink)" }}>{picked ? t("b_checked") : t("b_press_phone")}</p>
            )}
          </div>
        </div>
      )}
      {needPick && checkin && (
        <div className="glass animate-pop flex flex-col items-center gap-[1.5vh] rounded-[2.25rem] px-[clamp(1.2rem,3vw,2.5rem)] py-[clamp(.8rem,2vh,1.3rem)]">
          <p className="text-center text-[clamp(1.4rem,3vw,2.3rem)] font-black" style={{ color: "var(--text)" }}>{t("b_pick", { guest: who })}</p>
          <div className="flex gap-[clamp(1.5rem,5vw,4rem)]">
            {checkin.options.map((c) => (
              <button key={`${checkin.entry}-${c}`} type="button" onClick={() => onPick(c)} aria-label={pics[c]}
                className="animate-bounce-in flex size-[clamp(8rem,22vh,12rem)] items-center justify-center rounded-full text-[clamp(5rem,14vh,8rem)] leading-none transition active:scale-90"
                style={{ background: "radial-gradient(circle at 35% 30%, #fff, color-mix(in srgb, var(--accent) 25%, #fff) 70%)", boxShadow: "0 0 0 8px var(--accent), 0 22px 40px -14px rgb(0 0 0 / .55)" }}>
                {pics[c]}
              </button>
            ))}
          </div>
          {checkinMsg && <p role="alert" className="animate-pop text-[clamp(1.1rem,2.2vw,1.6rem)] font-black text-rose-700">{checkinMsg}</p>}
        </div>
      )}
      {waiting > 0 && (
        <p className="glass rounded-full px-5 py-1.5 text-[clamp(1.1rem,2vw,1.4rem)] font-semibold" style={{ color: "var(--ink)" }}>
          {waiting === 1 ? "עוד אדם אחד ממתין בתור" : `עוד ${waiting} ממתינים בתור`}
        </p>
      )}
    </div>
  );
}

/** Three-step "how it works" strip; the highlighted step cycles slowly as an attract loop. */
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

function CamError({ msg, onRetry }: { msg: string; onRetry: () => void }) {
  return (
    <div className="flex max-w-md items-center gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-right text-sm text-rose-700 shadow-lg">
      <AlertTriangle className="size-5 shrink-0" />
      <span className="flex-1">{msg}</span>
      <button onClick={onRetry} className="rounded-xl bg-rose-600 p-3 text-white" aria-label="נסו שוב" title="נסו שוב"><RefreshCw className="size-5" /></button>
    </div>
  );
}

/** `minimal` (queue mode): just the photo + QR for a few seconds — the guest already has it on their phone. */
function DoneScreen({ config, result, onReset, onRetryUpload, minimal = false }: {
  config: BoothConfig; result: Result; onReset: () => void; onRetryUpload: () => void; minimal?: boolean;
}) {
  const t = makeT(config);
  const seconds = config.auto_reset_seconds;
  const [left, setLeft] = useState(seconds);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = result.status === "ready";
  const polaroid = result.layout === "polaroid";
  // not happy with the photo? delete it right here (two taps) and go back to the camera
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const removePhoto = async () => {
    setDeleting(true);
    try { await deletePhoto(result.id); onReset(); }
    catch { setErr("לא הצלחנו למחוק, נסו שוב"); setDeleting(false); setConfirmDel(false); }
  };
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
          <h2 className="text-[clamp(2rem,4vw,3.1rem)] font-black leading-tight" style={{ color: "var(--page-text, var(--text))" }}>{t("b_ready")}</h2>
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
          {!ready ? "עוד שנייה…" : minimal ? t("b_in_phone") : t("b_scan_take")}
        </p>
        {ready && minimal && (
          <p className="-mt-2 text-[clamp(1.05rem,1.9vw,1.4rem)] font-semibold" style={{ color: "var(--ink)" }}>{t("b_scan_too")}</p>
        )}

        {ready && (confirmDel ? (
          <div className="animate-pop flex flex-wrap items-center justify-center gap-2 rounded-2xl px-4 py-3" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)" }}>
            <span className="font-bold" style={{ color: "var(--ink)" }}>למחוק את התמונה? היא לא תופיע באלבום</span>
            <button type="button" onClick={removePhoto} disabled={deleting} className="btn min-h-12 bg-rose-600 px-5 text-white">
              {deleting ? <Loader2 className="size-5 animate-spin" /> : <Trash2 className="size-5" />} כן, למחוק
            </button>
            <button type="button" onClick={() => setConfirmDel(false)} className="btn btn-ghost min-h-12 px-5">ביטול</button>
          </div>
        ) : (
          <button type="button" onClick={() => { setConfirmDel(true); bump(); }} className="flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold underline-offset-4 hover:underline" style={{ color: "var(--ink)", opacity: .75 }}>
            <Trash2 className="size-4" /> לא מרוצים? מחיקת התמונה
          </button>
        ))}

        {minimal ? null : sent ? (
          <p className="animate-pop flex items-center gap-2 rounded-2xl px-5 py-3.5 text-lg font-bold" style={{ background: "var(--accent-soft)", color: "var(--ink)" }}>
            <Check className="size-5" /> {polaroid ? "הברכה נכתבה על הפולארויד! 💖" : "הברכה נוספה לאלבום, תודה! 💖"}
          </p>
        ) : (
          <div className="w-full max-w-md space-y-2 rounded-3xl p-3" style={{ background: "color-mix(in srgb, var(--banner) 75%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
            <p className="text-right text-base font-bold" style={{ color: "var(--ink)" }}>💌 {polaroid ? "רוצים לכתוב משהו על התמונה?" : "רוצים להשאיר ברכה?"}</p>
            <div className="flex gap-2">
              <input value={msg} maxLength={polaroid ? MAX_BLESSING : 280} disabled={!ready || sending}
                placeholder={polaroid ? "כתבו ברכה על הפולארויד ✍️" : `כתבו ברכה קצרה ל${config.celebrant_name} 💌`}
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
            {!minimal && (
              <button onClick={onReset} className="btn btn-ghost min-h-14 w-full text-lg">
                לצילום הבא <ArrowLeft className="size-5" />
              </button>
            )}
            <div className="flex w-full items-center gap-3 text-base" style={{ color: "var(--ink)" }}>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--accent-soft)" }}>
                <span className="block h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (left / seconds) * 100))}%`, background: "var(--accent)" }} />
              </span>
              <span className="whitespace-nowrap opacity-85">{minimal ? "מתחלפים" : "חוזרים למצלמה"} בעוד <b className="tabular-nums">{left}</b> שניות</span>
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
    const on = () => {
      const d = document as Document & { webkitFullscreenElement?: Element | null };
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
      setShow(!!(el.requestFullscreen || el.webkitRequestFullscreen) && !(d.fullscreenElement ?? d.webkitFullscreenElement));
    };
    on();
    document.addEventListener("fullscreenchange", on);
    document.addEventListener("webkitfullscreenchange", on);
    return () => { document.removeEventListener("fullscreenchange", on); document.removeEventListener("webkitfullscreenchange", on); };
  }, []);
  if (!show) return null;
  return (
    <button onClick={() => {
      const el = (document.getElementById("booth-root") ?? document.documentElement) as HTMLElement & { webkitRequestFullscreen?: () => void };
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); else el.webkitRequestFullscreen?.();
    }}
      className="absolute left-3 top-3 z-30 rounded-full bg-black/20 p-2 text-white opacity-40 hover:opacity-90" title="מסך מלא" aria-label="מסך מלא">
      <Maximize className="size-5" />
    </button>
  );
}
