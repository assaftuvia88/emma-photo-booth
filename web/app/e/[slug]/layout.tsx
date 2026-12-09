import type { ReactNode } from "react";
import { EventProvider } from "@/lib/event";

/** Every page under /e/<slug>/ belongs to that event (config, photos, queue). */
export default async function EventLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <EventProvider slug={decodeURIComponent(slug).toLowerCase()}>{children}</EventProvider>;
}
