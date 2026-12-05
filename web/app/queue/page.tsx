"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Camera, Clock, GalleryVertical, Image as ImageIcon, LayoutGrid, Loader2, LogOut, SquareUser, Users, X } from "lucide-react";
import { LayoutMode, layoutLabel, shotCount } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { beep, unlockAudio } from "@/lib/beep";
import { BoothStatus, EV_STATUS, REMOTE_CHANNEL } from "@/lib/remote";
import { claimTurn, fetchQueueStatus, joinQueue, leaveQueue, QUEUE_COLUMNS, QueueRow, QueueState, saveToken, useQueueToken } from "@/lib/queue";

const LAYOUT_ICON: Record<LayoutMode, LucideIcon> = {
  single: ImageIcon, polaroid: SquareUser, strip_3: GalleryVertical, collage_2x2: LayoutGrid,
};
const POLL_MS = 2500;

/** "It's your turn!" — a happy rising chime + a long buzz (vibration works on Android; iPhones ignore it). */
function turnAlert() {
  navigator.vibrate?.([300, 120, 300, 120, 600]);
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, i === 3 ? 380 : 170, 0.35), i * 170));
}

/** Guest phone: join the line → see your place → your phone becomes the shutter → follow the shoot → your photo opens. */
export default function QueuePage() {
  const { config } = useBoothConfig();
  useThemeVars(config);
  const router = useRouter();
  const token = useQueueToken();

  const [state, setState] = useState<QueueState | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [booth, setBooth] = useState<BoothStatus | null>(null);
  const [clockSkew, setClockSkew] = useState(0);
  const [now, setNow] = useState(0);
  const [pick, setPick] = useState<LayoutMode | null>(null);
  const [showLine, setShowLine] = useState(false);
  const [line, setLine] = useState<QueueRow[]>([]);
  const lastStatus = useRef<string | null>(null);

  // our place in line: poll + refresh instantly on any queue change over Realtime
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const load = async () => {
      try {
        const s = await fetchQueueStatus(token);
        if (!alive) return;
        setState(s);
        if (s.server_now) setClockSkew(new Date(s.server_now).getTime() - Date.now());
        setErr(null);
      } catch (e) { if (alive) setErr((e as Error).message); }
    };
    load();
    const t = setInterval(load, POLL_MS);
    const sb = supabase();
    const ch = sb.channel(`queue-${token.slice(0, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_queue" }, () => load())
      .subscribe();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", onVis); sb.removeChannel(ch); };
  }, [token]);

  // the whole line (corner button) — names in order
  useEffect(() => {
    if (!showLine) return;
    let alive = true;
    const load = async () => {
      const { data } = await supabase().from("booth_queue").select(QUEUE_COLUMNS)
        .in("status", ["waiting", "active", "shooting"]).order("created_at", { ascending: true });
      if (alive && data) setLine(data as QueueRow[]);
    };
    load();
    const t = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [showLine]);

  // live shoot progress from the booth: instruction, countdown, "2 of 4"
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(REMOTE_CHANNEL, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_STATUS }, ({ payload }) => setBooth(payload as BoothStatus))
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, []);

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

  // 1-second clock for the "turn held for" countdown
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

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

  // done → open the photo right here
  useEffect(() => {
    if (state?.status === "done" && state.session_id) {
      saveToken(null);
      router.replace(`/p/${state.session_id}`);
    }
  }, [state?.status, state?.session_id, router]);

  const join = async () => {
    if (!name.trim()) { setErr("כתבו שם כדי שיראו מי בתור"); return; }
    unlockAudio(); // this tap unlocks sound, so we can ring when the turn arrives
    setBusy(true); setErr(null);
    try { await joinQueue(name.trim()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const leave = async () => {
    if (!token) return;
    setBusy(true);
    try { await leaveQueue(token); setState(null); } finally { setBusy(false); }
  };
  const shoot = async (layout?: LayoutMode) => {
    if (!token) return;
    unlockAudio();
    navigator.vibrate?.(80);
    setBusy(true); setErr(null);
    try {
      await claimTurn(token, layout);
      setState((s) => (s ? { ...s, status: "shooting" } : s));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (!config || token === undefined) {
    return <main className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></main>;
  }

  const secondsLeft = state?.turn_expires_at && now
    ? Math.max(0, Math.ceil((new Date(state.turn_expires_at).getTime() - (now + clockSkew)) / 1000)) : null;
  const layouts = config.enabled_layouts;
  const chosen = pick && layouts.includes(pick) ? pick : layouts[0];
  const inLine = !!token && !!state && ["waiting", "active", "shooting", "done"].includes(state.status);
  const resuming = !!token && !state && !err;
  const shootingNow = booth?.phase === "shooting";

  return (
    <main className="event-theme event-glow relative flex min-h-dvh flex-col pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* corner: see the whole line */}
      {inLine && (
        <button onClick={() => setShowLine(true)} aria-label="הצגת כל התור"
          className="glass absolute left-3 top-[max(.75rem,env(safe-area-inset-top))] z-20 flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-bold"
          style={{ color: "var(--ink)" }}>
          <Users className="size-4" /> כל התור
        </button>
      )}

      <header className="px-5 pb-2 pt-[max(1.25rem,env(safe-area-inset-top))] text-center">
        <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>תור לעמדת הצילום 📸</p>
        <h1 className="text-[1.7rem] font-black leading-tight">{config.event_title}</h1>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5">
        {resuming && <Loader2 className="size-10 animate-spin" />}

        {/* ---------- not in line yet ---------- */}
        {!inLine && !resuming && (
          !config.queue_enabled ? (
            <div className="glass animate-rise w-full max-w-sm rounded-3xl p-6 text-center">
              <p className="text-2xl font-black">התור סגור כרגע</p>
              <p className="mt-2" style={{ color: "var(--ink)" }}>אפשר לגשת ישר לעמדה ולהצטלם 😊</p>
              <Link href="/album" className="btn btn-ghost mt-5 w-full">לאלבום 📸</Link>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); join(); }} className="glass animate-rise w-full max-w-sm space-y-4 rounded-3xl p-6 text-center">
              {state?.status === "skipped" && (
                <p className="rounded-2xl bg-amber-50 px-4 py-3 font-semibold text-amber-800">התור שלך עבר 😕 אפשר להיכנס שוב</p>
              )}
              <div className="mx-auto flex size-16 items-center justify-center rounded-full" style={{ background: "var(--accent-soft)" }}>
                <Users className="size-8" style={{ color: "var(--accent-deep)" }} />
              </div>
              <p className="text-2xl font-black">נכנסים לתור</p>
              <p className="text-sm" style={{ color: "var(--ink)" }}>כשיגיע התור שלך הטלפון יצלצל, והמסך יהפוך לכפתור הצילום 📲</p>
              <label className="block text-right">
                <span className="mb-1 block text-sm font-bold" style={{ color: "var(--ink)" }}>השם שלך</span>
                <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} required autoComplete="given-name"
                  placeholder="כדי שיראו מי לפני מי"
                  className="w-full rounded-2xl border-2 bg-white px-4 py-3.5 text-center text-lg text-slate-800 outline-none"
                  style={{ borderColor: "var(--accent)" }} />
              </label>
              <button type="submit" disabled={busy || !name.trim()} className="btn btn-accent min-h-16 w-full text-xl">
                {busy ? <Loader2 className="size-6 animate-spin" /> : "כניסה לתור"}
              </button>
              {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
            </form>
          )
        )}

        {/* ---------- waiting ---------- */}
        {inLine && state.status === "waiting" && (
          <div className="animate-rise w-full max-w-sm space-y-5 text-center">
            <p className="text-lg font-bold">היי {state.name} 👋</p>
            {(state.ahead ?? 0) === 0 ? (
              <p className="text-[2.6rem] font-black leading-tight">אתם הבאים! 🎉</p>
            ) : (
              <>
                <p className="text-lg font-semibold" style={{ color: "var(--ink)" }}>לפניך בתור</p>
                <div className="glass mx-auto flex size-44 flex-col items-center justify-center rounded-full">
                  <span key={state.ahead} className="animate-pop text-[5.5rem] font-black leading-none tabular-nums">{state.ahead}</span>
                  <span className="text-base font-bold" style={{ color: "var(--ink)" }}>{state.ahead === 1 ? "אדם אחד" : "אנשים"}</span>
                </div>
              </>
            )}
            {state.current_name && <p style={{ color: "var(--ink)" }}>עכשיו מצטלם/ת: <b>{state.current_name}</b></p>}
            <p className="glass mx-auto flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm" style={{ color: "var(--ink)" }}>
              <Clock className="size-4" /> השאירו את הדף פתוח, נצלצל כשמגיע תורכם
            </p>
            <button onClick={leave} disabled={busy} className="mx-auto flex items-center gap-1.5 text-sm opacity-70">
              <LogOut className="size-4" /> יציאה מהתור
            </button>
          </div>
        )}

        {/* ---------- your turn: the phone IS the shutter ---------- */}
        {inLine && state.status === "active" && (
          <div className="animate-reveal flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 text-center">
            <div>
              <p className="text-[2.4rem] font-black leading-tight">התור שלך! 🎉</p>
              <p className="text-lg" style={{ color: "var(--ink)" }}>עמדו מול האייפד ולחצו כשאתם מוכנים</p>
            </div>

            {layouts.length > 1 && (
              <div className="grid w-full gap-2" style={{ gridTemplateColumns: `repeat(${layouts.length}, minmax(0, 1fr))` }}>
                {layouts.map((l) => {
                  const Icon = LAYOUT_ICON[l];
                  const on = l === chosen;
                  return (
                    <button key={l} onClick={() => setPick(l)} aria-pressed={on}
                      className="flex flex-col items-center gap-1 rounded-2xl px-2 py-3 font-black transition"
                      style={on
                        ? { background: "var(--accent)", color: "#fff", boxShadow: "0 0 0 4px color-mix(in srgb, var(--accent) 35%, transparent)" }
                        : { background: "var(--banner)", color: "var(--ink)", boxShadow: "inset 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent)" }}>
                      <Icon className="size-7" />
                      <span className="text-base leading-tight">{layoutLabel(l)}</span>
                      <span className="text-xs font-semibold opacity-80">{shotCount(l) === 1 ? "צילום אחד" : `${shotCount(l)} צילומים`}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* the giant shutter */}
            <div className="relative my-2">
              <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 8px var(--accent)" }} />
              <span aria-hidden className="animate-ring absolute inset-0 rounded-full [animation-delay:1.3s]" style={{ boxShadow: "0 0 0 8px var(--accent)" }} />
              <button onClick={() => shoot(chosen)} disabled={busy} aria-label="צלמו"
                className="animate-breathe relative flex size-[min(78vw,19rem)] flex-col items-center justify-center gap-2 rounded-full text-white transition active:scale-95 disabled:opacity-70"
                style={{
                  background: "radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--accent) 70%, #fff), var(--accent) 45%, var(--accent-deep))",
                  boxShadow: "0 0 0 10px rgb(255 255 255 / .85), 0 0 0 16px color-mix(in srgb, var(--accent) 45%, transparent), 0 30px 60px -15px rgb(0 0 0 / .5)",
                  textShadow: "0 2px 6px rgb(0 0 0 / .25)",
                }}>
                {busy ? <Loader2 className="size-20 animate-spin" /> : <Camera className="size-24" strokeWidth={2} />}
                <span className="text-[2.8rem] font-black leading-none">צלמו!</span>
              </button>
            </div>

            {secondsLeft !== null && (
              <p className="glass rounded-full px-4 py-1.5 text-sm font-bold tabular-nums" style={{ color: "var(--ink)" }}>
                התור נשמר לך עוד {secondsLeft} שניות
              </p>
            )}
            {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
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
                  {booth?.prompt ?? "מתכוננים…"}
                </p>
                <div className="glass flex size-44 items-center justify-center rounded-full">
                  {booth?.count ? (
                    <span key={`${booth.shot}-${booth.count}`} className="animate-count text-[6.5rem] font-black leading-none tabular-nums" style={{ color: "var(--accent-deep)" }}>
                      {booth.count}
                    </span>
                  ) : (
                    <span className="text-2xl font-black" style={{ color: "var(--accent-deep)" }}>היכונו…</span>
                  )}
                </div>
                <p className="text-base font-semibold" style={{ color: "var(--ink)" }}>הסתכלו על האייפד!</p>
              </>
            ) : (
              <>
                <div className="glass flex size-40 items-center justify-center rounded-full">
                  <Loader2 className="size-14 animate-spin" style={{ color: "var(--accent-deep)" }} />
                </div>
                <p className="text-[2rem] font-black leading-tight">{booth?.phase === "processing" || state.status === "done" ? "מכינים את התמונה…" : "מתחילים! הסתכלו על האייפד 😁"}</p>
                <p className="text-sm" style={{ color: "var(--ink)" }}>התמונה תיפתח כאן אוטומטית ✨</p>
              </>
            )}
          </div>
        )}
      </div>

      <footer className="text-center">
        <Link href="/album" className="text-sm font-semibold underline-offset-4 hover:underline" style={{ color: "var(--ink)" }}>לאלבום של האירוע 📸</Link>
      </footer>

      {/* ---------- the whole line (bottom sheet) ---------- */}
      {showLine && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={() => setShowLine(false)}>
          <div className="animate-rise max-h-[75dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xl font-black">התור לעמדה ({line.length})</p>
              <button onClick={() => setShowLine(false)} aria-label="סגירה" className="rounded-full p-2 hover:bg-slate-100"><X className="size-5" /></button>
            </div>
            <ol className="space-y-1.5">
              {line.map((r, i) => {
                const me = r.id === state?.entry_id;
                return (
                  <li key={r.id} className="flex items-center justify-between rounded-xl px-4 py-2.5"
                    style={{ background: me ? "var(--accent-soft)" : "#f8fafc", fontWeight: me ? 800 : 500 }}>
                    <span>{i + 1}. {r.name}{me && " (את/ה)"}</span>
                    <span className="text-xs text-slate-500">{r.status === "waiting" ? "ממתין/ה" : r.status === "active" ? "התור שלו/ה עכשיו" : "מצטלם/ת 📸"}</span>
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
