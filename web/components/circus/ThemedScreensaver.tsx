"use client";
import type { CSSProperties } from "react";
import { THEMES, ThemeId } from "@/lib/themes";

/**
 * Screensavers for the event concepts (princess / jungle / space / ocean). Pure CSS animation, cheap on iPad.
 * The logo is the uploaded image when there is one, otherwise the logo text in the theme's font.
 */
const frac = (i: number, k: number) => ((i * k) % 97) / 97;
const shell = "pointer-events-none absolute inset-0 z-[6] overflow-hidden";

interface Props { theme: Exclude<ThemeId, "circus">; logo: string; logoImage?: string | null; greeting: string; tagline: string; hint: string; compact?: boolean }

const LOOK: Record<Props["theme"], { bg: string; ink: string; glow: string; chip: CSSProperties }> = {
  princess: { bg: "linear-gradient(170deg, #5b2a86 0%, #c45ca8 45%, #ffb3c7 80%, #ffe0e9 100%)", ink: "#fff", glow: "0 0 24px rgba(255,200,240,.9)", chip: { background: "rgba(255,255,255,.92)", color: "#8e1e5a" } },
  jungle: { bg: "radial-gradient(120% 90% at 50% 20%, #cfe9a6 0%, #6fae4f 45%, #1f4d24 100%)", ink: "#fffbe6", glow: "0 4px 0 #1b4d20, 0 0 24px rgba(0,0,0,.35)", chip: { background: "rgba(255,248,214,.94)", color: "#1b4d20" } },
  space: { bg: "radial-gradient(120% 100% at 30% 30%, #2b1f6b 0%, #0b1026 55%, #03040f 100%)", ink: "#f2efff", glow: "0 0 28px rgba(160,130,255,.9)", chip: { background: "rgba(255,255,255,.92)", color: "#1e1b4b" } },
  ocean: { bg: "linear-gradient(180deg, #5fd4f0 0%, #1b8fc4 50%, #063b69 100%)", ink: "#fff", glow: "0 0 24px rgba(0,60,120,.7)", chip: { background: "rgba(255,255,255,.94)", color: "#03506f" } },
};

