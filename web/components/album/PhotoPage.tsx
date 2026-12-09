"use client";
import type { CSSProperties, ReactNode } from "react";
import { Download } from "lucide-react";
import { BoothConfig, displayImage, PhotoSession } from "@/lib/config";
import { themeOf } from "@/lib/themes";

/**
 * One album page per photo session. Every page picks a different "recipe" (where the photo sits,
 * how it is mounted, and how the blessing is written) so flipping through the book stays surprising.
 * The recipe follows the page number, so neighbouring pages never share a layout.
 */

const hash = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

const accentMix = (p: number, base: string) => `color-mix(in srgb, var(--accent) ${p}%, ${base})`;
const TAPE_CLIP = "polygon(0 0,100% 0,96% 25%,100% 50%,96% 75%,100% 100%,0 100%,4% 75%,0 50%,4% 25%)";
const tapeBg = `repeating-linear-gradient(-45deg, ${accentMix(34, "transparent")} 0 6px, ${accentMix(20, "transparent")} 6px 12px), rgb(255 255 255 / .45)`;
const CORNERS = [
  { pos: "right-0 top-0", clip: "polygon(0 0,100% 0,100% 100%)" },
  { pos: "left-0 top-0", clip: "polygon(0 0,100% 0,0 100%)" },
  { pos: "right-0 bottom-0", clip: "polygon(100% 0,100% 100%,0 100%)" },
  { pos: "left-0 bottom-0", clip: "polygon(0 0,100% 100%,0 100%)" },
];
const SHADOW = "0 1px 2px rgba(0,0,0,.2), 0 12px 24px -8px rgba(0,0,0,.4)";

type Mount = "tape" | "tapes" | "corners" | "pin";

function Tape({ className, style }: { className: string; style?: CSSProperties }) {
  return <span aria-hidden className={`absolute z-10 h-[6cqw] w-[24cqw] shadow-[0_1px_2px_rgba(0,0,0,.12)] ${className}`} style={{ background: tapeBg, clipPath: TAPE_CLIP, ...style }} />;
}

/** A print fixed to the page with tape, photo corners or a push-pin. */
function Mounted({ mount, tilt, print, children, className = "" }: { mount: Mount; tilt: number; print: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`relative ${print ? "bg-white p-[1.4cqw]" : ""} ${className}`} style={{ transform: `rotate(${tilt}deg)`, boxShadow: print ? SHADOW : undefined }}>
      {children}
      {mount === "tape" && <Tape className="-top-[3cqw] left-1/2 -translate-x-1/2 rotate-[-4deg]" />}
      {mount === "tapes" && (<>
        <Tape className="-right-[7cqw] -top-[1cqw] rotate-[40deg]" />
        <Tape className="-bottom-[1cqw] -left-[7cqw] rotate-[40deg]" />
      </>)}
      {mount === "corners" && CORNERS.map((c) => (
        <span key={c.pos} aria-hidden className={`absolute z-10 size-[6cqw] ${c.pos}`}
          style={{ background: accentMix(30, "#3a2a22"), clipPath: c.clip, margin: "-0.8cqw", boxShadow: "inset 0 0 0 1px rgb(255 255 255 / .15)" }} />
      ))}
      {mount === "pin" && (
        <span aria-hidden className="absolute -top-[2.6cqw] left-1/2 z-10 size-[5.4cqw] -translate-x-1/2 rounded-full"
          style={{ background: `radial-gradient(circle at 35% 35%, #fff8 0 18%, ${accentMix(85, "#b91c1c")} 22% 100%)`, boxShadow: "0 3px 4px -1px rgba(0,0,0,.45)" }} />
      )}
    </div>
  );
}

type Style = "quote" | "note" | "bubble" | "card" | "ribbon" | "plain";

/** Font size shrinks with longer blessings so every page stays balanced. */
const fs = (msg: string, base: number) => `${(base * (msg.length < 22 ? 1 : msg.length < 45 ? 0.84 : msg.length < 80 ? 0.7 : 0.58)).toFixed(2)}cqw`;

