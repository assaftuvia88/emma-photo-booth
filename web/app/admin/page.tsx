"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { BookOpen, Images, Link2, Loader2, LogOut, Palette, Camera, Type, Wand2 } from "lucide-react";
import PinGate from "@/components/PinGate";
import DesignTab from "@/components/admin/DesignTab";
import GalleryTab from "@/components/admin/GalleryTab";
import CoverTab from "@/components/admin/CoverTab";
import GreenScreenTab from "@/components/admin/GreenScreenTab";
import TextsTab from "@/components/admin/TextsTab";
import EventsTab from "@/components/admin/EventsTab";
import { useBoothConfig, useEvents } from "@/lib/hooks";
import { eventPath } from "@/lib/eventPaths";
import { THEMES } from "@/lib/themes";

type Tab = "events" | "design" | "texts" | "greenscreen" | "cover" | "gallery";

/* the event open in the admin is remembered on this device */
const EV_KEY = "booth_admin_event";
const evListeners = new Set<() => void>();
const readEvent = () => { try { return Number(localStorage.getItem(EV_KEY)) || 1; } catch { return 1; } };
const writeEvent = (id: number) => { try { localStorage.setItem(EV_KEY, String(id)); } catch { /* private mode */ } evListeners.forEach((l) => l()); };
const subscribeEvent = (cb: () => void) => { evListeners.add(cb); return () => { evListeners.delete(cb); }; };

function Dashboard({ pin, logout }: { pin: string; logout: () => void }) {
  const [tab, setTab] = useState<Tab>("design");
  const eventId = useSyncExternalStore(subscribeEvent, readEvent, () => 1);
  const [reload, setReload] = useState(0);
  const events = useEvents(reload);
  // an event that no longer exists falls back to the first one
  const known = !events || events.some((e) => e.id === eventId);
  const { config, error } = useBoothConfig({ id: known ? eventId : 1 });

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-800">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <h1 className="text-lg font-black">🎛️ ניהול</h1>
          <select value={config?.id ?? eventId} onChange={(e) => writeEvent(Number(e.target.value))} aria-label="האירוע שבעריכה"
            className="max-w-[12rem] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-700">
            {(events ?? (config ? [config] : [])).map((ev) => (
              <option key={ev.id} value={ev.id}>{THEMES[ev.theme]?.emoji ?? "🎉"} {ev.event_title}{ev.archived ? " (ארכיון)" : ""}</option>
            ))}
          </select>
          <nav className="mr-4 flex gap-1 rounded-xl bg-slate-100 p-1">
            {([
              ["events", "אירועים ולינקים", Link2],
              ["design", "עיצוב ותבנית", Palette],
              ["texts", "טקסטים", Type],
              ["greenscreen", "מסך ירוק ורקעים", Wand2],
              ["cover", "כריכת האלבום", BookOpen],
              ["gallery", "ניהול תמונות ואלבום", Images],
            ] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setTab(k)} aria-label={label} aria-pressed={tab === k}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${tab === k ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}>
                <Icon className="size-4" /> <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </nav>
          <div className="mr-auto flex items-center gap-1">
            <Link href={eventPath(config?.slug, "/booth")} target="_blank" aria-label="עמדה" className="btn px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"><Camera className="size-4" /><span className="hidden md:inline">עמדה</span></Link>
            <Link href={eventPath(config?.slug, "/album")} target="_blank" aria-label="אלבום" className="btn px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"><Images className="size-4" /><span className="hidden md:inline">אלבום</span></Link>
            <button onClick={logout} className="btn px-3 py-2 text-sm text-slate-500 hover:bg-slate-100" title="יציאה" aria-label="יציאה"><LogOut className="size-4" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        {error && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">שגיאת חיבור ל-Supabase: {error}</p>}
        {!config ? (
          <div className="flex justify-center py-24"><Loader2 className="size-8 animate-spin text-violet-500" /></div>
        ) : tab === "events" ? (
          <EventsTab pin={pin} current={config} events={events ?? [config]} onSwitch={writeEvent}
            onChanged={(id) => { setReload((r) => r + 1); if (id) writeEvent(id); }} />
        ) : tab === "gallery" ? (
          <GalleryTab key={config.id} pin={pin} eventId={config.id} slug={config.slug} />
        ) : tab === "design" ? (
          <DesignTab key={config.id} pin={pin} saved={config} />
        ) : tab === "texts" ? (
          <TextsTab key={config.id} pin={pin} saved={config} />
        ) : tab === "greenscreen" ? (
          <GreenScreenTab key={config.id} pin={pin} saved={config} />
        ) : (
          <CoverTab key={config.id} pin={pin} saved={config} />
        )}
      </main>
    </div>
  );
}

export default function AdminPage() {
  return <PinGate>{(pin, logout) => <Dashboard pin={pin} logout={logout} />}</PinGate>;
}
