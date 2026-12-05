"use client";
import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { siteUrl } from "@/lib/config";
import { useBoothConfig, useThemeVars } from "@/lib/hooks";

/** Printable sign for the table next to the booth: scan → join the camera queue. */
export default function QueuePosterPage() {
  const { config } = useBoothConfig();
  useThemeVars(config);
  const url = `${siteUrl()}/queue`;

  return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-6 p-8 text-center print:min-h-0 print:p-0">
      <h1 className="text-[clamp(2.4rem,7vw,4.5rem)] font-black leading-tight">{config?.event_title ?? ""}</h1>
      <p className="text-[clamp(1.4rem,3.5vw,2.2rem)] font-bold" style={{ color: "var(--ink)" }}>📸 רוצים להצטלם? סרקו ונכנסים לתור</p>
      <div className="rounded-[2rem] bg-white p-6 shadow-2xl print:shadow-none">
        <QRCodeSVG value={url} size={340} level="M" marginSize={1} />
      </div>
      <ol className="space-y-1 text-[clamp(1.05rem,2.4vw,1.4rem)] font-semibold" style={{ color: "var(--ink)" }}>
        <li>1. סורקים את הקוד ונכנסים לתור</li>
        <li>2. כשמגיע התור, הטלפון הופך לכפתור הצילום</li>
        <li>3. התמונה נפתחת אצלכם בטלפון ✨</li>
      </ol>
      <p className="text-sm opacity-60" dir="ltr">{url}</p>
      <button onClick={() => window.print()} className="btn btn-accent print:hidden">
        <Printer className="size-5" /> הדפסה
      </button>
    </main>
  );
}
