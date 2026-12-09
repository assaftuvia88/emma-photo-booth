"use client";
import { useEffect, useState } from "react";
import { displayImage, PhotoSession, ScreensaverStyle } from "@/lib/config";
import { supabase } from "@/lib/supabase";
import CircusLogo from "./CircusLogo";
import CircusScreensaver from "./CircusScreensaver";
import ThemedScreensaver from "./ThemedScreensaver";
import type { ThemeId } from "@/lib/themes";

/**
 * Tablet idle screen, chosen in /admin ("שומר מסך"): circus, birthday balloons, starry night,
 * a live slideshow of the party's photos, or a calm minimal card. Pure CSS animation (cheap on iPad).
 */
interface Props { style: ScreensaverStyle; logo: string; name: string; tagline: string; hint: string; greeting: string; logoImage?: string | null; compact?: boolean; theme?: ThemeId; eventId?: number }

const frac = (i: number, k: number) => ((i * k) % 97) / 97;
const shell = "pointer-events-none absolute inset-0 z-[6] overflow-hidden";

function Hint({ text, light }: { text: string; light?: boolean }) {
  return (
    <p className="animate-breathe rounded-full px-[1.4em] py-[0.45em] text-[clamp(1.5rem,4vh,2.6rem)] font-black"
      style={light
        ? { background: "rgba(255,255,255,.92)", color: "#3b1d4a", boxShadow: "0 10px 30px -8px rgba(0,0,0,.35)" }
        : { background: "rgba(255,244,224,.92)", color: "#7a0a1c", boxShadow: "0 10px 30px -8px rgba(0,0,0,.6)" }}>
      {text}
    </p>
  );
}

function Center({ compact, children }: { compact?: boolean; children: React.ReactNode }) {
  return (
    <div className={`absolute inset-x-0 flex flex-col items-center gap-[3vh] px-[6vw] text-center ${compact ? "top-[6vh]" : "inset-y-0 justify-center"}`}>
      {children}
    </div>
  );
}

/** Pastel party: balloons rising, confetti falling, a big birthday greeting. */
function Balloons({ logo, logoImage, greeting, tagline, hint, compact, theme }: Omit<Props, "style">) {
  const colors = ["#ff6b8b", "#ffb547", "#6bc8ff", "#9b7bff", "#5fd39a", "#ff8ad8"];
  return (
    <div className={shell} style={{ background: "linear-gradient(160deg, #fff1f6 0%, #fdf3e1 45%, #e9f4ff 100%)" }}>
      {Array.from({ length: 14 }, (_, i) => {
        const dur = 12 + frac(i, 37) * 10;
        return (
          <div key={`b${i}`} aria-hidden className="animate-balloon absolute bottom-[-30vh]"
            style={{ left: `${4 + frac(i, 53) * 90}%`, ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 71) * dur}s` }}>
            <div className="h-[14vh] w-[10.5vh] rounded-[50%]"
              style={{ background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,.75), ${colors[i % colors.length]} 38%)`, boxShadow: "inset -1vh -1.2vh 2vh rgba(0,0,0,.12)" }} />
            <div className="mx-auto h-[12vh] w-px bg-slate-400/60" />
          </div>
        );
      })}
      {Array.from({ length: 30 }, (_, i) => {
        const dur = 6 + frac(i, 29) * 6;
        return (
          <span key={`c${i}`} aria-hidden className="animate-confetti absolute top-0 block h-[1.6vh] w-[0.8vh] rounded-sm"
            style={{ left: `${frac(i, 61) * 100}%`, background: colors[(i + 2) % colors.length], ["--dur" as string]: `${dur}s`, animationDelay: `-${frac(i, 83) * dur}s` }} />
        );
      })}
      <Center compact={compact}>
        <div className="animate-bob"><CircusLogo theme={theme} text={logo} image={logoImage} size={compact ? "min(8vw, 10vh)" : "min(11vw, 14vh)"} tagline={tagline || undefined} bulbs={false} /></div>
        <p className="text-[clamp(2rem,6vh,4rem)] font-black" style={{ color: "#c2185b", fontFamily: '"Suez One", "Secular One", sans-serif', textShadow: "0 3px 0 #fff" }}>
          🎈 {greeting} 🎈
        </p>
        {!compact && <Hint text={hint} light />}
      </Center>
    </div>
  );
}

