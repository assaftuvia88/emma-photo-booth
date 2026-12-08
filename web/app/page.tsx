import Link from "next/link";
import { Camera, ChevronLeft, Images, QrCode, Settings, Smartphone } from "lucide-react";

export default function Home() {
  const links = [
    { href: "/booth", label: "מסך העמדה", hint: "ל-iPad שעל החצובה", icon: Camera },
    { href: "/queue/poster", label: "שלט QR לתור", hint: "להדפסה, ליד העמדה", icon: QrCode },
    { href: "/remote", label: "שלט רחוק", hint: "צילום מהטלפון", icon: Smartphone },
    { href: "/album", label: "האלבום החי", hint: "כל התמונות והברכות", icon: Images },
    { href: "/admin", label: "ניהול ועיצוב", hint: "עיצוב, כריכה ותמונות", icon: Settings },
  ];
  return (
    <main className="event-theme event-glow flex min-h-dvh flex-col items-center justify-center gap-8 p-6">
      <header className="text-center">
        <span className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent-deep)" }}>
          <Camera className="size-8" />
        </span>
        <h1 className="text-4xl font-black" style={{ color: "var(--page-text, var(--text))" }}>עמדת צילום</h1>
        <p className="mt-1 font-medium" style={{ color: "var(--ink)", opacity: .75 }}>בחרו לאן להיכנס</p>
      </header>
      <div className="grid w-full max-w-md gap-3">
        {links.map(({ href, label, hint, icon: Icon }) => (
          <Link key={href} href={href} className="on-banner flex min-h-16 items-center gap-4 rounded-2xl px-4 py-3 shadow-[0_8px_24px_-14px_rgb(0_0_0/.35)] transition active:scale-[.98]"
            style={{ background: "var(--banner)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent), 0 8px 24px -14px rgb(0 0 0 / .35)" }}>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--accent-soft)", color: "var(--accent-deep)" }}>
              <Icon className="size-6" />
            </span>
            <span className="flex-1">
              <b className="block text-lg" style={{ color: "var(--ink)" }}>{label}</b>
              <span className="text-sm" style={{ color: "var(--ink)", opacity: .7 }}>{hint}</span>
            </span>
            <ChevronLeft className="size-5" style={{ color: "var(--accent-deep)" }} />
          </Link>
        ))}
      </div>
    </main>
  );
}