function Blessing({ kind, msg, font, tilt = 0, className = "" }: { kind: Style; msg: string; font: string; tilt?: number; className?: string }) {
  const text = { fontFamily: font, transform: `rotate(${tilt}deg)` } as const;
  switch (kind) {
    case "note":
      return (
        <div className={`relative max-w-[62cqw] px-[5cqw] pb-[5cqw] pt-[6cqw] text-stone-700 ${className}`}
          style={{ ...text, background: accentMix(22, "#fff6c8"), boxShadow: "0 10px 18px -10px rgba(0,0,0,.45)", clipPath: "polygon(0 0,100% 0,100% 88%,90% 100%,0 100%)" }}>
          <Tape className="-top-[2.4cqw] left-1/2 h-[5cqw] w-[18cqw] -translate-x-1/2 rotate-[3deg]" />
          <p className="text-center leading-tight" style={{ fontSize: fs(msg, 7.2) }}>{msg}</p>
        </div>
      );
    case "bubble":
      return (
        <div className={`relative max-w-[70cqw] rounded-[6cqw] border-[0.5cqw] bg-white px-[5cqw] py-[3.6cqw] text-stone-700 ${className}`}
          style={{ ...text, borderColor: accentMix(55, "#d6d3d1"), boxShadow: "0 8px 16px -10px rgba(0,0,0,.35)" }}>
          <span aria-hidden className="absolute -top-[2.4cqw] left-[12cqw] size-[4.4cqw] rotate-45 border-l-[0.5cqw] border-t-[0.5cqw] bg-white" style={{ borderColor: accentMix(55, "#d6d3d1") }} />
          <p className="text-center leading-tight" style={{ fontSize: fs(msg, 7) }}>{msg}</p>
        </div>
      );
    case "card":
      return (
        <div className={`relative w-[72cqw] px-[6cqw] py-[4cqw] text-stone-700 ${className}`}
          style={{ ...text, boxShadow: "0 8px 16px -10px rgba(0,0,0,.4)", background: "linear-gradient(90deg, transparent 0 10cqw, #f4a3a3 10cqw calc(10cqw + 2px), transparent 0), repeating-linear-gradient(#fffdf6 0 6.6cqw, #c7dcef 6.6cqw calc(6.6cqw + 1px)), #fffdf6" }}>
          <p className="pr-[3cqw] leading-[6.6cqw]" style={{ fontSize: fs(msg, 6.4) }}>{msg}</p>
        </div>
      );
    case "ribbon":
      return (
        <div className={`relative z-20 max-w-[84cqw] px-[9cqw] py-[2.4cqw] text-white ${className}`}
          style={{ ...text, background: `linear-gradient(${accentMix(100, "#000")}, ${accentMix(80, "#000")})`, clipPath: "polygon(0 0,100% 0,94% 50%,100% 100%,0 100%,6% 50%)", filter: "drop-shadow(0 4px 4px rgba(0,0,0,.3))" }}>
          <p className="text-center leading-tight [text-shadow:0_1px_2px_rgba(0,0,0,.45)]" style={{ fontSize: fs(msg, 6.6) }}>{msg}</p>
        </div>
      );
    case "plain":
      return (
        <div className={`relative max-w-[64cqw] text-stone-700 ${className}`} style={text}>
          <span aria-hidden className="block text-[7cqw] leading-none" style={{ color: accentMix(70, "transparent") }}>↗</span>
          <p className="leading-tight" style={{ fontSize: fs(msg, 7.4) }}>{msg}</p>
        </div>
      );
    default:
      return (
        <figure className={`relative px-[3cqw] text-center ${className}`} style={text}>
          <span aria-hidden className="absolute -right-[4cqw] -top-[6cqw] text-[12cqw] leading-none" style={{ color: accentMix(70, "transparent"), fontFamily: "Georgia, serif" }}>”</span>
          <blockquote className="leading-[1.15] text-stone-700" style={{ fontSize: fs(msg, 7) }}>{msg}</blockquote>
        </figure>
      );
  }
}

