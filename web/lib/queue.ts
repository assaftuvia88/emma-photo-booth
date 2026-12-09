"use client";
/**
 * Camera queue client. The line itself is decided by SECURITY DEFINER functions in Postgres
 * (supabase/schema.sql §6); a guest proves who they are with a secret token kept in localStorage.
 */
import { DEFAULT_EVENT_SLUG } from "./eventPaths";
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
  figure_id?: string | null;
  star_id?: string | null;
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
  figure_id?: string | null;
  star_id?: string | null;
  /** Never delivered by select/Realtime (column is private in Postgres); use fetchShootingMessage(). Kept for compatibility. */
  pending_message?: string | null;
}

/** Exactly the columns anon may SELECT (schema.sql column grants). pending_message is private: a guest's blessing draft. */
export const QUEUE_COLUMNS = "id,name,status,layout_mode,session_id,created_at,activated_at,turn_expires_at,shooting_started_at,backdrop_id,figure_id,star_id";

const TOKEN_KEY = "booth_queue_token";

/* The guest's token lives in localStorage (survives a refresh or a locked phone). It is read as an
   external store so the server render and the first client render agree (undefined = not known yet). */
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
/** one place in line per event (the first event keeps the original key, so guests already in line stay there) */
const tokenKey = (slug: string) => (slug === DEFAULT_EVENT_SLUG ? TOKEN_KEY : `${TOKEN_KEY}:${slug}`);
function loadToken(slug: string): string | null {
  try { return localStorage.getItem(tokenKey(slug)); } catch { return null; }
}
export function saveToken(slug: string, t: string | null) {
  try { if (t) localStorage.setItem(tokenKey(slug), t); else localStorage.removeItem(tokenKey(slug)); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export function useQueueToken(slug: string): string | null | undefined {
  return useSyncExternalStore<string | null | undefined>(subscribe, () => loadToken(slug), () => undefined);
}

const HEBREW_ERRORS: Record<string, string> = {
  queue_closed: "התור סגור כרגע. אפשר לגשת ישר לעמדה 📸",
  queue_full: "התור מלא כרגע, נסו שוב בעוד כמה דקות",
  not_your_turn: "זה עוד לא התור שלך",
  name_required: "כתבו שם כדי שיראו מי בתור",
  too_many_misses: "יותר מדי ניסיונות שגויים — התור עבר לבא בתור. אפשר להצטרף שוב 🙏",
};
function hebrew(e: { message?: string } | null): string {
  const m = e?.message ?? "";
  const key = Object.keys(HEBREW_ERRORS).find((k) => m.includes(k));
  return key ? HEBREW_ERRORS[key] : "אין חיבור כרגע, נסו שוב";
}

export async function joinQueue(event: { id: number; slug: string }, name: string, layout?: LayoutMode | null, backdrop?: string | null): Promise<{ token: string; entry_id: string }> {
  const { data, error } = await supabase().rpc("queue_join", { p_event: event.id, p_name: name.slice(0, 40), p_layout: layout ?? null, p_backdrop: backdrop ?? null });
  if (error || !data) throw new Error(hebrew(error));
  const d = data as { token: string; entry_id: string };
  saveToken(event.slug, d.token);
  return d;
}

export async function fetchQueueStatus(token: string): Promise<QueueState> {
  const { data, error } = await supabase().rpc("queue_status", { p_token: token });
  if (error || !data) throw new Error(hebrew(error));
  return data as QueueState;
}

/** Change design / backdrop, or save the blessing written while waiting (undefined fields stay as they are). */
/** The guest's cardboard figure ("" = none). */
export async function setQueueFigure(token: string, figure: string) {
  const { error } = await supabase().rpc("queue_set_figure", { p_token: token, p_figure: figure });
  if (error) throw new Error(hebrew(error));
}

/** The guest's star template (for the "star" photo type). */
export async function setQueueStar(token: string, star: string) {
  const { error } = await supabase().rpc("queue_set_star", { p_token: token, p_star: star });
  if (error) throw new Error(hebrew(error));
}

export async function updateQueue(token: string, patch: { layout?: LayoutMode; backdrop?: string; message?: string }) {
  const { error } = await supabase().rpc("queue_update", {
    p_token: token, p_layout: patch.layout ?? null, p_backdrop: patch.backdrop ?? null, p_message: patch.message ?? null,
  });
  if (error) throw new Error(hebrew(error));
}

export async function leaveQueue(slug: string, token: string) {
  await supabase().rpc("queue_leave", { p_token: token });
  saveToken(slug, null);
}

/** The pictures of the "be at the booth" check (index = turn_code). */
export const TURN_PICS = ["🦁", "🐘", "🎈", "🤡", "🎪", "🍿", "⭐", "🐵"] as const;

/** Wrong picture chosen on the phone; `reshuffled` = the tablet now shows a new picture. */
export class WrongPicture extends Error {
  constructor(public reshuffled: boolean) { super("wrong_code"); }
}

/** The guest presses the shutter on their phone (with the picture they saw on the tablet, if required). */
export async function claimTurn(token: string, layout?: LayoutMode, choice?: number | null): Promise<{ entry_id: string; layout: LayoutMode }> {
  const { data, error } = await supabase().rpc("queue_claim", { p_token: token, p_layout: layout ?? null, p_choice: choice ?? null });
  if (error || !data) throw new Error(hebrew(error));
  const w = data as { error?: string; reshuffled?: boolean };
  if (w.error === "wrong_code") throw new WrongPicture(!!w.reshuffled);
  if (w.error === "not_checked_in") throw new Error("קודם לחצו במסך הגדול על הציור שמופיע לכם 👀");
  if (w.error) throw new Error(hebrew({ message: w.error })); // too_many_misses: the turn was forfeited
  const d = data as { entry_id: string; layout: string };
  return { entry_id: d.entry_id, layout: isLayout(d.layout) ? d.layout : "collage_2x2" };
}

/** Phone: the picture to look for on our turn, and whether the tablet already checked us in (null = no check). */
export async function fetchTurnPic(token: string): Promise<{ pic: number; checked_in: boolean } | null> {
  const { data, error } = await supabase().rpc("queue_turn_pic", { p_token: token });
  const d = data as { pic?: unknown; checked_in?: unknown } | null;
  if (error || !d || typeof d.pic !== "number") return null;
  return { pic: d.pic, checked_in: d.checked_in === true };
}

/** Tablet: the 2 pictures to offer for the active turn (null = no check). */
export async function fetchCheckinOptions(entryId: string): Promise<{ options: number[]; checked_in: boolean } | null> {
  const { data, error } = await supabase().rpc("queue_checkin_options", { p_entry: entryId });
  const d = data as { options?: unknown; checked_in?: unknown } | null;
  if (error || !d || !Array.isArray(d.options)) return null;
  return { options: (d.options as unknown[]).filter((n): n is number => typeof n === "number"), checked_in: d.checked_in === true };
}

/** Tablet: the guest tapped a picture. */
export async function checkIn(entryId: string, choice: number): Promise<"ok" | "wrong" | "forfeit" | "inactive"> {
  const { data, error } = await supabase().rpc("queue_checkin", { p_entry: entryId, p_choice: choice });
  if (error) throw new Error(error.message);
  const e = (data as { error?: string } | null)?.error;
  return !e ? "ok" : e === "wrong_code" ? "wrong" : e === "too_many_misses" ? "forfeit" : "inactive";
}

/** Phone: the 4 pictures to choose from on our turn (null = no check needed). */
export async function fetchTurnChoices(token: string): Promise<number[] | null> {
  const { data, error } = await supabase().rpc("queue_turn_choices", { p_token: token });
  if (error || !Array.isArray(data) || !data.length) return null;
  return (data as number[]).filter((n) => Number.isInteger(n) && n >= 0 && n < TURN_PICS.length);
}

/** Tablet: the picture to show for the active turn (null = no check). */
export async function fetchTurnCode(entryId: string): Promise<number | null> {
  const { data, error } = await supabase().rpc("queue_turn_code", { p_entry: entryId });
  return error || typeof data !== "number" ? null : data;
}

/** Booth: take this turn exclusively (false = another open booth already took it). */
export async function lockTurn(entryId: string, boothId: string): Promise<boolean> {
  const { data, error } = await supabase().rpc("queue_lock_booth", { p_entry: entryId, p_booth: boothId });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return true; // older database: no lock, behave as before
    throw new Error(error.message); // network hiccup: the caller retries on the next refresh
  }
  return data === true;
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
export async function tickQueue(eventId: number) {
  await supabase().rpc("queue_tick", { p_event: eventId });
}
