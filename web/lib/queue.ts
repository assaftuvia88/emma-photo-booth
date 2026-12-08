"use client";
/**
 * Camera queue client. The line itself is decided by SECURITY DEFINER functions in Postgres
 * (supabase/schema.sql §6); a guest proves who they are with a secret token kept in localStorage.
 */
import { useSyncExternalStore } from "react";
import { isLayout, LayoutMode } from "./config";
import { supabase } from "./supabase";

export type QueueStatus = "waiting" | "active" | "shooting" | "done" | "skipped" | "left" | "unknown";

export interface QueueState {
  entry_id?: string;
  status: QueueStatus;
  name?: string;
  ahead?: number;
  turn_expires_at?: string | null;
  session_id?: string | null;
  current_name?: string | null;
  server_now?: string;
  layout_mode?: string | null;
  backdrop_id?: string | null;
  pending_message?: string | null;
}

/** Row of public.booth_queue as the booth sees it over Realtime. */
export interface QueueRow {
  id: string;
  name: string;
  status: QueueStatus;
  layout_mode: LayoutMode | null;
  session_id: string | null;
  created_at: string;
  activated_at: string | null;
  turn_expires_at: string | null;
  shooting_started_at: string | null;
  backdrop_id: string | null;
  /** Never delivered by select/Realtime (column is private in Postgres); use fetchShootingMessage(). Kept for compatibility. */
  pending_message?: string | null;
}

/** Exactly the columns anon may SELECT (schema.sql column grants). pending_message is private: a guest's blessing draft. */
export const QUEUE_COLUMNS = "id,name,status,layout_mode,session_id,created_at,activated_at,turn_expires_at,shooting_started_at,backdrop_id";

const TOKEN_KEY = "booth_queue_token";

/* The guest's token lives in localStorage (survives a refresh or a locked phone). It is read as an
   external store so the server render and the first client render agree (undefined = not known yet). */
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
function loadToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function saveToken(t: string | null) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export function useQueueToken(): string | null | undefined {
  return useSyncExternalStore<string | null | undefined>(subscribe, loadToken, () => undefined);
}

const HEBREW_ERRORS: Record<string, string> = {
  queue_closed: "התור סגור כרגע. אפשר לגשת ישר לעמדה 📸",
  queue_full: "התור מלא כרגע, נסו שוב בעוד כמה דקות",
  not_your_turn: "זה עוד לא התור שלך",
  name_required: "כתבו שם כדי שיראו מי בתור",
};
function hebrew(e: { message?: string } | null): string {
  const m = e?.message ?? "";
  const key = Object.keys(HEBREW_ERRORS).find((k) => m.includes(k));
  return key ? HEBREW_ERRORS[key] : "אין חיבור כרגע, נסו שוב";
}

export async function joinQueue(name: string, layout?: LayoutMode | null, backdrop?: string | null): Promise<{ token: string; entry_id: string }> {
  const { data, error } = await supabase().rpc("queue_join", { p_name: name.slice(0, 40), p_layout: layout ?? null, p_backdrop: backdrop ?? null });
  if (error || !data) throw new Error(hebrew(error));
  const d = data as { token: string; entry_id: string };
  saveToken(d.token);
  return d;
}

export async function fetchQueueStatus(token: string): Promise<QueueState> {
  const { data, error } = await supabase().rpc("queue_status", { p_token: token });
  if (error || !data) throw new Error(hebrew(error));
  return data as QueueState;
}

/** Change design / backdrop, or save the blessing written while waiting (undefined fields stay as they are). */
export async function updateQueue(token: string, patch: { layout?: LayoutMode; backdrop?: string; message?: string }) {
  const { error } = await supabase().rpc("queue_update", {
    p_token: token, p_layout: patch.layout ?? null, p_backdrop: patch.backdrop ?? null, p_message: patch.message ?? null,
  });
  if (error) throw new Error(hebrew(error));
}

export async function leaveQueue(token: string) {
  await supabase().rpc("queue_leave", { p_token: token });
  saveToken(null);
}

/** The guest presses the shutter on their phone. */
export async function claimTurn(token: string, layout?: LayoutMode): Promise<{ entry_id: string; layout: LayoutMode }> {
  const { data, error } = await supabase().rpc("queue_claim", { p_token: token, p_layout: layout ?? null });
  if (error || !data) throw new Error(hebrew(error));
  const d = data as { entry_id: string; layout: string };
  return { entry_id: d.entry_id, layout: isLayout(d.layout) ? d.layout : "collage_2x2" };
}

/** Booth: link the saved session to the queue turn, so the guest's phone opens it. */
export async function finishTurn(entryId: string, sessionId: string) {
  await supabase().rpc("queue_finish", { p_entry: entryId, p_session: sessionId });
}

/** Booth: the blessing the guest of this turn wrote while waiting. Only readable while the turn is shooting. */
export async function fetchShootingMessage(entryId: string): Promise<string | null> {
  const { data, error } = await supabase().rpc("queue_shooting_message", { p_entry: entryId });
  if (error) return null;
  return typeof data === "string" && data ? data : null;
}

/** Booth heartbeat: advances the line (expired turns, next guest). */
export async function tickQueue() {
  await supabase().rpc("queue_tick");
}