function Sticker({ emoji, className }: { emoji: string; className: string }) {
  return <span aria-hidden className={`pointer-events-none absolute z-20 select-none text-[9cqw] drop-shadow-[0_2px_2px_rgba(0,0,0,.25)] ${className}`}>{emoji}</span>;
}

/** Recipes for prints with a separate blessing (collage / single shots, or a polaroid without a stamped blessing). */
const PRINT_RECIPES: { mount: Mount; tilt: number; style: Style; order: "photo-first" | "words-first"; photoAlign: string; wordsAlign: string; tiltWords: number; maxH: string }[] = [
  { mount: "corners", tilt: -1, style: "quote", order: "photo-first", photoAlign: "self-center", wordsAlign: "self-center", tiltWords: 0, maxH: "max-h-[60cqw]" },
  { mount: "tape", tilt: 2, style: "note", order: "words-first", photoAlign: "self-end", wordsAlign: "self-start", tiltWords: -4, maxH: "max-h-[54cqw]" },
  { mount: "pin", tilt: -2.5, style: "bubble", order: "photo-first", photoAlign: "self-end", wordsAlign: "self-start", tiltWords: 0, maxH: "max-h-[58cqw]" },
  { mount: "corners", tilt: 1.5, style: "card", order: "words-first", photoAlign: "self-center", wordsAlign: "self-center", tiltWords: 2, maxH: "max-h-[54cqw]" },
  { mount: "tape", tilt: 0, style: "ribbon", order: "photo-first", photoAlign: "self-center", wordsAlign: "self-center", tiltWords: -5, maxH: "max-h-[66cqw]" },
  { mount: "tapes", tilt: 2, style: "plain", order: "photo-first", photoAlign: "self-start", wordsAlign: "self-end", tiltWords: -3, maxH: "max-h-[58cqw]" },
];

/** Names shown to guests who pick their own album page (same order as the recipes). */
export const PRINT_STYLE_NAMES = ["📜 ציטוט", "📝 פתק צהוב", "💬 בועת דיבור", "📓 דף מחברת", "🎀 סרט", "✍️ כתב יד בצד"];
export const POLAROID_STYLE_NAMES = ["🩹 באמצע עם סלוטייפ", "📌 ימינה עם נעץ", "✨ שמאלה עם מדבקות", "📷 פינות צילום"];

/** Polaroids whose blessing is written on the print (or that have no blessing) use the polaroid recipes. */
export const usesPolaroidRecipes = (s: Pick<PhotoSession, "layout_mode" | "blessing_image_url" | "guest_message">) =>
  s.layout_mode === "polaroid" && (!!s.blessing_image_url || !s.guest_message?.trim());

/** Recipes for polaroids whose blessing is already written on the print. */
const POLAROID_RECIPES: { mount: Mount; tilt: number; align: string; width: string; stickers: [string, string][] }[] = [
  { mount: "tape", tilt: -2, align: "self-center", width: "w-[74cqw]", stickers: [] },
  { mount: "pin", tilt: 4, align: "self-start", width: "w-[68cqw]", stickers: [["0", "bottom-[2cqw] left-[4cqw] rotate-[-12deg]"]] },
  { mount: "tapes", tilt: -3.5, align: "self-end", width: "w-[68cqw]", stickers: [["1", "top-[1cqw] right-[5cqw] rotate-[10deg]"], ["2", "bottom-[4cqw] right-[8cqw] rotate-[-8deg] text-[7cqw]"]] },
  { mount: "corners", tilt: 1.5, align: "self-center", width: "w-[66cqw]", stickers: [["3", "top-[3cqw] left-[6cqw] rotate-[14deg] text-[7cqw]"], ["4", "bottom-[1cqw] right-[42%]"]] },
];

