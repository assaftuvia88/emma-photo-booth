"use client";
import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Camera, Loader2, Wifi, WifiOff } from "lucide-react";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { BoothStatus, EV_STATUS, EV_TRIGGER, REMOTE_CHANNEL, triggerPayload } from "@/lib/remote";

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

  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(REMOTE_CHANNEL, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EV_STATUS }, ({ payload }) => { setStatus(payload as BoothStatus); setLastSeen(Date.now()); })
      .subscribe((s) => setConnected(s === "SUBSCRIBED"));
    chan.current = ch;
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, []);

  const fire = async (layout?: string) => {
    if (!chan.current || !connected) return;
    setPressed(true);
    navigator.vibrate?.(40);
    await chan.current.send({ type: "broadcast", event: EV_TRIGGER, payload: triggerPayload(layout) }).catch(() => {});
    setTimeout(() => setPressed(false), 600);
  };

  const busy = status?.phase === "shooting" || status?.phase === "processing";
  const stale = !lastSeen || now - lastSeen > 60_000;

  return (
    <main className="event-theme flex min-h-dvh flex-col items-center justify-between gap-6 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
      <header>
        <p className="text-sm opacity-60">שלט רחוק לעמדה</p>
        <h1 className="text-2xl font-black">{config?.event_title ?? "…"}</h1>
      </header>

      {!busy && !stale && (status?.layouts?.length ?? 0) > 1 ? (
        <div className="grid w-full max-w-sm gap-3">
          <p className="font-bold">בחרו עיצוב וצלמו:</p>
          {status!.layouts!.map((l) => (
            <button key={l.value} onClick={() => fire(l.value)} disabled={!connected}
              className={`btn btn-accent py-6 text-2xl ${pressed ? "scale-95" : ""}`}
              style={l.value === status?.selected ? { boxShadow: "0 0 0 4px var(--text)" } : undefined}>
              <Camera className="size-7" /> {l.label}
            </button>
          ))}
        </div>
      ) : (
      <button onClick={() => fire()} disabled={!connected || busy}
        className={`btn btn-accent aspect-square w-[min(75vw,22rem)] flex-col rounded-full text-3xl transition ${pressed ? "scale-95" : ""}`}>
        {busy ? <Loader2 className="size-16 animate-spin" /> : <Camera className="size-20" />}
        {busy ? `צילום ${status?.shot ?? ""}/${status?.total ?? ""}` : "צלם! 📸"}
      </button>
      )}

      <div className="space-y-2">
        <p className="text-lg font-bold">
          {status && !stale ? LABELS[status.phase] : "שולח פקודות לעמדה (טרם התקבל סטטוס)"}
        </p>
        <p className="flex items-center justify-center gap-2 text-sm opacity-60">
          {connected ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
          {connected ? "מחובר" : "מתחבר…"}
        </p>
      </div>
    </main>
  );
}
