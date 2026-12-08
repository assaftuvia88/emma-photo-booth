"use client";
import CircusLogo from "./CircusLogo";

/**
 * Tablet screensaver while nobody has a turn: a slowly turning big-top sunburst, sweeping spotlights,
 * a chasing marquee-bulb border, drifting stars and the Emma's Circus logo. Pure CSS (cheap on iPad).
 */
const frac = (i: number, k: number) => ((i * k) % 97) / 97;

function Bulbs({ count, side }: { count: number; side: "top" | "bottom" | "left" | "right" }) {
  const horizontal = side === "top" || side === "bottom";
  return (
    <div aria-hidden className={`absolute flex justify-between ${horizontal ? "inset-x-[2.2vh] h-[2.4vh] flex-row" : "inset-y-[2.2vh] w-[2.4vh] flex-col"}`}
      style={{ [side]: "0.8vh" }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="animate-chase block size-[1.5vh] self-center rounded-full"
          style={{
            background: "radial-gradient(circle at 35% 35%, #fffbe6, #ffc24a 60%, #c98a1c)",
            boxShadow: "0 0 1.4vh 0.3vh rgba(255,196,90,.8)",
            animationDelay: i % 2 ? "0.6s" : "0s",
          }} />
      ))}
    </div>
  );
}

/** `compact`: the start button sits at the bottom (no-queue mode), so the logo block moves up. */
export default function CircusScreensaver({ logo, logoImage, name, hint, greeting, tagline = "✦ ברוכים הבאים לקרקס ✦", compact = false }: { logo: string; logoImage?: string | null; name: string; hint: string; greeting?: string; tagline?: string; compact?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[6] overflow-hidden" style={{ background: "#3a0711" }}>
      {/* rotating red/cream sunburst (the big top) */}
      <div aria-hidden className="animate-spin-slow absolute left-1/2 top-1/2 aspect-square w-[260vmax] -translate-x-1/2 -translate-y-1/2"
        style={{ background: "repeating-conic-gradient(from 0deg, #b3122b 0deg 7.5deg, #f3e3c3 7.5deg 15deg)" }} />
      {/* depth: dark edges, warm centre */}
      <div aria-hidden className="absolute inset-0" style={{
        background: "radial-gradient(55% 55% at 50% 45%, rgba(255,214,150,.25), rgba(60,5,15,.35) 55%, rgba(20,2,6,.92) 100%)",
      }} />
      {/* sweeping spotlights */}
      {[{ l: "18%", d: "0s" }, { l: "82%", d: "-3.5s" }].map((b, i) => (
        <div key={i} aria-hidden className="animate-sweep absolute top-[-10%] h-[130%] w-[34vw] origin-top"
          style={{ left: b.l, marginLeft: "-17vw", animationDelay: b.d,
            background: "linear-gradient(180deg, rgba(255,247,220,.55), rgba(255,247,220,0) 85%)",
            clipPath: "polygon(46% 0, 54% 0, 100% 100%, 0 100%)", mixBlendMode: "screen" }} />
      ))}
      {/* drifting gold stars */}
      {Array.from({ length: 26 }, (_, i) => {
        const dur = 9 + frac(i, 29) * 8;
        return (
          <span key={i} aria-hidden className="animate-confetti absolute top-0 block text-[3vh] leading-none"
            style={{ left: `${frac(i, 61) * 100}%`, color: i % 3 ? "#f6d06a" : "#fff4e0", ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 83) * dur}s`, opacity: 0.85 }}>
            ★
          </span>
        );
      })}
      {/* marquee bulb border */}
      <Bulbs side="top" count={30} /><Bulbs side="bottom" count={30} />
      <Bulbs side="left" count={16} /><Bulbs side="right" count={16} />

      {/* logo + welcome */}
      <div className={`absolute inset-x-0 flex flex-col items-center gap-[3vh] px-[6vw] text-center ${compact ? "top-[6vh]" : "inset-y-0 justify-center"}`}>
        <div className="animate-bob">
          <CircusLogo text={logo} image={logoImage} size={compact ? "min(9vw, 11vh)" : "min(13vw, 17vh)"} tagline={tagline || undefined} />
        </div>
        <p className="text-[clamp(1.6rem,4.2vh,2.8rem)] font-black" style={{ color: "#fff4e0", fontFamily: '"Suez One", "Secular One", sans-serif', textShadow: "0 3px 12px rgba(0,0,0,.6)" }}>
          🎂 {greeting || `יום הולדת שמח ${name}!`} 🎂
        </p>
        {!compact && <p className="animate-breathe rounded-full px-[1.4em] py-[0.45em] text-[clamp(1.5rem,4vh,2.6rem)] font-black"
          style={{ background: "rgba(255,244,224,.92)", color: "#7a0a1c", boxShadow: "0 10px 30px -8px rgba(0,0,0,.6)" }}>
          {hint}
        </p>}
      </div>
    </div>
  );
}
