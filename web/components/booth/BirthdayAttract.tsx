"use client";

/**
 * Idle "attract loop" for the iPad while nobody is being photographed:
 * rising balloons, falling confetti and the birthday child's name waving — pure CSS, cheap on iPad.
 * Positions/colours are derived from the index (deterministic → no hydration or purity issues).
 */
const PALETTE = ["var(--accent)", "#F48FB1", "#81D4FA", "#FFD54F", "#CE93D8", "#A5D6A7", "#FF8A65"];
const frac = (i: number, k: number) => ((i * k) % 97) / 97; // cheap deterministic spread in [0,1)

function Balloon({ i }: { i: number }) {
  const size = 4.5 + frac(i, 37) * 3.5;           // rem
  const left = 3 + frac(i, 53) * 90;              // %
  const dur = 13 + frac(i, 29) * 9;               // s
  const color = PALETTE[i % PALETTE.length];
  return (
    <div aria-hidden className="animate-balloon absolute" style={{
      left: `${left}%`, bottom: `-${size * 2.4}rem`, ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 71) * dur}s`,
    }}>
      <div style={{
        width: `${size}rem`, height: `${size * 1.18}rem`, borderRadius: "50% 50% 48% 48% / 55% 55% 45% 45%",
        background: `radial-gradient(circle at 32% 28%, rgb(255 255 255 / .75) 0 8%, transparent 22%), ${color}`,
        boxShadow: "inset -0.6rem -0.8rem 1.4rem rgb(0 0 0 / .14), 0 10px 24px -10px rgb(0 0 0 / .35)",
      }} />
      <div className="mx-auto -mt-px size-0 border-x-[6px] border-b-[9px] border-x-transparent" style={{ borderBottomColor: color }} />
      <div className="mx-auto h-[5.5rem] w-px" style={{ background: "rgb(0 0 0 / .25)" }} />
    </div>
  );
}

function Confetti({ i }: { i: number }) {
  const dur = 6 + frac(i, 41) * 6;
  const w = 0.45 + frac(i, 17) * 0.5;
  return (
    <span aria-hidden className="animate-confetti absolute top-0 block" style={{
      left: `${frac(i, 61) * 100}%`, width: `${w}rem`, height: `${w * (i % 3 === 0 ? 1 : 0.45)}rem`,
      borderRadius: i % 3 === 0 ? "50%" : "2px", background: PALETTE[(i * 3) % PALETTE.length],
      ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 83) * dur}s`, opacity: 0.9,
    }} />
  );
}

/** `compact`: the start button / design cards sit below, so the title block is smaller and higher. */
export default function BirthdayAttract({ name, subtitle, compact = false }: { name: string; subtitle?: string; compact?: boolean }) {
  const letters = Array.from(name);
  return (
    <div className="pointer-events-none absolute inset-0 z-[6] overflow-hidden"
      style={{
        background:
          "radial-gradient(60% 50% at 50% 42%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 70%)," +
          "radial-gradient(90% 70% at 50% 110%, color-mix(in srgb, #F48FB1 30%, transparent), transparent 70%)," +
          "var(--bg)",
      }}>
      {Array.from({ length: 34 }, (_, i) => <Confetti key={`c${i}`} i={i} />)}
      {Array.from({ length: 10 }, (_, i) => <Balloon key={`b${i}`} i={i} />)}

      <div className={`absolute inset-x-0 flex flex-col items-center gap-[clamp(.3rem,1.2vh,1rem)] px-6 text-center ${compact ? "top-[3%]" : "top-[12%]"}`}>
        <span className={`animate-sway leading-none ${compact ? "text-[clamp(2.4rem,6vh,4rem)]" : "text-[clamp(3.5rem,9vh,6rem)]"}`}>🎂</span>
        <p className={`animate-bounce-in font-black ${compact ? "text-[clamp(1.4rem,3.4vw,2.4rem)]" : "text-[clamp(1.8rem,4.4vw,3.4rem)]"}`} style={{ color: "var(--ink)" }}>
          🎉 יום הולדת שמח 🎉
        </p>
        <p className={`font-black leading-[1.05] ${compact ? "text-[clamp(3.5rem,13vh,7rem)]" : "text-[clamp(5rem,15vw,12rem)]"}`} style={{
          color: "var(--accent-deep)",
          textShadow: "0 4px 0 rgb(255 255 255 / .7), 0 18px 40px color-mix(in srgb, var(--accent) 45%, transparent)",
        }}>
          {letters.map((ch, i) => (
            <span key={i} className="animate-wave inline-block whitespace-pre" style={{ animationDelay: `${i * 0.12}s` }}>{ch}</span>
          ))}
        </p>
        {subtitle && !compact && <p className="text-[clamp(1.1rem,2.2vw,1.6rem)] font-bold" style={{ color: "var(--ink)" }}>{subtitle}</p>}
      </div>
    </div>
  );
}
