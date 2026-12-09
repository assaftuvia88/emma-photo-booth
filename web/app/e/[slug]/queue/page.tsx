"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, Camera, Check, GalleryVertical, Image as ImageIcon, LayoutGrid, Loader2, LogOut, PenLine, SquareUser, Users, X, Star } from "lucide-react";
import { Backdrop, BoothConfig, Figure, isLayout, StarTemplate, LayoutMode, layoutLabel, shotCount } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { beep, unlockAudio } from "@/lib/beep";
import { backdropThumb, findBackdrop } from "@/lib/backdrops";
import { figurePreviewUrl } from "@/lib/figures";
import { boxRect, loadStar } from "@/lib/star";
import { BoothStatus, EV_CHECKIN, EV_QUEUE_POKE, EV_STATUS, queuePokePayload, remoteChannel } from "@/lib/remote";
import { useEventSlug } from "@/lib/event";
import { DEFAULT_EVENT_SLUG, eventPath } from "@/lib/eventPaths";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  claimTurn, fetchQueueStatus, fetchTurnPic, joinQueue, leaveQueue, QUEUE_COLUMNS, QueueRow, QueueState, saveToken, setQueueFigure, setQueueStar, updateQueue, useQueueToken,
} from "@/lib/queue";
import CircusLogo from "@/components/circus/CircusLogo";
import KeyboardHint from "@/components/circus/KeyboardHint";
import { makeT } from "@/lib/texts";
import { themeOf } from "@/lib/themes";

const LAYOUT_ICON: Record<LayoutMode, LucideIcon> = {
  single: ImageIcon, polaroid: SquareUser, strip_3: GalleryVertical, collage_2x2: LayoutGrid, star: Star,
};
const POLL_MS = 2500;        // fallback poll while Realtime is not connected
const POLL_RT_MS = 8000;     // safety poll once Realtime is subscribed

/** "It's your turn!" — a happy rising chime + a long buzz (vibration works on Android; iPhones ignore it). */
function turnAlert() {
  navigator.vibrate?.([300, 120, 300, 120, 600]);
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, i === 3 ? 380 : 170, 0.35), i * 170));
}

/** Backdrop preview tile (built-ins are painted in code, uploads are images). */
function BackdropThumb({ b, logo, selected, onPick }: { b: Backdrop; logo: string; selected: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    backdropThumb(b, logo, 320).then((img) => {
      const c = ref.current;
      if (!alive || !c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const k = Math.max(c.width / img.w, c.height / img.h);
      ctx.drawImage(img.el, (c.width - img.w * k) / 2, (c.height - img.h * k) / 2, img.w * k, img.h * k);
    }).catch(() => {});
    return () => { alive = false; };
  }, [b, logo]);
  return (
    <button type="button" onClick={onPick} aria-pressed={selected}
      className="relative overflow-hidden rounded-2xl text-right transition active:scale-[.98]"
      style={{ boxShadow: selected ? "0 0 0 4px var(--accent), 0 12px 28px -10px rgb(0 0 0 / .5)" : "0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent), 0 8px 20px -12px rgb(0 0 0 / .4)" }}>
      <canvas ref={ref} width={320} height={180} className="block aspect-video w-full bg-neutral-800" />
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-3 pb-2 pt-6 text-sm font-bold text-white">{b.name}</span>
      {selected && (
        <span className="absolute left-2 top-2 flex size-8 items-center justify-center rounded-full text-white" style={{ background: "var(--accent)" }}>
          <Check className="size-5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

/** Design cards (big, one tap). */
/** A star template: its scene with the outline of where to stand. */
function StarThumb({ t, selected, onPick }: { t: StarTemplate; selected: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    loadStar(t).then((s) => {
      const c = ref.current;
      if (!alive || !c) return;
      const k = 320 / s.w;
      c.width = 320; c.height = Math.round(s.h * k);
      const ctx = c.getContext("2d")!;
      for (const l of [s.bg, s.back, s.front]) if (l) ctx.drawImage(l.el, 0, 0, c.width, c.height);
      const b = boxRect(t.box, c.width, c.height);
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 4;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, b.w * 0.3); ctx.stroke();
    }).catch(() => {});
    return () => { alive = false; };
  }, [t]);
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} className="flex flex-col items-center gap-1 rounded-2xl p-1.5 transition"
      style={{ background: selected ? "color-mix(in srgb, var(--accent) 22%, #fff)" : "rgb(255 255 255 / .75)", boxShadow: selected ? "0 0 0 3px var(--accent)" : "none" }}>
      <canvas ref={ref} className="aspect-[3/2] w-full rounded-xl bg-slate-300 object-cover" />
      <span className="text-sm font-bold" style={{ color: "#44403c" }}>{t.kind === "you" ? "🦸 " : "⭐ "}{t.name}</span>
    </button>
  );
}

