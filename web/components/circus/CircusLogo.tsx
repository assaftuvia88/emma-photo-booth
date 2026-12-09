import { THEMES, ThemeId } from "@/lib/themes";

/**
 * "Emma's Circus" brand mark: gold Western/circus lettering (Rye) on a red ribbon, with marquee bulbs.
 * Pure CSS so it scales crisply anywhere (screensaver, phone header, printed sign). `size` = font size in any CSS unit.
 */
export default function CircusLogo({ text, size = "4rem", tagline, bulbs = true, image, theme = "circus" }: {
  text: string; size?: string; tagline?: string; bulbs?: boolean; image?: string | null; theme?: ThemeId;
}) {
  const bulbCount = 13;
  const th = THEMES[theme] ?? THEMES.circus;
  const circus = th.id === "circus";
  if (!circus) bulbs = false;
  const word = circus ? undefined : {
    fontFamily: `"${th.font}", "Suez One", sans-serif`,
    background: `linear-gradient(180deg, #ffffff 0%, ${th.palette.gold} 55%, color-mix(in srgb, ${th.palette.gold} 70%, #000) 100%)`,
    WebkitTextStroke: `0.03em ${th.palette.frame}`,
    filter: `drop-shadow(0 0.06em 0 ${th.palette.frame}) drop-shadow(0 0.18em 0.2em rgba(0,0,0,.4))`,
  };
  const ribbon = circus ? { from: "#d0142f", to: "#a00f25", end: "#8f0e22", ink: "#fff4e0" } : { from: th.palette.frame, to: `color-mix(in srgb, ${th.palette.frame} 80%, #000)`, end: `color-mix(in srgb, ${th.palette.frame} 70%, #000)`, ink: "#fff" };
  return (
    <div dir="ltr" className="relative inline-flex flex-col items-center" style={{ fontSize: size }}>
      {/* arched bulb crown */}
      {bulbs && (
        <div aria-hidden className="relative h-[0.75em] w-[5.6em]">
          {Array.from({ length: bulbCount }, (_, i) => {
            const t = i / (bulbCount - 1);
            const x = t * 100;
            const y = Math.sin(t * Math.PI) * 0.55; // em
            return (
              <span key={i} className="animate-chase absolute size-[0.17em] rounded-full"
                style={{
                  left: `calc(${x}% - 0.085em)`, bottom: `${y}em`,
                  background: "radial-gradient(circle at 35% 35%, #fffbe6, #ffc24a 60%, #c98a1c)",
                  boxShadow: "0 0 0.25em 0.06em rgba(255,200,100,.85)",
                  animationDelay: i % 2 ? "0.6s" : "0s",
                }} />
            );
          })}
        </div>
      )}
      {image ? (
        // uploaded logo image (admin) instead of the lettering
        // eslint-disable-next-line @next/next/no-img-element -- public Storage image, sized in em
        <img src={image} alt={text} className="block h-[2.4em] w-auto max-w-[80vw] object-contain"
          style={{ filter: "drop-shadow(0 0.08em 0.2em rgba(0,0,0,.35))" }} />
      ) : (
        <>
      {/* the word mark */}
        <span className="relative block whitespace-nowrap px-[0.35em] leading-[1.05]"
          style={{
            fontFamily: 'Rye, "Secular One", serif',
            background: "linear-gradient(180deg, #fff6cf 0%, #f6d06a 38%, #d99a22 62%, #a8650f 100%)",
            WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent",
            WebkitTextStroke: "0.035em #4a0a14",
            filter: "drop-shadow(0 0.06em 0 #4a0a14) drop-shadow(0 0.18em 0.2em rgba(0,0,0,.45))",
            ...word,
          }}>
          {text}
        </span>
        </>
      )}
      {/* ribbon */}
      {tagline && (
        <span className="relative -mt-[0.05em] inline-flex items-center">
          <span aria-hidden className="h-[0.62em] w-[0.5em]" style={{ background: ribbon.end, clipPath: "polygon(0 0,100% 0,100% 100%,0 100%,35% 50%)" }} />
          <span dir="rtl" className="whitespace-nowrap px-[0.6em] py-[0.08em] text-[0.36em] font-black leading-[1.5]"
            style={{ background: `linear-gradient(180deg,${ribbon.from},${ribbon.to})`, color: ribbon.ink, fontFamily: '"Suez One", "Secular One", sans-serif', boxShadow: "0 0.1em 0.2em rgba(0,0,0,.35)" }}>
            {tagline}
          </span>
          <span aria-hidden className="h-[0.62em] w-[0.5em]" style={{ background: ribbon.end, clipPath: "polygon(0 0,100% 0,65% 50%,100% 100%,0 100%)" }} />
        </span>
      )}
    </div>
  );
}
