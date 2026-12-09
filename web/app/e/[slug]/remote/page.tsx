"use client";
import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Camera, Loader2, Wifi, WifiOff } from "lucide-react";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { BoothStatus, EV_STATUS, EV_TRIGGER, remoteChannel, triggerPayload } from "@/lib/remote";

const LABELS: Record<BoothStatus["phase"], string> = {
  setup: "העמדה ממתינה להפעלה במגע על ה-iPad",
  ready: "מוכן לצילום ✨",
  shooting: "מצלם…",
  processing: "מכין את התמונה…",
  done: "התמונה מוכנה — לחיצה מתחילה סשן חדש",
};

/** Smartphone backup remote: sends `trigger-shot` over Supabase Realtime Broadcast. */
export default function RemotePage() {
  const { config } = useBoothConfig();
  useThemeVars(config);
  const chan = useRef<RealtimeChannel | null>(null);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<BoothStatus | null>(null);
  const [lastSeen, setLastSeen] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const eventId = config?.id ?? null;
  useEffect(() => {
    if (!eventId) return;
    const sb = supabase();
    const ch = sb.channel(remoteChannel(eventId), { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_STATUS }, ({ payload }) => { setStatus(payload as BoothStatus); setLastSeen(Date.now()); })
      .subscribe((s) => setConnected(s === "SUBSCRIBED"));
    chan.current = ch;
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, [eventId]);

  const fire = async (layout?: string) => {
    if (!chan.current || !connected) return;
    setPressed(true);
    navigator.vibrate?.(40);
    await chan.current.send({ type: "broadcast", event: EV_TRIGGER, payload: triggerPayload(layout) }).catch(() => {});
    setTimeout(() => setPressed(false), 600);
  };

  const busy = status?.phase === "shooting" || status?.phase === "processing";
  const stale = !lastSeen || now - lastSeen > 60_000;

  const live = !!status && !stale;
  const dot = !connected ? "bg-slate-400" : !live ? "bg-amber-400" : busy ? "bg-sky-500" : "bg-emerald-500";

  return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-between gap-6 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-center">
      <header className="space-y-1">
        <p className="text-sm font-bold" style={{ color: "var(--ink)", opacity: .7 }}>שלט רחוק לעמדה</p>
        <h1 className="text-[1.75rem] font-black leading-tight" style={{ color: "var(--page-text, var(--text))" }}>{config?.event_title ?? "…"}</h1>
      </header>

      {!busy && !stale && (status?.layouts?.length ?? 0) > 1 ? (
        <div className="grid w-full max-w-sm gap-3">
          <p className="text-lg font-black" style={{ color: "var(--ink)" }}>בחרו עיצוב וצלמו:</p>
          {status!.layouts!.map((l) => (
            <button key={l.value} onClick={() => fire(l.value)} disabled={!connected}
              className={`btn btn-accent min-h-20 text-2xl ${pressed ? "scale-95" : ""}`}
              style={l.value === status?.selected ? { boxShadow: "0 0 0 4px var(--banner), 0 0 0 7px var(--accent)" } : undefined}>
              <Camera className="size-7" /> {l.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="relative">
          {connected && !busy && <span aria-hidden className="animate-ring absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 6px var(--accent)" }} />}
          <button onClick={() => fire()} disabled={!connected || busy}
            className={`btn btn-accent relative aspect-square w-[min(72vw,20rem)] flex-col gap-3 rounded-full text-4xl transition ${pressed ? "scale-95" : ""}`}>
            {busy ? <Loader2 className="size-16 animate-spin" /> : <Camera className="size-20" strokeWidth={1.75} />}
            {busy ? <span>צילום <span dir="ltr">{`${status?.shot ?? ""}/${status?.total ?? ""}`}</span></span> : "צלם! 📸"}
          </button>
        </div>
      )}

      <div className="w-full max-w-sm space-y-2 rounded-3xl p-4" style={{ background: "color-mix(in srgb, var(--banner) 85%, transparent)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent)" }}>
        <p className="flex items-center justify-center gap-2 text-lg font-bold" style={{ color: "var(--ink)" }}>
          <span className={`size-2.5 shrink-0 rounded-full ${dot}`} />
          {live ? LABELS[status.phase] : "שולח פקודות לעמדה (טרם התקבל סטטוס)"}
        </p>
        <p className="flex items-center justify-center gap-2 text-sm" style={{ color: "var(--ink)", opacity: .7 }}>
          {connected ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
          {connected ? "מחובר" : "מתחבר…"}
        </p>
      </div>
    </main>
  );
}
