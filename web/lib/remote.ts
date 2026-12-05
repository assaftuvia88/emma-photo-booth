/** Supabase Realtime Broadcast channel shared by /booth and /remote (no DB table needed). */
export const REMOTE_CHANNEL = "booth-remote";
export const EV_TRIGGER = "trigger-shot";
export const EV_STATUS = "booth-status";

/** Payload of `EV_TRIGGER` (remote → booth). `at` is the send time in ms since epoch. */
export interface TriggerPayload {
  at: number;
  layout?: string;
}

/** Builds a trigger payload; kept outside components because reading the clock is impure. */
export const triggerPayload = (layout?: string): TriggerPayload => ({ at: Date.now(), layout });

export type BoothPhase = "setup" | "ready" | "shooting" | "processing" | "done";

export interface BoothStatus {
  phase: BoothPhase;
  shot?: number;
  total?: number;
  sessionId?: string | null;
  layouts?: { value: string; label: string }[];
  selected?: string;
}
