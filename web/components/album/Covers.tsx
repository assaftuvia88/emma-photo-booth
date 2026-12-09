"use client";
import { AlbumCover } from "@/lib/config";

/** Sizes use container-query units (cqw) so the cover scales with the book page. */

/** Bookbinding finish shared by every cover: a hinge groove along the spine and a soft light sheen. */
function Binding({ spine }: { spine: "right" | "left" }) {
  const r = spine === "right";
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(90% 70% at 20% 10%, rgba(255,255,255,.14), transparent 60%)" }} />
      <div aria-hidden className={`pointer-events-none absolute inset-y-0 ${r ? "right-0" : "left-0"} w-[7cqw]`}
        style={{ background: `linear-gradient(to ${r ? "left" : "right"}, rgba(0,0,0,.38), rgba(0,0,0,.08) 45%, rgba(255,255,255,.10) 60%, rgba(0,0,0,.10) 75%, transparent)` }} />
    </>
  );
}
/** The event logo on a cover, sized with the page. */
function CoverLogo({ src, h = 16 }: { src: string; h?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- public Storage image, sized in cqw
  return <img src={src} alt="" className="relative w-auto max-w-[62cqw] object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,.35)]" style={{ height: `${h}cqw` }} />;
}

const emboss = "0 1px 0 rgba(0,0,0,.35), 0 -1px 0 rgba(255,255,255,.08)";

const linen = (bg: string) =>
  `repeating-linear-gradient(45deg, rgba(255,255,255,.035) 0 2px, transparent 2px 6px), repeating-linear-gradient(-45deg, rgba(0,0,0,.04) 0 2px, transparent 2px 7px), ${bg}`;

export function FrontCover({ cover, title, subtitle, logo }: { cover: AlbumCover; title: string; subtitle: string; logo?: string | null }) {
  const t = cover.title.trim() || title;
  const st = cover.subtitle.trim() || subtitle;
  const font = `"${cover.font_family}", serif`;

  if (cover.style === "photo" && cover.image_url) {
    return (
      <div className="relative size-full overflow-hidden" style={{ background: cover.bg_color, containerType: "inline-size" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cover.image_url} alt="" className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${cover.bg_color}F2 0%, ${cover.bg_color}80 35%, transparent 65%)` }} />
        <Binding spine="right" />
        <div className="absolute inset-x-0 bottom-0 p-[7cqw] text-center" style={{ color: cover.text_color, fontFamily: font, textShadow: emboss }}>
          {logo && <div className="mb-[3cqw] flex justify-center"><CoverLogo src={logo} h={14} /></div>}
          <div className="mx-auto mb-[3cqw] h-[0.6cqw] w-[18cqw]" style={{ background: cover.accent_color }} />
          <h1 className="text-[11cqw] leading-[1.05]">{t}</h1>
          {st && <p className="mt-[2cqw] text-[4.5cqw] opacity-90">{st}</p>}
        </div>
      </div>
    );
  }

  if (cover.style === "minimal") {
    return (
      <div className="relative size-full" style={{ background: cover.bg_color, color: cover.text_color, fontFamily: font, containerType: "inline-size" }}>
        <Binding spine="right" />
        <div className="relative flex size-full flex-col items-center justify-center gap-[4cqw] p-[10cqw] text-center">
          {logo && <CoverLogo src={logo} h={18} />}
          <h1 className="text-[11cqw] leading-[1.05]">{t}</h1>
          <div className="h-[0.4cqw] w-[30cqw]" style={{ background: cover.accent_color }} />
          {st && <p className="text-[4.5cqw] opacity-85">{st}</p>}
        </div>
      </div>
    );
  }

  // classic: linen texture, double gold frame, optional framed photo
  return (
    <div className="relative size-full" style={{ background: linen(cover.bg_color), color: cover.text_color, fontFamily: font, containerType: "inline-size" }}>
      <Binding spine="right" />
      <div className="absolute inset-[4.5cqw] rounded-[1.5cqw] border-[0.7cqw]" style={{ borderColor: cover.accent_color }} />
      <div className="absolute inset-[6.5cqw] rounded-[1cqw] border-[0.3cqw]" style={{ borderColor: cover.accent_color }} />
      <div className="relative flex size-full flex-col items-center justify-center gap-[3.5cqw] p-[14cqw] text-center">
        {cover.image_url ? (
          <div className="aspect-[4/5] w-[52cqw] overflow-hidden rounded-t-full border-[0.8cqw] shadow-lg" style={{ borderColor: cover.accent_color }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover.image_url} alt="" className="size-full object-cover" />
          </div>
        ) : logo ? null : (
          <span className="text-[9cqw]" style={{ color: cover.accent_color, textShadow: emboss }}>✦</span>
        )}
        {logo && <CoverLogo src={logo} h={cover.image_url ? 11 : 20} />}
        <h1 className="text-[10cqw] leading-[1.08]" style={{ textShadow: emboss }}>{t}</h1>
        {st && <p className="text-[4.5cqw] opacity-90">{st}</p>}
        <span className="flex items-center gap-[2cqw] text-[4cqw]" style={{ color: cover.accent_color }}>
          <span className="h-[0.3cqw] w-[10cqw]" style={{ background: cover.accent_color }} />❦<span className="h-[0.3cqw] w-[10cqw]" style={{ background: cover.accent_color }} />
        </span>
      </div>
    </div>
  );
}

export function BackCover({ cover, title, logo }: { cover: AlbumCover; title: string; logo?: string | null }) {
  return (
    <div className="relative size-full" style={{ background: linen(cover.bg_color), color: cover.text_color, fontFamily: `"${cover.font_family}", serif`, containerType: "inline-size" }}>
      <Binding spine="left" />
      <div className="absolute inset-[5cqw] rounded-[1.2cqw] border-[0.3cqw] opacity-60" style={{ borderColor: cover.accent_color }} />
      <div className="relative flex size-full flex-col items-center justify-center gap-[4cqw] p-[12cqw] text-center" style={{ textShadow: emboss }}>
        {logo ? <CoverLogo src={logo} h={14} /> : <span className="text-[7cqw]" style={{ color: cover.accent_color }}>✦</span>}
        <p className="text-[7.5cqw] leading-snug">{cover.back_text}</p>
        <p className="text-[3.8cqw] opacity-70">{cover.title.trim() || title}</p>
      </div>
    </div>
  );
}
