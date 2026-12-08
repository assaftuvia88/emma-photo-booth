import type { Metadata, Viewport } from "next";
import "./globals.css";
import { supabaseEnvError } from "@/lib/supabase";

export const metadata: Metadata = {
  title: "עמדת צילום ואלבום אירוע",
  description: "עמדת צילום דיגיטלית ואלבום אירוע חי",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Emma's Circus" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FDF4F8",
};

const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;700;900&family=Rubik:wght@400;500;700&family=Varela+Round&family=Secular+One" +
  "&family=Gveret+Levin&family=Amatic+SC:wght@400;700&family=Playpen+Sans+Hebrew:wght@400;600&family=Solitreo" +
  "&family=Frank+Ruhl+Libre:wght@400;700;900&family=Suez+One&family=Bellefair&family=Karantina:wght@400;700&family=Rye&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const envError = supabaseEnvError();
  return (
    <html lang="he" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={FONTS_URL} />
      </head>
      <body className="min-h-dvh antialiased">
        {envError ? (
          // misconfigured deployment: show one clear Hebrew message instead of crashing on a blank screen
          <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-2xl font-bold text-rose-700">⚠️ האתר לא מוגדר עדיין</p>
            <p className="max-w-md text-slate-600">{envError}</p>
          </main>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
