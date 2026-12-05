"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Camera, Clock, GalleryVertical, Image as ImageIcon, LayoutGrid, Loader2, LogOut, SquareUser, Users } from "lucide-react";
import { LayoutMode, layoutLabel, shotCount } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { beep, unlockAudio } from "@/lib/beep";
import { BoothStatus, EV_STATUS, REMOTE_CHANNEL } from "@/lib/remote";
import { claimTurn, fetchQueueStatus, joinQueue, leaveQueue, QueueState, saveToken, useQueueToken } from "@/lib/queue";

const LAYOUT_ICON: Record<LayoutMode, LucideIcon> = {
  single: ImageIcon, polaroid: SquareUser, strip_3: GalleryVertical, collage_2x2: LayoutGrid,
};
const POLL_MS = 2500;

/** Guest phone: join the line → see your place → your phone becomes the shutter → your photo opens. */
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
  const lastStatus = useRef<string | null>(null);

  // poll our place in line (+ refresh instantly on any queue change over Realtime)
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

  // live booth progress while we are being photographed ("צילום 2 מתוך 4")
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(REMOTE_CHANNEL, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_STATUS }, ({ payload }) => setBooth(payload as BoothStatus))
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, []);

  // a 1-second clock for the turn countdown
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // reactions to status changes: buzz when it's our turn, open the photo when it's done
  const status = state?.status;
  useEffect(() => {
    if (!status || status === lastStatus.current) return;
    const prev = lastStatus.current;
    lastStatus.current = status;
    if (status === "active" && prev !== null) {
      navigator.vibrate?.([200, 100, 200, 100, 400]);
      beep(880, 180); setTimeout(() => beep(1320, 260), 220);
    }
  }, [status]);
  useEffect(() => {
    if (state?.status === "done" && state.session_id) {
      saveToken(null);
      router.replace(`/p/${state.session_id}`);
    }
  }, [state?.status, state?.session_id, router]);

  const join = async () => {
    unlockAudio(); // a tap → lets us beep later when the turn arrives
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
    navigator.vibrate?.(60);
    setBusy(true); setErr(null);
    try {
      await claimTurn(token, layout);
      setState((s) => (s ? { ...s, status: "shooting" } : s));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const rejoin = () => { saveToken(null); setState(null); };

  if (!config || token === undefined) {
    return <main className="event-theme flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin" /></main>;
  }

  const secondsLeft = state?.turn_expires_at && now
    ? Math.max(0, Math.ceil((new Date(state.turn_expires_at).getTime() - (now + clockSkew)) / 1000)) : null;
  const layouts = config.enabled_layouts;
  const inLine = token && state && (state.status === "waiting" || state.status === "active" || state.status === "shooting" || state.status === "done");

  return (
    <main className="event-theme event-glow flex min-h-dvh flex-col pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <header className="px-5 pb-2 pt-[max(1.25rem,env(safe-area-inset-top))] text-center">
        <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>תור לעמדת הצילום 📸</p>
        <h1 className="text-[1.9rem] font-black leading-tight">{config.event_title}</h1>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5">
        {token && !state && !err && <Loader2 className="size-10 animate-spin" />}

        {/* ---------- not in line yet ---------- */}
        {!inLine && !(token && !state && !err) && (
          !config.queue_enabled ? (
            <div className="glass animate-rise w-full max-w-sm rounded-3xl p-6 text-center">
              <p className="text-2xl font-black">התור סגור כרגע</p>
              <p className="mt-2" style={{ color: "var(--ink)" }}>אפשר לגשת ישר לעמדה ולהצטלם 😊</p>
              <Link href="/album" className="btn btn-ghost mt-5 w-full">לאלבום 📸</Link>
            </div>
          ) : (
            <div className="glass animate-rise w-full max-w-sm space-y-4 rounded-3xl p-6 text-center">
              {state?.status === "skipped" && (
                <p className="rounded-2xl bg-amber-50 px-4 py-3 font-semibold text-amber-800">התור שלך עבר 😕 אפשר להיכנס שוב</p>
              )}
              <div className="mx-auto flex size-16 items-center justify-center rounded-full" style={{ background: "var(--accent-soft)" }}>
                <Users className="size-8" style={{ color: "var(--accent-deep)" }} />
              </div>
              <p className="text-2xl font-black">נכנסים לתור</p>
              <p className="text-sm" style={{ color: "var(--ink)" }}>כשיגיע התור שלך, הטלפון יהפוך לכפתור שמצלם 📲</p>
              <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="איך קוראים לך? (לא חובה)"
                className="w-full rounded-2xl border-2 bg-white px-4 py-3.5 text-center text-lg text-slate-800 outline-none"
                style={{ borderColor: "var(--accent)" }} onKeyDown={(e) => e.key === "Enter" && join()} />
              <button onClick={join} disabled={busy} className="btn btn-accent min-h-16 w-full text-xl">
                {busy ? <Loader2 className="size-6 animate-spin" /> : "כניסה לתור"}
              </button>
              {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
            </div>
          )
        )}

        {/* ---------- waiting ---------- */}
        {inLine && state.status === "waiting" && (
          <div className="animate-rise w-full max-w-sm space-y-5 text-center">
            {(state.ahead ?? 0) === 0 ? (
              <>
                <p className="text-[2.6rem] font-black leading-tight">את/ה הבאים! 🎉</p>
                <p className="text-lg" style={{ color: "var(--ink)" }}>{state.current_name ? `עכשיו מצטלם/ת: ${state.current_name}` : "עוד רגע התור שלך"}</p>
              </>
            ) : (
              <>
                <p className="text-lg font-semibold" style={{ color: "var(--ink)" }}>לפניך בתור</p>
                <div className="glass mx-auto flex size-44 flex-col items-center justify-center rounded-full">
                  <span key={state.ahead} className="animate-pop text-[5.5rem] font-black leading-none tabular-nums">{state.ahead}</span>
                  <span className="text-base font-bold" style={{ color: "var(--ink)" }}>{state.ahead === 1 ? "אדם אחד" : "אנשים"}</span>
                </div>
                {state.current_name && <p style={{ color: "var(--ink)" }}>עכשיו מצטלם/ת: <b>{state.current_name}</b></p>}
              </>
            )}
            <p className="glass mx-auto flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm" style={{ color: "var(--ink)" }}>
              <Clock className="size-4" /> השאירו את הדף פתוח, נודיע לכם כשמגיע תורכם
            </p>
            <button onClick={leave} disabled={busy} className="mx-auto flex items-center gap-1.5 text-sm opacity-70">
              <LogOut className="size-4" /> יציאה מהתור
            </button>
          </div>
        )}

        {/* ---------- your turn: the phone IS the shutter ---------- */}
        {inLine && state.status === "active" && (
          <div className="animate-reveal flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="text-[2.3rem] font-black leading-tight">התור שלך! 🎉</p>
            <p className="text-lg" style={{ color: "var(--ink)" }}>עמדו מול האייפד ולחצו כשאתם מוכנים</p>
            {layouts.length > 1 ? (
              <div className="grid w-full gap-3">
                {layouts.map((l) => {
                  const Icon = LAYOUT_ICON[l];
                  return (
                    <button key={l} onClick={() => shoot(l)} disabled={busy}
                      className="btn btn-accent min-h-24 w-full justify-between rounded-3xl px-6 text-2xl">
                      <span className="flex items-center gap-3"><Icon className="size-8" /> {layoutLabel(l)}</span>
                      <span className="text-base font-semibold opacity-90">{shotCount(l) === 1 ? "צילום אחד" : `${shotCount(l)} צילומים`}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="relative my-2">
                <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 6px var(--accent)" }} />
                <button onClick={() => shoot()} disabled={busy} aria-label="צלמו"
                  className="btn btn-accent animate-breathe relative size-[min(70vw,17rem)] flex-col rounded-full text-[2.2rem]">
                  {busy ? <Loader2 className="size-14 animate-spin" /> : <Camera className="size-20" strokeWidth={2} />}
                  צלמו!
                </button>
              </div>
            )}
            {secondsLeft !== null && (
              <p className="glass rounded-full px-4 py-1.5 text-sm font-semibold tabular-nums" style={{ color: "var(--ink)" }}>
                התור נשמר לך עוד {secondsLeft} שניות
              </p>
            )}
            {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
          </div>
        )}

        {/* ---------- being photographed ---------- */}
        {inLine && (state.status === "shooting" || state.status === "done") && (
          <div className="animate-rise w-full max-w-sm space-y-4 text-center">
            <div className="glass mx-auto flex size-40 items-center justify-center rounded-full">
              {booth?.phase === "processing" || state.status === "done"
                ? <Loader2 className="size-14 animate-spin" style={{ color: "var(--accent-deep)" }} />
                : <span className="text-[4.5rem]">😁</span>}
            </div>
            <p className="text-[2rem] font-black leading-tight">
              {booth?.phase === "processing" || state.status === "done" ? "מכינים את התמונה…" : "מצטלמים! הסתכלו על האייפד"}
            </p>
            {booth?.phase === "shooting" && booth.total ? (
              <p className="text-lg font-semibold" style={{ color: "var(--ink)" }}>צילום {booth.shot} מתוך {booth.total}</p>
            ) : null}
            <p className="text-sm" style={{ color: "var(--ink)" }}>התמונה תיפתח כאן אוטומטית ✨</p>
          </div>
        )}

        {inLine && state.status === "done" && !state.session_id && (
          <button onClick={rejoin} className="btn btn-ghost">חזרה</button>
        )}
      </div>

      <footer className="text-center">
        <Link href="/album" className="text-sm font-semibold underline-offset-4 hover:underline" style={{ color: "var(--ink)" }}>לאלבום של האירוע 📸</Link>
      </footer>
    </main>
  );
}