/** Calm night sky: twinkling stars, a glowing moon, soft gold text. */
function Night({ logo, logoImage, greeting, tagline, hint, compact, theme }: Omit<Props, "style">) {
  return (
    <div className={shell} style={{ background: "radial-gradient(120% 90% at 50% 0%, #2b2a6b 0%, #141238 55%, #07061a 100%)" }}>
      <div aria-hidden className="animate-floaty absolute right-[9vw] top-[8vh] size-[16vh] rounded-full"
        style={{ background: "radial-gradient(circle at 38% 35%, #fffbe8, #f6dc8a 60%, #d9b45a)", boxShadow: "0 0 8vh 2vh rgba(255,230,160,.35)" }} />
      {Array.from({ length: 70 }, (_, i) => (
        <span key={i} aria-hidden className="animate-twinkle absolute block leading-none"
          style={{ left: `${frac(i, 61) * 100}%`, top: `${frac(i, 43) * 100}%`, fontSize: `${1 + frac(i, 17) * 2.4}vh`,
            color: i % 4 ? "#fff6d8" : "#f6d06a", animationDelay: `-${frac(i, 89) * 3.2}s` }}>✦</span>
      ))}
      <Center compact={compact}>
        <div className="animate-bob"><CircusLogo theme={theme} text={logo} image={logoImage} size={compact ? "min(8vw, 10vh)" : "min(12vw, 15vh)"} tagline={tagline || undefined} bulbs={false} /></div>
        <p className="text-[clamp(1.6rem,4.6vh,3rem)] font-black" style={{ color: "#fff4d6", fontFamily: '"Suez One", "Secular One", sans-serif', textShadow: "0 0 18px rgba(255,220,140,.5)" }}>
          ⭐ {greeting} ⭐
        </p>
        {!compact && <Hint text={hint} />}
      </Center>
    </div>
  );
}

/** Theme colours only: logo, name, hint. */
function Minimal({ logo, logoImage, greeting, tagline, hint, compact, theme }: Omit<Props, "style">) {
  return (
    <div className={shell} style={{ background: "radial-gradient(90% 80% at 50% 40%, color-mix(in srgb, var(--accent) 22%, var(--bg)), var(--bg))" }}>
      <Center compact={compact}>
        <div className="animate-breathe"><CircusLogo theme={theme} text={logo} image={logoImage} size={compact ? "min(8vw, 10vh)" : "min(12vw, 15vh)"} tagline={tagline || undefined} bulbs={false} /></div>
        <p className="text-[clamp(1.6rem,4.4vh,2.8rem)] font-black" style={{ color: "var(--page-text, var(--text))" }}>{greeting}</p>
        {!compact && <Hint text={hint} />}
      </Center>
    </div>
  );
}

/** The party's newest photos, one after another with a slow zoom; circus screen until there are photos. */
function Slideshow(props: Omit<Props, "style">) {
  const [urls, setUrls] = useState<string[]>([]);
  const [i, setI] = useState(0);
  const eventId = props.eventId ?? 1;
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data } = await supabase().from("photo_sessions").select("final_image_url,blessing_image_url")
        .eq("event_id", eventId).eq("hidden", false).not("final_image_url", "is", null).order("created_at", { ascending: false }).limit(30);
      if (!alive || !data) return;
      setUrls((data as Pick<PhotoSession, "final_image_url" | "blessing_image_url">[]).map(displayImage).filter((u): u is string => !!u));
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [eventId]);
  useEffect(() => {
    if (urls.length < 2) return;
    const t = setInterval(() => setI((n) => n + 1), 6000);
    return () => clearInterval(t);
  }, [urls.length]);
  if (!urls.length) return <CircusScreensaver {...props} />;
  const url = urls[i % urls.length];
  return (
    <div className={shell} style={{ background: "#111" }}>
      {/* blurred copy fills the screen behind photos of any shape */}
      <div key={`bg-${url}`} aria-hidden className="animate-fade absolute inset-0 bg-cover bg-center opacity-60"
        style={{ backgroundImage: `url("${url}")`, filter: "blur(40px) brightness(.6)", transform: "scale(1.2)" }} />
      <div key={url} className="animate-fade absolute inset-0 flex items-center justify-center p-[5vh] pb-[16vh]">
        {/* eslint-disable-next-line @next/next/no-img-element -- public Storage photo, sized by the screen */}
        <img src={url} alt="" className="animate-kenburns max-h-full max-w-full rounded-[1.5vh] object-contain shadow-2xl" />
      </div>
      <div className="absolute inset-x-0 bottom-[3vh] flex flex-col items-center gap-[1.2vh] text-center">
        <CircusLogo theme={props.theme} text={props.logo} image={props.logoImage} size="min(5vw, 6vh)" bulbs={false} />
        {!props.compact && <Hint text={props.hint} />}
      </div>
    </div>
  );
}

export default function Screensaver({ style, ...rest }: Props) {
  switch (style) {
    case "balloons": return <Balloons {...rest} />;
    case "night": return <Night {...rest} />;
    case "slideshow": return <Slideshow {...rest} />;
    case "minimal": return <Minimal {...rest} />;
    case "princess": case "jungle": case "space": case "ocean":
      return <ThemedScreensaver theme={style} logo={rest.logo} logoImage={rest.logoImage} greeting={rest.greeting} tagline={rest.tagline} hint={rest.hint} compact={rest.compact} />;
    default: return <CircusScreensaver {...rest} />;
  }
}
