"use client";
import { useState, useSyncExternalStore } from "react";
import { Lock, Loader2 } from "lucide-react";

const KEY = "booth_admin_pin";

/* The PIN lives in sessionStorage; read it as an external store so the server render (no storage)
   and the first client render agree, and the stored PIN is picked up right after hydration. */
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const readPin = () => sessionStorage.getItem(KEY);
const serverPin = () => undefined; // "not known yet" → render nothing until hydrated
const writePin = (v: string | null) => {
  if (v === null) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, v);
  listeners.forEach((l) => l());
};

export default function PinGate({ children }: { children: (pin: string, logout: () => void) => React.ReactNode }) {
  const pin = useSyncExternalStore<string | null | undefined>(subscribe, readPin, serverPin);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/admin/verify", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin: input }),
      });
      const d = await r.json();
      if (r.ok && d.ok) writePin(input);
      else { setErr(d.error ?? "קוד שגוי"); setInput(""); }
    } catch { setErr("אין חיבור לשרת"); }
    finally { setBusy(false); }
  };

  const logout = () => { writePin(null); setInput(""); };

  if (pin === undefined) return null;
  if (pin) return <>{children(pin, logout)}</>;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gradient-to-br from-violet-100 via-pink-50 to-amber-50 p-6">
      <form onSubmit={submit} className="w-full max-w-xs rounded-3xl bg-white p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-violet-100">
          <Lock className="size-7 text-violet-600" />
        </div>
        <h1 className="mb-1 text-xl font-bold text-slate-800">כניסת מנהל</h1>
        <p className="mb-6 text-sm text-slate-500">הזינו את קוד ה-PIN של האירוע</p>
        <input
          autoFocus
          inputMode="numeric"
          type="password"
          value={input}
          onChange={(e) => setInput(e.target.value.replace(/\D/g, "").slice(0, 12))}
          className="mb-3 w-full rounded-xl border-2 border-slate-200 py-3 text-center text-3xl tracking-[0.5em] outline-none focus:border-violet-500"
          dir="ltr"
          placeholder="••••"
        />
        {err && <p className="mb-3 text-sm font-medium text-rose-600">{err}</p>}
        <button disabled={busy || input.length < 4} className="btn w-full bg-violet-600 text-white">
          {busy ? <Loader2 className="size-5 animate-spin" /> : "כניסה"}
        </button>
      </form>
    </div>
  );
}
