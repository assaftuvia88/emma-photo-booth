/** Event links. Event pages live under /e/<slug>/…; the old short links redirect to the first event. */
export const DEFAULT_EVENT_SLUG = "emma";

/** Link to a page of an event: eventPath("noa", "/album") → "/e/noa/album". */
export const eventPath = (slug: string | null | undefined, path: string) => `/e/${slug || DEFAULT_EVENT_SLUG}${path}`;

/** Valid event link names (same rule as the database). */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
