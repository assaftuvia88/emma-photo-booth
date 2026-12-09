"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { BookOpen, Images, Link2, Loader2, LogOut, Palette, PersonStanding, Star, Camera, Type, Wand2 } from "lucide-react";
import FiguresTab from "@/components/admin/FiguresTab";
import StarsTab from "@/components/admin/StarsTab";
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

type Tab = "events" | "design" | "texts" | "greenscreen" | "figures" | "stars" | "cover" | "gallery";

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
    <div className="min-h-dvh overflow-x-clip bg-slate-50 text-slate-800">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        {/* row 1: which event + quick links; row 2: the tabs (scroll sideways on narrow screens instead of overflowing) */}
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 pt-2.5 sm:px-4">
          <h1 className="shrink-0 text-lg font-black">🎛️ ניהול</h1>
          <select value={config?.id ?? eventId} onChange={(e) => writeEvent(Number(e.target.value))} aria-label="האירוע שבעריכה"
            className="min-w-0 flex-1 truncate rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm font-bold text-slate-700 sm:max-w-xs sm:flex-none">
            {(events ?? (config ? [config] : [])).map((ev) => (
              <option key={ev.id} value={ev.id}>{THEMES[ev.theme]?.emoji ?? "🎉"} {ev.event_title}{ev.archived ? " (ארכיון)" : ""}</option>
            ))}
          </select>
          <div className="mr-auto flex shrink-0 items-center gap-0.5">
            <Link href={eventPath(config?.slug, "/booth")} target="_blank" aria-label="עמדה" title="עמדה" className="btn px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-100"><Camera className="size-4" /><span className="hidden md:inline">עמדה</span></Link>
            <Link href={eventPath(config?.slug, "/album")} target="_blank" aria-label="אלבום" title="אלבום" className="btn px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-100"><Images className="size-4" /><span className="hidden md:inline">אלבום</span></Link>
            <button onClick={logout} className="btn px-2.5 py-2 text-sm text-slate-500 hover:bg-slate-100" title="יציאה" aria-label="יציאה"><LogOut className="size-4" /></button>
          </div>
        </div>
        <nav className="mx-auto max-w-7xl overflow-x-auto px-3 pb-2.5 pt-2 [scrollbar-width:none] sm:px-4">
          <div className="flex w-max gap-1 rounded-xl bg-slate-100 p-1">
            {([
              ["events", "אירועים ולינקים", Link2],
              ["design", "עיצוב ותבנית", Palette],
              ["texts", "טקסטים", Type],
              ["greenscreen", "רקעים (ירוק / AI)", Wand2],
              ["figures", "דמויות לצילום", PersonStanding],
              ["stars", "תמונה עם כוכב", Star],
              ["cover", "כריכת האלבום", BookOpen],
              ["gallery", "תמונות", Images],
            ] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setTab(k)} aria-label={label} aria-pressed={tab === k}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${tab === k ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}>
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-3 py-4 sm:p-6">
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
        ) : tab === "figures" ? (
          <FiguresTab key={config.id} pin={pin} saved={config} />
        ) : tab === "stars" ? (
          <StarsTab key={config.id} pin={pin} saved={config} />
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
