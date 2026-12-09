"use client";
import { useEffect, useState } from "react";
import { BoothConfig, normalizeConfig } from "./config";
import { supabase, supabaseEnvError } from "./supabase";
import { useEventSlug } from "./event";

/**
 * Loads one event's booth_config row and keeps it live via Supabase Realtime.
 * Without an argument it follows the event of the current /e/<slug>/ route; pass `{ id }` or `{ slug }`
 * elsewhere (admin, guest photo page). `{ id: null }` waits (e.g. until the photo row is known).
 */
export function useBoothConfig(sel?: { id?: number | null; slug?: string | null }): { config: BoothConfig | null; error: string | null } {
  const routeSlug = useEventSlug();
  const slug = sel ? sel.slug ?? null : routeSlug;
  const id = sel?.id ?? null;
  const key = id !== null ? `id:${id}` : slug ? `slug:${slug}` : null;
  const [state, setState] = useState<{ key: string | null; config: BoothConfig | null }>({ key: null, config: null });
  // missing env vars are known up front (they are inlined at build time), so no effect is needed for that case
  const [error, setError] = useState<string | null>(supabaseEnvError);

  useEffect(() => {
    if (supabaseEnvError() || !key) return;
    let alive = true;
    const sb = supabase();
    const [col, val] = key.startsWith("id:") ? ["id", key.slice(3)] : ["slug", key.slice(5)];
    const load = async () => {
      const { data, error } = await sb.from("booth_config").select("*").eq(col, val).maybeSingle();
      if (!alive) return;
      if (error) setError(error.message);
      else if (!data) setError("האירוע לא נמצא");
      else { setError(null); setState({ key, config: normalizeConfig(data) }); }
    };
    load();

    const ch = sb
      .channel(`booth-config-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_config", filter: `${col}=eq.${val}` }, (payload) => {
        if (payload.new && Object.keys(payload.new).length) setState({ key, config: normalizeConfig(payload.new as BoothConfig) });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load(); // catch up after (re)connect
      });

    // iPads drop websockets when asleep — refetch when we come back.
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", load);

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", load);
      sb.removeChannel(ch);
    };
  }, [key]);

  // a config left over from another event is never shown
  return { config: state.key === key ? state.config : null, error };
}

/** All events, newest first (public: names and links only matter here). */
export function useEvents(reloadKey = 0): BoothConfig[] | null {
  const [events, setEvents] = useState<BoothConfig[] | null>(null);
  useEffect(() => {
    if (supabaseEnvError()) return;
    let alive = true;
    supabase().from("booth_config").select("*").order("id", { ascending: true }).then(({ data }) => {
      if (alive && Array.isArray(data)) setEvents((data as BoothConfig[]).map(normalizeConfig));
    });
    return () => { alive = false; };
  }, [reloadKey]);
  return events;
}

/** Applies event font + palette as CSS variables on <body>. */
function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** First candidate with WCAG contrast ≥ 4.5 against bg (else the best one). */
export function readableOn(bg: string, candidates: string[]) {
  const ok = candidates.find((c) => /^#[0-9a-f]{6}$/i.test(c) && contrast(c, bg) >= 4.5);
  return ok ?? candidates.reduce((best, c) => (contrast(c, bg) > contrast(best, bg) ? c : best));
}

export function useThemeVars(config: BoothConfig | null) {
  useEffect(() => {
    if (!config) return;
    const s = document.body.style;
    s.setProperty("--bg", config.bg_color);
    s.setProperty("--accent", config.accent_color);
    s.setProperty("--banner", config.banner_bg_color);
    s.setProperty("--text", config.text_color);
    // text_color is designed for the banner; on pages it sits on bg_color. Keep it only if it is legible there.
    const pageText = readableOn(config.bg_color, [config.text_color, config.banner_bg_color, "#FFFFFF", "#1C1917"]);
    s.setProperty("--page-text", pageText);
    s.setProperty("--ink-base", pageText === config.text_color ? "#1c1917" : pageText);
    s.setProperty("--font", `"${config.font_family}"`);
    // branding: the uploaded logo becomes the tab / home-screen icon
    if (config.logo_image_url) {
      for (const rel of ["icon", "apple-touch-icon"]) {
        let l = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"][data-brand]`);
        if (!l) { l = document.createElement("link"); l.rel = rel; l.dataset.brand = "1"; document.head.appendChild(l); }
        l.href = config.logo_image_url;
      }
    }
  }, [config]);
}
