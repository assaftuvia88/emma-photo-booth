import { redirect } from "next/navigation";
import { DEFAULT_EVENT_SLUG } from "@/lib/eventPaths";

/** Old short link (printed QR codes, bookmarks): the first event's page. */
export default function Legacy() {
  redirect(`/e/${DEFAULT_EVENT_SLUG}/queue/poster`);
}
