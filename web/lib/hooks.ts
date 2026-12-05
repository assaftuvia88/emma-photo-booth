"use client";
import { useEffect, useState } from "react";
import { BoothConfig, normalizeConfig } from "./config";
import { supabase, supabaseEnvError } from "./supabase";

/** Loads booth_config (id=1) and keeps it live via Supabase Realtime. */
export function useBoothConfig(): { config: BoothConfig | null; error: string | null } {
  const [config, setConfig] = useState<BoothConfig | null>(null);
  // missing env vars are known up front (they are inlined at build time), so no effect is needed for that case
  const [error, setError] = useState<string | null>(supabaseEnvError);

  useEffect(() => {
    if (supabaseEnvError()) return;
    let alive = true;
    const sb = supabase();
    const load = async () => {
      const { data, error } = await sb.from("booth_config").select("*").eq("id", 1).single();
      if (!alive) return;
      if (error) setError(error.message);
      else { setError(null); setConfig(normalizeConfig(data)); }
    };
    load();

    const ch = sb
      .channel(`booth-config-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "booth_config" }, (payload) => {
        if (payload.new && Object.keys(payload.new).length) setConfig(normalizeConfig(payload.new as BoothConfig));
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
  }, []);

  return { config, error };
}

/** Applies event font + palette as CSS variables on <body>. */
export function useThemeVars(config: BoothConfig | null) {
  useEffect(() => {
    if (!config) return;
    const s = document.body.style;
    s.setProperty("--bg", config.bg_color);
    s.setProperty("--accent", config.accent_color);
    s.setProperty("--banner", config.banner_bg_color);
    s.setProperty("--text", config.text_color);
    s.setProperty("--font", `"${config.font_family}"`);
  }, [config]);
}
