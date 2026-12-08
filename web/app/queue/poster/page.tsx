"use client";
import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { siteUrl } from "@/lib/config";
import { useBoothConfig } from "@/lib/hooks";
import CircusLogo from "@/components/circus/CircusLogo";

const C = { red: "#C8102E", redDeep: "#8E0B21", gold: "#E8B53A", bulb: "#FFE9A8" };

/** Printable A4 sign for the table next to the booth (the QR is NOT shown on the tablet). */
export default function QueuePosterPage() {
  const { config } = useBoothConfig();
  const url = `${siteUrl()}/queue`;
  const bulbs = Array.from({ length: 14 });

  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-900 p-6 print:bg-white print:p-0">
      <div
        className="relative flex aspect-[210/297] w-full max-w-[640px] flex-col items-center justify-between overflow-hidden rounded-3xl px-8 py-10 text-center text-white print:max-w-none print:rounded-none"
        style={{
          background: `repeating-conic-gradient(from 0deg at 50% 38%, ${C.red} 0deg 10deg, ${C.redDeep} 10deg 20deg)`,
          WebkitPrintColorAdjust: "exact", printColorAdjust: "exact",
        }}>
        {/* bulb border */}
        <div aria-hidden className="pointer-events-none absolute inset-3 rounded-2xl" style={{ boxShadow: `inset 0 0 0 6px ${C.gold}` }} />
        <div aria-hidden className="absolute inset-x-6 top-5 flex justify-between">
          {bulbs.map((_, i) => <span key={i} className="size-3 rounded-full" style={{ background: C.bulb, boxShadow: `0 0 8px ${C.bulb}` }} />)}
        </div>
        <div aria-hidden className="absolute inset-x-6 bottom-5 flex justify-between">
          {bulbs.map((_, i) => <span key={i} className="size-3 rounded-full" style={{ background: C.bulb, boxShadow: `0 0 8px ${C.bulb}` }} />)}
        </div>

        <div className="relative mt-4">
          <CircusLogo text={config?.logo_text ?? "Emma's Circus"} size="clamp(2.6rem,9vw,4.4rem)" tagline="✦ עמדת הצילום ✦" bulbs={false} />
        </div>

        <div className="relative space-y-4">
          <p className="text-[clamp(1.5rem,4.5vw,2.3rem)] font-black" style={{ textShadow: "0 3px 10px rgb(0 0 0 / .4)" }}>📸 סרקו והיכנסו לתור!</p>
          <div className="mx-auto w-fit rounded-[1.6rem] bg-white p-5 shadow-2xl" style={{ boxShadow: `0 0 0 8px ${C.gold}, 0 25px 50px -12px rgb(0 0 0 / .6)` }}>
            <QRCodeSVG value={url} size={300} level="M" marginSize={1} />
          </div>
        </div>

        <ol className="relative space-y-1 rounded-2xl bg-black/35 px-6 py-3.5 text-right text-[clamp(1rem,2.6vw,1.3rem)] font-bold leading-snug">
          <li>1. מכוונים את מצלמת הטלפון לקוד 📱</li>
          <li>2. כותבים שם, בוחרים תמונה ורקע קרקסי 🎪</li>
          <li>3. מחכים בתור (ואפשר לכתוב ברכה ל{config?.celebrant_name ?? "אמה"})</li>
          <li>4. כשמגיע התור, לוחצים &quot;צלמו!&quot; בטלפון</li>
          <li>5. התמונה נפתחת אצלכם בטלפון ✨</li>
        </ol>
        <p className="relative text-xs opacity-70" dir="ltr">{url}</p>
      </div>
      <button onClick={() => window.print()} className="btn fixed bottom-5 left-5 bg-white text-slate-800 shadow-xl print:hidden">
        <Printer className="size-5" /> הדפסה
      </button>
    </main>
  );
}
