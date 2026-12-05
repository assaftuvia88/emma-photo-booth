/** Supabase Realtime Broadcast channel shared by /booth and /remote (no DB table needed). */
export const REMOTE_CHANNEL = "booth-remote";
export const EV_TRIGGER = "trigger-shot";
export const EV_STATUS = "booth-status";

export type BoothPhase = "setup" | "ready" | "shooting" | "processing" | "done";

export interface BoothStatus {
  phase: BoothPhase;
  shot?: number;
  total?: number;
  sessionId?: string | null;
  layouts?: { value: string; label: string }[];
  selected?: string;
}