/** A cardboard figure to pose with (or "none"). */
function FigureThumb({ fig, config, selected, onPick }: { fig: Figure | null; config: BoothConfig; selected: boolean; onPick: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (fig) figurePreviewUrl(fig, config).then((u) => { if (alive) setUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [fig, config]);
  return (
    <button type="button" onClick={onPick} aria-pressed={selected}
      className="flex flex-col items-center gap-1 rounded-2xl p-2 transition"
      style={{ background: selected ? "color-mix(in srgb, var(--accent) 22%, #fff)" : "rgb(255 255 255 / .75)", boxShadow: selected ? "0 0 0 3px var(--accent)" : "none" }}>
      <span className="flex h-28 items-end justify-center">
        {fig ? (url
          // eslint-disable-next-line @next/next/no-img-element -- generated preview (data URL)
          ? <img src={url} alt="" className="h-28 w-auto object-contain" />
          : <Loader2 className="mb-10 size-6 animate-spin" />) : <span className="mb-8 text-4xl">🙅</span>}
      </span>
      <span className="text-sm font-bold" style={{ color: "#44403c" }}>{fig ? fig.name : "בלי דמות"}</span>
    </button>
  );
}

function DesignPicker({ layouts, value, onPick }: { layouts: LayoutMode[]; value: LayoutMode | null; onPick: (l: LayoutMode) => void }) {
  return (
    <div className="grid gap-3">
      {layouts.map((l) => {
        const Icon = LAYOUT_ICON[l];
        const on = l === value;
        return (
          <button key={l} type="button" onClick={() => onPick(l)} aria-pressed={on}
            className="flex min-h-20 items-center gap-4 rounded-3xl px-5 text-right font-black transition active:scale-[.98]"
            style={on
              ? { background: "var(--accent)", color: "#fff", boxShadow: "0 0 0 4px color-mix(in srgb, var(--accent) 35%, transparent)" }
              : { background: "var(--banner)", color: "var(--ink)", boxShadow: "inset 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent)" }}>
            <Icon className="size-9 shrink-0" />
            <span className="flex-1 text-2xl">{layoutLabel(l)}</span>
            <span className="text-sm font-bold opacity-85">{shotCount(l) === 1 ? "צילום אחד" : `${shotCount(l)} צילומים`}</span>
          </button>
        );
      })}
    </div>
  );
}

type Step = "name" | "design" | "backdrop" | "star";

/** Guest phone: register → choose design & circus backdrop → wait (with a blessing) → the phone is the shutter → photo opens. */
export default function QueuePage() {
  const { config } = useBoothConfig();
  useThemeVars(config);
  const t = makeT(config);
  const router = useRouter();
  const slug = useEventSlug() ?? DEFAULT_EVENT_SLUG;
  const token = useQueueToken(slug);
  const eventId = config?.id ?? null;

  const [state, setState] = useState<QueueState | null>(null);
  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState<string | null>(null); // null = untouched → offer the name from a missed turn
  const [layout, setLayout] = useState<LayoutMode | null>(null);
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [booth, setBooth] = useState<BoothStatus | null>(null);
  const [clockSkew, setClockSkew] = useState(0);
  const [now, setNow] = useState(0);
  const [showLine, setShowLine] = useState(false);
  const [line, setLine] = useState<QueueRow[]>([]);
  const [editing, setEditing] = useState<null | "design" | "backdrop" | "figure" | "star">(null);
  const [msg, setMsg] = useState<string | null>(null);   // blessing draft (null = untouched → show the saved one)
  const [msgSaved, setMsgSaved] = useState(false);
  const [showBless, setShowBless] = useState(false);
  const [turnPic, setTurnPic] = useState<{ pic: number; checked_in: boolean } | null>(null); // "check in at the tablet"
  const lastStatus = useRef<string | null>(null);
  const blessRef = useRef<HTMLTextAreaElement>(null);
  const savingMsg = useRef(false);

  // our place in line: poll + refresh instantly on any queue change over Realtime
  useEffect(() => {
    if (!token || !eventId) return;
    let alive = true, live = false, last = 0, pending: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      last = Date.now();
      try {
        const s = await fetchQueueStatus(token);
        if (!alive) return;
        setState(s);
        // our turn: which picture to tap on the tablet, and whether it already checked us in
        setTurnPic(s.status === "active" ? await fetchTurnPic(token) : null);
        if (!alive) return;
        if (s.server_now) setClockSkew(new Date(s.server_now).getTime() - Date.now());
        setErr(null);
      } catch (e) { if (alive) setErr((e as Error).message); }
    };
    load();
    statusReloadRef.current = () => { load(); };
    // poll only while visible; slower once Realtime pushes changes
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - last >= (live ? POLL_RT_MS : POLL_MS) - 100) load();
    }, POLL_MS);
    const sb = supabase();
    const ch = sb.channel(`queue-${token.slice(0, 8)}`)
      // every phone hears every queue change → coalesce bursts into one fetch
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_queue", filter: `event_id=eq.${eventId}` }, () => {
        if (pending) clearTimeout(pending);
        pending = setTimeout(load, 300);
      })
      .subscribe((st) => { live = st === "SUBSCRIBED"; if (live) load(); });
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false; clearInterval(t); if (pending) clearTimeout(pending);
      document.removeEventListener("visibilitychange", onVis); sb.removeChannel(ch);
    };
  }, [token, eventId]);

  // the whole line (corner button) — names in order
  useEffect(() => {
    if (!showLine || !eventId) return;
    let alive = true;
    const load = async () => {
      const { data } = await supabase().from("booth_queue").select(QUEUE_COLUMNS).eq("event_id", eventId)
        .in("status", ["waiting", "active", "shooting"]).order("created_at", { ascending: true });
      if (alive && data) setLine(data as QueueRow[]);
    };
    load();
    const t = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [showLine, eventId]);

  // live shoot progress from the booth: instruction, countdown, "2 of 4" (+ used to poke the booth on "צלמו!")
  const remoteRef = useRef<RealtimeChannel | null>(null);
  const myEntryRef = useRef<string | null>(null);
  const statusReloadRef = useRef<(() => void) | null>(null);
  const myBoothRef = useRef<string | null>(null);
  useEffect(() => { myEntryRef.current = state?.entry_id ?? null; }, [state?.entry_id]);
  useEffect(() => {
    if (!eventId) return;
    const sb = supabase();
    const ch = sb.channel(remoteChannel(eventId), { config: { broadcast: { self: false } } })
      // follow only the booth shooting *our* turn (other open booths / idle heartbeats are ignored)
      .on("broadcast", { event: EV_STATUS }, ({ payload }) => {
        const p = payload as BoothStatus;
        if (!p.entry || p.entry !== myEntryRef.current) return;
        // second guard: stick to the first booth that reported our turn
        if (p.booth && myBoothRef.current && p.booth !== myBoothRef.current) return;
        if (p.booth) myBoothRef.current = p.booth;
        setBooth(p);
      })
      // the tablet checked us in (or the picture changed): refresh now instead of at the next poll
      .on("broadcast", { event: EV_CHECKIN }, ({ payload }) => {
        if ((payload as { entry?: string })?.entry === myEntryRef.current) statusReloadRef.current?.();
      })
      .subscribe();
    remoteRef.current = ch;
    return () => { remoteRef.current = null; sb.removeChannel(ch); };
  }, [eventId]);

  // keep the phone awake while waiting in line, so the turn alert can be heard
  useEffect(() => {
    if (!token) return;
    type WL = { release: () => Promise<void> };
    let lock: WL | null = null;
    const req = async () => {
      try { lock = await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WL> } }).wakeLock?.request("screen") ?? null; } catch { /* unsupported */ }
    };
    req();
    const onVis = () => document.visibilityState === "visible" && req();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); lock?.release().catch(() => {}); };
  }, [token]);

  const ticking = !!state?.turn_expires_at && state.status === "active";
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);

  // our turn: chime + buzz, repeated every 6 s (max 4×) until the shutter is pressed
  const status = state?.status;
  useEffect(() => {
    if (status === lastStatus.current) return;
    const prev = lastStatus.current;
    lastStatus.current = status ?? null;
    if (status !== "active" || prev === null) return;
    let n = 0;
    turnAlert();
    const t = setInterval(() => { if (++n >= 3) clearInterval(t); turnAlert(); }, 6000);
    return () => clearInterval(t);
  }, [status]);

  // checked in at the tablet → a happy buzz, the shutter is unlocked
  const checkedIn = !!turnPic?.checked_in;
  useEffect(() => {
    if (!checkedIn) return;
    navigator.vibrate?.([80, 60, 160]);
    beep(880, 160, 0.3);
  }, [checkedIn]);

  // done → open the photo right here
  useEffect(() => {
    if (state?.status === "done" && state.session_id) {
      saveToken(slug, null);
      router.replace(`/p/${state.session_id}`);
    }
  }, [state?.status, state?.session_id, router, slug]);

  if (!config || token === undefined) {
    return <main className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></main>;
  }

  const layouts = config.enabled_layouts;
  const backdrops = config.chroma_enabled ? config.backdrops : [];
  const chosenLayout = layout && layouts.includes(layout) ? layout : layouts.length === 1 ? layouts[0] : null;
  const chosenBackdrop = backdrop && backdrops.some((b) => b.id === backdrop) ? backdrop : backdrops[0]?.id ?? null; // first one preselected: one tap fewer
  const secondsLeft = state?.turn_expires_at && now
    ? Math.max(0, Math.ceil((new Date(state.turn_expires_at).getTime() - (now + clockSkew)) / 1000)) : null;
  const inLine = !!token && !!state && ["waiting", "active", "shooting", "done"].includes(state.status);
  const resuming = !!token && !state && !err;
  const lostOnResume = !!token && !state && !!err; // we have a place in line but can't reach the server yet
  const shootingNow = booth?.phase === "shooting";
  const myLayout = isLayout(state?.layout_mode) ? state.layout_mode : null;
  const myBackdrop = findBackdrop(backdrops, state?.backdrop_id);
  // star photo templates
  const stars = config.star_templates;
  const myStar = stars.find((x) => x.id === state?.star_id) ?? stars[0] ?? null;
  const pickStarTpl = async (id: string) => {
    if (!token) return;
    try { await setQueueStar(token, id); setState((s) => (s ? { ...s, star_id: id } : s)); } catch (e) { setErr((e as Error).message); }
    setEditing(null);
  };
  // cardboard figure: not chosen yet = the first one; "" = none
  const figures = config.figures_enabled ? config.figures : [];
  const myFigure = state?.figure_id === "" ? null : figures.find((f) => f.id === state?.figure_id) ?? figures[0] ?? null;
  const pickFigure = async (id: string) => {
    if (!token) return;
    try {
      await setQueueFigure(token, id);
      setState((s) => (s ? { ...s, figure_id: id } : s));
    } catch (e) { setErr((e as Error).message); }
    setEditing(null);
  };

  const nameValue = name ?? (state?.status === "skipped" ? state.name ?? "" : "");
  const guestName = nameValue.trim();
  const join = async (l: LayoutMode | null, b: string | null, starId: string | null = null) => {
    setBusy(true); setErr(null);
    try {
      const d = await joinQueue(config, guestName, l, b);
      if (starId) await setQueueStar(d.token, starId).catch(() => {});
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const nextFromName = () => {
    if (!guestName) { setErr(t("q_name_err")); return; }
    unlockAudio(); // this tap unlocks sound, so we can ring when the turn arrives
    setErr(null);
    if (layouts.length > 1) setStep("design");
    else if (backdrops.length) setStep("backdrop");
    else join(layouts[0], null);
  };
  const pickDesign = (l: LayoutMode) => {
    setLayout(l);
    if (l === "star" && stars.length) setStep("star");
    else if (backdrops.length && l !== "star") setStep("backdrop"); else join(l, null);
  };
  const leave = async () => {
    if (!token || !window.confirm(t("q_leave_confirm"))) return;
    setBusy(true);
    try { await leaveQueue(slug, token); setState(null); setStep("name"); } finally { setBusy(false); }
  };
  const change = async (patch: { layout?: LayoutMode; backdrop?: string }) => {
    if (!token) return;
    try {
      await updateQueue(token, patch);
      setState((s) => (s ? { ...s, layout_mode: patch.layout ?? s.layout_mode, backdrop_id: patch.backdrop ?? s.backdrop_id } : s));
    } catch (e) { setErr((e as Error).message); }
    setEditing(null);
  };
  const saveMsg = async () => {
    if (!token || msg === null || savingMsg.current) return;
    savingMsg.current = true;
    // saved quietly: never lock the shutter/pictures (a tap on them is what blurs the field)
    try {
      await updateQueue(token, { message: msg });
      setState((s) => (s ? { ...s, pending_message: msg.trim() || null } : s));
      setMsgSaved(true); setMsg(null);
    } catch (e) { setErr((e as Error).message); } finally { savingMsg.current = false; }
  };
  const shoot = async (choice?: number) => {
    if (!token) return;
    unlockAudio();
    navigator.vibrate?.(80);
    setBusy(true); setErr(null);
    try {
      // a blessing typed but not saved yet still goes onto the photo
      if (msg !== null) { await updateQueue(token, { message: msg }).catch(() => {}); setMsg(null); }
      await claimTurn(token, undefined, choice ?? null);
      // tell the booth right away (it re-checks the database before starting)
      if (state?.entry_id) {
        remoteRef.current?.send({ type: "broadcast", event: EV_QUEUE_POKE, payload: queuePokePayload(state.entry_id) }).catch(() => {});
      }
      setState((s) => (s ? { ...s, status: "shooting" } : s));
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const blessingValue = msg ?? state?.pending_message ?? "";
  // blessing while waiting (and on the turn screen: with an empty line you skip the waiting screen)
  const blessingBox = config && (
            <div className="on-banner space-y-2 rounded-3xl p-3 text-right" style={{ background: "var(--banner)", border: "1px solid color-mix(in srgb, var(--accent) 35%, transparent)" }}>
              <p className="flex items-center gap-1.5 text-sm font-bold" style={{ color: "var(--ink)" }}><PenLine className="size-4" /> {t("q_blessing_title")}</p>
              <textarea ref={blessRef} lang="he" dir="rtl" inputMode="text" enterKeyHint="done" autoComplete="off" aria-label={`ברכה ל${config.celebrant_name}`}
                value={blessingValue} maxLength={280} rows={2}
                // no slicing/normalising here: rewriting the value mid-word breaks Android IME composition
                onChange={(e) => { setMsg(e.target.value); setMsgSaved(false); }}
                onBlur={() => { if (msg !== null) saveMsg(); }}
                placeholder={myLayout === "polaroid" ? t("q_blessing_ph_polaroid") : t("q_blessing_ph")}
                className="w-full resize-none rounded-2xl border-2 bg-white p-3 text-lg leading-snug text-slate-800 outline-none"
                style={{ borderColor: "var(--accent)", fontFamily: `"${config.blessing_font}", cursive` }} />
              <KeyboardHint target={blessRef} />
              <div className="flex items-center justify-between">
                <span role="status" className="text-sm font-semibold" style={{ color: "var(--ink)" }}>{msgSaved ? "נשמר ✓ היא תופיע עם התמונה" : msg !== null ? "לא נשמר עדיין" : ""}</span>
                {msg !== null && <button onClick={saveMsg} className="btn btn-accent min-h-11 px-6 text-base">שמירה</button>}
              </div>
            </div>
  );

  return (
    <main className="event-theme event-glow relative flex min-h-dvh flex-col pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {inLine && (
        <button onClick={() => setShowLine(true)} aria-label={t("q_line_btn")}
          className="glass absolute left-3 top-[max(.75rem,env(safe-area-inset-top))] z-20 flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold"
          style={{ color: "var(--ink)" }}>
          <Users className="size-4" /> {t("q_line_btn")}
        </button>
      )}

      <header className={`flex justify-center px-5 pb-1 ${inLine ? "pt-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))]" : "pt-[max(2.75rem,env(safe-area-inset-top))]"}`}>
        <CircusLogo text={config.logo_text} image={config.logo_image_url} size="2.6rem" bulbs={false} theme={config.theme} />
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-4">
        {resuming && <Loader2 className="size-10 animate-spin" />}
        {lostOnResume && (
          <div role="alert" className="glass animate-rise w-full max-w-sm space-y-2 rounded-3xl p-6 text-center">
            <Loader2 className="mx-auto size-8 animate-spin" />
            <p className="text-xl font-black">אין חיבור כרגע</p>
            <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>המקום שלכם בתור שמור. מנסים להתחבר שוב…</p>
          </div>
        )}

        {/* ---------- registration: name → design → backdrop ---------- */}
        {!inLine && !resuming && !lostOnResume && (
          !config.queue_enabled ? (
            <div className="glass animate-rise w-full max-w-sm rounded-3xl p-6 text-center">
              <p className="text-2xl font-black">{t("q_closed")}</p>
              <Link href={eventPath(slug, "/album")} className="btn btn-ghost mt-5 w-full">לאלבום 📸</Link>
            </div>
          ) : (
            <div className="on-banner animate-rise w-full max-w-sm space-y-4 rounded-3xl p-5 text-center" style={{ background: "var(--banner)", border: "1px solid color-mix(in srgb, var(--accent) 35%, transparent)", boxShadow: "0 18px 50px -18px rgb(0 0 0 / .45)" }}>
              {state?.status === "skipped" && step === "name" && (
                <p className="rounded-2xl bg-amber-50 px-4 py-3 font-semibold text-amber-800">{t("q_skipped")}</p>
              )}
              {step !== "name" && (
                <button type="button" onClick={() => setStep(step === "backdrop" && layouts.length > 1 ? "design" : "name")}
                  className="-my-2 flex min-h-11 items-center gap-1 text-sm font-bold" style={{ color: "var(--ink)" }}>
                  <ArrowRight className="size-4" /> חזרה
                </button>
              )}

              {step === "name" && (
                <form onSubmit={(e) => { e.preventDefault(); nextFromName(); }} className="space-y-4">
                  <div>
                    <p className="text-2xl font-black">{t("q_title")}</p>
                    <p className="mt-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>{t("q_sub")}</p>
                  </div>
                  <input value={nameValue} maxLength={40} onChange={(e) => { setName(e.target.value); setErr(null); }} autoComplete="given-name" enterKeyHint="next"
                    aria-label={t("q_name_ph")} placeholder={t("q_name_ph")}
                    className="w-full rounded-2xl border-2 bg-white px-4 py-4 text-center text-xl text-slate-800 outline-none"
                    style={{ borderColor: "var(--accent)" }} />
                  <button type="submit" disabled={busy} className="btn btn-accent min-h-16 w-full text-xl">
                    {busy ? <Loader2 className="size-6 animate-spin" /> : t("q_continue")}
                  </button>
                </form>
              )}

              {step === "design" && (
                <>
                  <p className="text-2xl font-black">{t("q_design_title")}</p>
                  <DesignPicker layouts={layouts} value={chosenLayout} onPick={pickDesign} />
                </>
              )}

              {step === "star" && (
                <>
                  <p className="text-2xl font-black">עם מי מצטלמים? ⭐</p>
                  <div className="grid grid-cols-2 gap-3">
                    {stars.map((x) => <StarThumb key={x.id} t={x} selected={false} onPick={() => join("star", null, x.id)} />)}
                  </div>
                </>
              )}

              {step === "backdrop" && (
                <>
                  <p className="text-2xl font-black">{t("q_backdrop_title")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    {backdrops.map((b) => (
                      <BackdropThumb key={b.id} b={b} logo={config.logo_text} selected={b.id === chosenBackdrop} onPick={() => setBackdrop(b.id)} />
                    ))}
                  </div>
                  <button onClick={() => join(chosenLayout, chosenBackdrop)} disabled={busy || !chosenBackdrop} className="btn btn-accent min-h-16 w-full text-xl">
                    {busy ? <Loader2 className="size-6 animate-spin" /> : t("q_join")}
                  </button>
                </>
              )}
              {err && <p role="alert" className="text-sm font-bold text-rose-700">{err}</p>}
            </div>
          )
        )}

        {/* ---------- waiting ---------- */}
        {inLine && state.status === "waiting" && (
          <div className="animate-rise w-full max-w-sm space-y-4 text-center">
            <p className="text-lg font-bold">{t("q_hello", { guest: state.name ?? "" })}</p>
            {(state.ahead ?? 0) === 0 ? (
              <p className="text-[2.6rem] font-black leading-tight">{t("q_next")}</p>
            ) : (
              <div role="status" className="glass mx-auto flex size-40 flex-col items-center justify-center rounded-full">
                <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>{t("q_ahead")}</span>
                <span key={state.ahead} className="animate-pop text-[4.6rem] font-black leading-none tabular-nums">{state.ahead}</span>
                <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>{state.ahead === 1 ? "אדם אחד" : "אנשים"}</span>
              </div>
            )}
            {state.current_name && <p style={{ color: "var(--ink)" }}>{t("q_now")} <b>{state.current_name}</b></p>}

            {/* what I chose (changeable) */}
            <div className="on-banner space-y-2 rounded-3xl p-3 text-right" style={{ background: "var(--banner)", border: "1px solid color-mix(in srgb, var(--accent) 35%, transparent)" }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>סוג תמונה: <b>{myLayout ? layoutLabel(myLayout) : "—"}</b></span>
                {layouts.length > 1 && <button onClick={() => setEditing(editing === "design" ? null : "design")} aria-expanded={editing === "design"} className="-my-2 min-h-11 px-2 text-sm font-bold underline">שינוי</button>}
              </div>
              {myLayout === "star" && stars.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>כוכב: <b>{myStar?.name ?? "—"}</b></span>
                  <button onClick={() => setEditing(editing === "star" ? null : "star")} aria-expanded={editing === "star"} className="-my-2 min-h-11 px-2 text-sm font-bold underline">שינוי</button>
                </div>
              )}
              {editing === "star" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {stars.map((x) => <StarThumb key={x.id} t={x} selected={x.id === myStar?.id} onPick={() => pickStarTpl(x.id)} />)}
                </div>
              )}
              {backdrops.length > 0 && myLayout !== "star" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>רקע: <b>{myBackdrop?.name ?? "—"}</b></span>
                  <button onClick={() => setEditing(editing === "backdrop" ? null : "backdrop")} aria-expanded={editing === "backdrop"} className="-my-2 min-h-11 px-2 text-sm font-bold underline">שינוי</button>
                </div>
              )}
              {figures.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold" style={{ color: "var(--ink)" }}>מצטלמים עם: <b>{myFigure?.name ?? "בלי דמות"}</b></span>
                  <button onClick={() => setEditing(editing === "figure" ? null : "figure")} aria-expanded={editing === "figure"} className="-my-2 min-h-11 px-2 text-sm font-bold underline">שינוי</button>
                </div>
              )}
              {editing === "figure" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {figures.map((f) => <FigureThumb key={f.id} fig={f} config={config} selected={f.id === myFigure?.id} onPick={() => pickFigure(f.id)} />)}
                  <FigureThumb fig={null} config={config} selected={!myFigure} onPick={() => pickFigure("")} />
                </div>
              )}
              {editing === "design" && <DesignPicker layouts={layouts} value={myLayout} onPick={(l) => change({ layout: l })} />}
              {editing === "backdrop" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {backdrops.map((b) => (
                    <BackdropThumb key={b.id} b={b} logo={config.logo_text} selected={b.id === myBackdrop?.id} onPick={() => change({ backdrop: b.id })} />
                  ))}
                </div>
              )}
            </div>

            {blessingBox}

            {err && <p role="alert" className="glass rounded-2xl px-4 py-2 text-sm font-bold text-rose-700">{err}</p>}

            <button onClick={leave} disabled={busy} className="mx-auto flex min-h-11 items-center gap-1.5 px-4 text-sm font-semibold opacity-85">
              <LogOut className="size-4" /> {t("q_leave")}
            </button>
          </div>
        )}

        {/* ---------- your turn: one big round button ---------- */}
        {inLine && state.status === "active" && (
          <div className="animate-reveal flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 text-center">
            <div>
              <p className="text-[2.4rem] font-black leading-tight">{t("q_turn_title")}</p>
              <p className="text-lg" style={{ color: "var(--ink)" }}>{t("q_turn_sub")}</p>
            </div>
            {turnPic && !turnPic.checked_in ? (
              // check in at the tablet first: show the picture to tap there
              <div className="w-full space-y-3">
                <p className="text-xl font-black">{t("q_pick_title")}</p>
                <div key={turnPic.pic} className="animate-bounce-in mx-auto flex size-[min(62vw,15rem)] items-center justify-center rounded-full text-[min(34vw,8.5rem)] leading-none"
                  style={{ background: "radial-gradient(circle at 35% 30%, #fff, color-mix(in srgb, var(--accent) 25%, #fff) 70%)", boxShadow: "0 0 0 8px var(--accent), 0 22px 40px -14px rgb(0 0 0 / .5)" }}
                  role="img" aria-label={themeOf(config).pics[turnPic.pic]}>
                  {themeOf(config).pics[turnPic.pic]}
                </div>
              </div>
            ) : (
            <>
            {turnPic?.checked_in && <p className="animate-pop text-xl font-black">{t("q_checked")}</p>}
            <div className="relative my-2">
              <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 8px var(--accent)" }} />
              <span aria-hidden className="animate-ring absolute inset-0 rounded-full [animation-delay:1.3s]" style={{ boxShadow: "0 0 0 8px var(--accent)" }} />
              <button onClick={() => shoot()} disabled={busy} aria-label={t("q_shutter")}
                className="animate-breathe relative flex size-[min(78vw,19rem)] flex-col items-center justify-center gap-2 rounded-full text-white transition active:scale-95 disabled:opacity-70"
                style={{
                  background: "radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--accent) 70%, #fff), var(--accent) 45%, var(--accent-deep))",
                  boxShadow: "0 0 0 10px rgb(255 255 255 / .85), 0 0 0 16px color-mix(in srgb, var(--accent) 45%, transparent), 0 30px 60px -15px rgb(0 0 0 / .5)",
                  textShadow: "0 2px 6px rgb(0 0 0 / .25)",
                }}>
                {busy ? <Loader2 className="size-20 animate-spin" /> : <Camera className="size-24" strokeWidth={2} />}
                <span className="text-[2.8rem] font-black leading-none">{t("q_shutter")}</span>
              </button>
            </div>
            </>
            )}
            <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
              {myLayout ? layoutLabel(myLayout) : ""}{myBackdrop ? ` · ${myBackdrop.name}` : ""}
            </p>
            {showBless || msg !== null ? <div className="w-full">{blessingBox}</div> : (
              <button onClick={() => setShowBless(true)} className="flex min-h-11 items-center gap-1.5 px-4 text-base font-bold underline" style={{ color: "var(--ink)" }}>
                <PenLine className="size-4" /> {state.pending_message ? "עריכת הברכה" : "✍️ רוצים לכתוב ברכה קודם?"}
              </button>
            )}
            {secondsLeft !== null && (
              <p className="glass rounded-full px-4 py-1.5 text-sm font-bold tabular-nums" style={{ color: "var(--ink)" }}>
                {t("q_turn_left", { seconds: secondsLeft })}
              </p>
            )}
            {err && <p role="alert" className="glass rounded-2xl px-4 py-2 text-sm font-bold text-rose-700">{err}</p>}
          </div>
        )}

        {/* ---------- being photographed: instruction + countdown live from the booth ---------- */}
        {inLine && (state.status === "shooting" || state.status === "done") && (
          <div className="flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 text-center">
            {shootingNow ? (
              <>
                {(booth?.total ?? 1) > 1 && (
                  <p className="glass rounded-full px-5 py-1.5 text-lg font-black tabular-nums" style={{ color: "var(--ink)" }}>
                    צילום {booth?.shot} מתוך {booth?.total}
                  </p>
                )}
                <p key={`${booth?.shot}-${booth?.prompt}`} className="animate-bounce-in text-[2.6rem] font-black leading-[1.15]">
                  {booth?.prompt ?? t("q_get_ready")}
                </p>
                <div className="glass flex size-44 items-center justify-center rounded-full">
                  {booth?.count ? (
                    <span key={`${booth.shot}-${booth.count}`} className="animate-count text-[6.5rem] font-black leading-none tabular-nums" style={{ color: "var(--text)" }}>
                      {booth.count}
                    </span>
                  ) : (
                    <span className="text-2xl font-black" style={{ color: "var(--text)" }}>{t("q_get_ready")}</span>
                  )}
                </div>
                <p className="text-lg font-bold" style={{ color: "var(--ink)" }}>{t("q_look")}</p>
              </>
            ) : (
              <>
                <div className="glass flex size-40 items-center justify-center rounded-full">
                  <Loader2 className="size-14 animate-spin" style={{ color: "var(--text)" }} />
                </div>
                <p className="text-[2rem] font-black leading-tight">{booth?.phase === "processing" || state.status === "done" ? t("q_processing") : t("q_starting")}</p>
                <p className="text-base font-semibold" style={{ color: "var(--ink)" }}>{t("q_opens_here")}</p>
              </>
            )}
          </div>
        )}
      </div>

      <footer className="text-center">
        <Link href={eventPath(slug, "/album")} className="inline-flex min-h-11 items-center px-4 text-sm font-semibold underline-offset-4 hover:underline" style={{ color: "var(--ink)" }}>{t("q_album_link")}</Link>
      </footer>

      {/* ---------- the whole line (bottom sheet) ---------- */}
      {showLine && (
        <div role="dialog" aria-modal="true" aria-label={t("q_line_btn")} className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={() => setShowLine(false)}>
          <div className="animate-rise max-h-[75dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xl font-black">התור לעמדה ({line.length})</p>
              <button onClick={() => setShowLine(false)} aria-label="סגירה" className="rounded-full p-3 hover:bg-slate-100"><X className="size-5" /></button>
            </div>
            <ol className="space-y-1.5">
              {line.map((r, i) => {
                const me = r.id === state?.entry_id;
                return (
                  <li key={r.id} className="flex items-center justify-between rounded-xl px-4 py-2.5"
                    style={{ background: me ? "var(--accent-soft)" : "#f8fafc", fontWeight: me ? 800 : 500 }}>
                    <span>{i + 1}. {r.name}{me && " (אתם)"}</span>
                    <span className="text-sm text-slate-600">{r.status === "waiting" ? "בתור" : r.status === "active" ? "עכשיו בזירה 🎪" : "מצטלמים 📸"}</span>
                  </li>
                );
              })}
              {!line.length && <li className="py-6 text-center text-slate-400">התור ריק</li>}
            </ol>
          </div>
        </div>
      )}
    </main>
  );
}
