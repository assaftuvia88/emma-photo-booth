"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoothConfig, DIMENSIONS } from "@/lib/config";
import { drawComposition, ensureFonts, Img, loadImage, makeSamplePhotos, photoLogoUrl } from "@/lib/compose";

let SAMPLES: Img[] | null = null;
const samplePhotos = () => (SAMPLES ??= makeSamplePhotos());

/**
 * Renders a design at full output resolution and scales it down with CSS.
 * Uses sample portraits unless real `photos` are passed; `blessing` previews the polaroid caption.
 */
export default function CompositionCanvas({ config, photos, blessing, className = "" }: {
  config: BoothConfig; photos?: Img[] | null; blessing?: string; className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const samples = useMemo<Img[] | null>(() => (typeof document === "undefined" ? null : samplePhotos()), []);
  const [loaded, setLoaded] = useState<{ url: string; img: Img | null } | null>(null);
  const [fontTick, setFontTick] = useState(0);
  const [W, H] = DIMENSIONS[config.aspect_ratio];
  const imgs = photos?.length ? photos : samples;

  // the overlay PNG, only while it belongs to the current design (derived, so no reset in an effect is needed)
  const overlayUrl = config.frame_style === "custom_png" ? config.custom_overlay_url : null;
  const overlay = overlayUrl && loaded?.url === overlayUrl ? loaded.img : null;
  // the design's background image (same derived-state pattern)
  const bgUrl = config.bg_image_url;
  const [bgLoaded, setBgLoaded] = useState<{ url: string; img: Img | null } | null>(null);
  const background = bgUrl && bgLoaded?.url === bgUrl ? bgLoaded.img : null;
  useEffect(() => {
    if (!bgUrl) return;
    let alive = true;
    loadImage(bgUrl)
      .then((img) => { if (alive) setBgLoaded({ url: bgUrl, img }); })
      .catch(() => { if (alive) setBgLoaded({ url: bgUrl, img: null }); });
    return () => { alive = false; };
  }, [bgUrl]);

  // the event logo stamped on the photo (same derived-state pattern)
  const logoUrl = photoLogoUrl(config);
  const [logoLoaded, setLogoLoaded] = useState<{ url: string; img: Img | null } | null>(null);
  const logo = logoUrl && logoLoaded?.url === logoUrl ? logoLoaded.img : null;
  useEffect(() => {
    if (!logoUrl) return;
    let alive = true;
    loadImage(logoUrl)
      .then((img) => { if (alive) setLogoLoaded({ url: logoUrl, img }); })
      .catch(() => { if (alive) setLogoLoaded({ url: logoUrl, img: null }); });
    return () => { alive = false; };
  }, [logoUrl]);

  useEffect(() => {
    if (!overlayUrl) return;
    let alive = true;
    loadImage(overlayUrl)
      .then((img) => { if (alive) setLoaded({ url: overlayUrl, img }); })
      .catch(() => { if (alive) setLoaded({ url: overlayUrl, img: null }); });
    return () => { alive = false; };
  }, [overlayUrl]);

  // make sure the chosen web fonts are loaded before drawing text on the canvas
  useEffect(() => {
    ensureFonts(config.font_family, config.blessing_font).then(() => setFontTick((t) => t + 1));
  }, [config.font_family, config.blessing_font]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !imgs) return;
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    if (ctx) drawComposition(ctx, config, imgs, overlay, { blessing, background, logo });
  }, [config, imgs, overlay, W, H, fontTick, blessing, background, logo]);

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      className={`h-auto w-full rounded-lg shadow-xl ${className}`}
      style={{ aspectRatio: `${W} / ${H}` }}
    />
  );
}
