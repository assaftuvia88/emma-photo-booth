/** Supabase Realtime Broadcast channel shared by an event's booth, remote and queue phones (no DB table needed). */
export const remoteChannel = (eventId: number) => `booth-remote-${eventId}`;
export const EV_TRIGGER = "trigger-shot";
export const EV_STATUS = "booth-status";
/**
 * Phone → booth hint, sent on REMOTE_CHANNEL right after `queue_claim` succeeds, so the tablet starts at once
 * instead of waiting for postgres_changes / its poll. It carries no authority: the booth only re-reads the
 * queue and starts when the row really is `shooting` in the database.
 */
export const EV_QUEUE_POKE = "queue-poke";
/** tablet → phones: a guest checked in (or missed) at the tablet; payload { entry } — that phone refreshes now */
export const EV_CHECKIN = "queue-checkin";

/** Payload of `EV_QUEUE_POKE` (phone → booth). */
export interface QueuePokePayload {
  entry_id: string;
  at: number;
}
export const queuePokePayload = (entryId: string): QueuePokePayload => ({ entry_id: entryId, at: Date.now() });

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
  /** countdown number currently on the tablet (null between counts) */
  count?: number | null;
  /** this shot's instruction — shown big on the guest's phone */
  prompt?: string | null;
  /** queue turn being shot (phones only follow the booth that is shooting *their* turn) */
  entry?: string | null;
  /** random id of this booth page (two open booths must never both shoot one turn) */
  booth?: string;
}