function Particles({ theme }: { theme: Props["theme"] }) {
  const st = THEMES[theme].stickers;
  switch (theme) {
    case "princess":
      return (<>
        {Array.from({ length: 60 }, (_, i) => (
          <span key={`s${i}`} aria-hidden className="animate-twinkle absolute block leading-none"
            style={{ left: `${frac(i, 61) * 100}%`, top: `${frac(i, 43) * 100}%`, fontSize: `${1.2 + frac(i, 17) * 2.6}vh`, color: i % 4 ? "#fff6fb" : "#ffe28a", animationDelay: `-${frac(i, 89) * 3.2}s` }}>✦</span>
        ))}
        {Array.from({ length: 12 }, (_, i) => {
          const dur = 16 + frac(i, 37) * 10;
          return <span key={`f${i}`} aria-hidden className="animate-balloon absolute bottom-[-12vh] block text-[7vh]"
            style={{ left: `${4 + frac(i, 53) * 90}%`, ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 71) * dur}s` }}>{st[i % 5]}</span>;
        })}
      </>);
    case "jungle":
      return (<>
        {Array.from({ length: 26 }, (_, i) => {
          const dur = 9 + frac(i, 29) * 8;
          return <span key={`l${i}`} aria-hidden className="animate-confetti absolute top-0 block text-[4.5vh]"
            style={{ left: `${frac(i, 61) * 100}%`, ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 83) * dur}s` }}>{i % 3 ? "🍃" : "🌿"}</span>;
        })}
        {["🦁", "🐒", "🦒", "🐘", "🦜"].map((a, i) => (
          <span key={a} aria-hidden className="animate-bob absolute bottom-[1vh] block text-[13vh] leading-none"
            style={{ left: `${4 + i * 20}%`, animationDelay: `-${i * 0.7}s` }}>{a}</span>
        ))}
      </>);
    case "space":
      return (<>
        {Array.from({ length: 90 }, (_, i) => (
          <span key={`s${i}`} aria-hidden className="animate-twinkle absolute block rounded-full bg-white"
            style={{ left: `${frac(i, 61) * 100}%`, top: `${frac(i, 43) * 100}%`, width: `${0.25 + frac(i, 17) * 0.5}vh`, height: `${0.25 + frac(i, 17) * 0.5}vh`, animationDelay: `-${frac(i, 89) * 3.2}s` }} />
        ))}
        <span aria-hidden className="animate-floaty absolute right-[8vw] top-[8vh] block text-[16vh]">🪐</span>
        <span aria-hidden className="animate-floaty absolute bottom-[10vh] left-[6vw] block text-[10vh]" style={{ animationDelay: "-1.5s" }}>🌙</span>
        {[0, 1].map((k) => (
          <span key={k} aria-hidden className="animate-fly absolute bottom-0 left-0 block text-[9vh]" style={{ ["--dur" as string]: `${14 + k * 7}s`, animationDelay: `-${k * 9}s` }}>{k ? "🛸" : "🚀"}</span>
        ))}
      </>);
    case "ocean":
      return (<>
        {Array.from({ length: 34 }, (_, i) => {
          const dur = 9 + frac(i, 37) * 9;
          const size = 1.6 + frac(i, 19) * 4;
          return <span key={`b${i}`} aria-hidden className="animate-balloon absolute bottom-[-8vh] block rounded-full"
            style={{ left: `${frac(i, 53) * 100}%`, width: `${size}vh`, height: `${size}vh`, border: "0.3vh solid rgba(255,255,255,.8)", background: "radial-gradient(circle at 30% 30%, rgba(255,255,255,.8) 0 18%, rgba(255,255,255,.15) 24%)", ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 71) * dur}s` }} />;
        })}
        {["🐠", "🐟", "🐡", "🐳", "🐙"].map((f, i) => (
          <span key={f} aria-hidden className="animate-swim absolute left-0 block text-[8vh]"
            style={{ top: `${18 + i * 14}%`, ["--dur" as string]: `${16 + i * 4}s`, animationDelay: `-${i * 5}s`, transform: "scaleX(-1)" }}>
            <span className="block" style={{ transform: "scaleX(-1)" }}>{f}</span>
          </span>
        ))}
        <span aria-hidden className="animate-bob absolute bottom-[1vh] right-[4vw] block text-[14vh]">🧜‍♀️</span>
        <span aria-hidden className="absolute bottom-[1vh] left-[5vw] block text-[8vh]">🐚</span>
      </>);
  }
}

export default function ThemedScreensaver({ theme, logo, logoImage, greeting, tagline, hint, compact }: Props) {
  const look = LOOK[theme];
  const t = THEMES[theme];
  return (
    <div className={shell} style={{ background: look.bg }}>
      <Particles theme={theme} />
      <div className={`absolute inset-x-0 flex flex-col items-center gap-[2.6vh] px-[6vw] text-center ${compact ? "top-[6vh]" : "inset-y-0 justify-center"}`}>
        <div className="animate-bob">
          {logoImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- public Storage logo, sized by the screen
            <img src={logoImage} alt={logo} className="block w-auto max-w-[80vw] object-contain drop-shadow-[0_1vh_2vh_rgba(0,0,0,.35)]" style={{ height: compact ? "18vh" : "26vh" }} />
          ) : (
            <p dir="ltr" className="whitespace-nowrap leading-none" style={{ fontFamily: `"${t.font}", "Suez One", sans-serif`, fontSize: compact ? "min(9vw, 12vh)" : "min(12vw, 16vh)", color: look.ink, textShadow: look.glow }}>{logo}</p>
          )}
        </div>
        {tagline && <p className="text-[clamp(1.3rem,3.4vh,2.2rem)] font-black" style={{ color: look.ink, textShadow: look.glow }}>{tagline}</p>}
        <p className="text-[clamp(1.8rem,5vh,3.4rem)] font-black" style={{ color: look.ink, fontFamily: `"${t.font}", "Suez One", sans-serif`, textShadow: look.glow }}>
          {t.emoji} {greeting} {t.emoji}
        </p>
        {!compact && (
          <p className="animate-breathe rounded-full px-[1.4em] py-[0.45em] text-[clamp(1.5rem,4vh,2.6rem)] font-black" style={{ ...look.chip, boxShadow: "0 10px 30px -8px rgba(0,0,0,.4)" }}>{hint}</p>
        )}
      </div>
    </div>
  );
}
