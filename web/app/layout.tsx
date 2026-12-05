import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "עמדת צילום ואלבום אירוע",
  description: "עמדת צילום דיגיטלית ואלבום אירוע חי",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "עמדת צילום" },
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
  "&family=Frank+Ruhl+Libre:wght@400;700;900&family=Suez+One&family=Bellefair&family=Karantina:wght@400;700&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={FONTS_URL} />
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