export default function PhotoPage({ s, n, config, onDownload }: { s: PhotoSession; n: number; config: BoothConfig; onDownload: (s: PhotoSession) => void }) {
  const img = displayImage(s)!;
  const time = new Date(s.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  const font = `"${config.blessing_font}", cursive`;
  const msg = s.guest_message?.trim() || "";
  const stamped = usesPolaroidRecipes(s);
  const slot = typeof s.album_style === "number" && s.album_style >= 0 ? s.album_style : n - 1;
  const h = hash(s.id);
  const stickers = themeOf(config).stickers;
  const pick = (k: string) => stickers[(h + Number(k) * 5) % stickers.length];

  let body: ReactNode;
  if (stamped) {
    const r = POLAROID_RECIPES[slot % POLAROID_RECIPES.length];
    body = (
      <div className="relative flex min-h-0 w-full flex-1 flex-col justify-center">
        <Mounted mount={r.mount} tilt={r.tilt} print={false} className={r.align}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt="" loading="lazy" className={`block max-h-[96cqw] ${r.width} object-contain`} style={{ boxShadow: SHADOW }} />
        </Mounted>
        {r.stickers.map(([k, pos]) => <Sticker key={k} emoji={pick(k)} className={pos} />)}
      </div>
    );
  } else {
    const r = PRINT_RECIPES[slot % PRINT_RECIPES.length];
    const photo = (
      <Mounted key="p" mount={r.mount} tilt={r.tilt} print className={`${r.photoAlign} max-w-[80cqw]`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" loading="lazy" className={`block ${r.maxH} max-w-full object-contain`} />
      </Mounted>
    );
    const words = msg ? (
      <Blessing key="w" kind={r.style} msg={msg} font={font} tilt={r.tiltWords}
        className={`${r.wordsAlign} ${r.style === "ribbon" ? "-mt-[7cqw]" : ""}`} />
    ) : (
      <span key="w" aria-hidden className="self-center text-[5cqw] tracking-[2cqw]" style={{ color: accentMix(60, "#d6d3d1") }}>✦✦✦</span>
    );
    body = (
      <div className="relative flex min-h-0 w-full flex-1 flex-col justify-evenly gap-[5cqw]">
        {r.order === "photo-first" ? [photo, words] : [words, photo]}
        {r.style === "bubble" && <Sticker emoji={pick("0")} className="bottom-[16cqw] left-[7cqw] rotate-[-10deg]" />}
        {r.style === "card" && <Sticker emoji={pick("1")} className="right-[5cqw] top-[7cqw] rotate-[12deg] text-[7cqw]" />}
      </div>
    );
  }

  return (
    <div className="relative flex size-full flex-col items-center px-[7cqw] pb-[12cqw] pt-[10cqw]" dir="rtl">
      {/* running head */}
      <p className="absolute inset-x-[10cqw] top-[3.2cqw] flex items-center justify-center gap-[1.4cqw] truncate text-center text-[2.6cqw] tracking-normal text-stone-400" style={{ fontFamily: "var(--font), Heebo, sans-serif" }}>
        {config.logo_image_url && (
          // eslint-disable-next-line @next/next/no-img-element -- public Storage logo, sized in cqw
          <img src={config.logo_image_url} alt="" className="h-[4.4cqw] w-auto max-w-[22cqw] object-contain opacity-90" />
        )}
        <span className="truncate">{config.event_title}</span>
      </p>

      {body}

      {/* footer: time · page number · download */}
      <div className="absolute inset-x-[6cqw] bottom-[3.2cqw] grid grid-cols-3 items-center text-[3cqw] text-stone-400">
        <span className="text-right tabular-nums" dir="ltr">{time}</span>
        <span className="text-center font-semibold tabular-nums text-stone-500" style={{ fontFamily: "Georgia, 'Frank Ruhl Libre', serif" }}>— {n} —</span>
        <span className="flex justify-end">
          <button onClick={(e) => { e.stopPropagation(); onDownload(s); }} aria-label={`הורדת תמונה ${n}`}
            className="relative z-30 flex items-center gap-[1cqw] rounded-full border border-stone-300/70 bg-white/60 px-[2.6cqw] py-[1cqw] text-stone-500 transition hover:bg-white">
            <Download className="size-[3.4cqw]" /> הורדה
          </button>
        </span>
      </div>
    </div>
  );
}
