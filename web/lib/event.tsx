"use client";
import { createContext, useContext, type ReactNode } from "react";

/** Which event a page belongs to (the /e/<slug>/ part of the URL). */
const EventCtx = createContext<string | null>(null);

export function EventProvider({ slug, children }: { slug: string; children: ReactNode }) {
  return <EventCtx.Provider value={slug}>{children}</EventCtx.Provider>;
}

/** The current event's slug (null outside an event route, e.g. /admin or /p/<id>). */
export const useEventSlug = () => useContext(EventCtx);
