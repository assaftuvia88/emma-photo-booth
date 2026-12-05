"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoothConfig, DIMENSIONS } from "@/lib/config";
import { drawComposition, ensureFonts, Img, loadImage, makeSamplePhotos } from "@/lib/compose";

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
  const [overlay, setOverlay] = useState<Img | null>(null);
  const [fontTick, setFontTick] = useState(0);
  const [W, H] = DIMENSIONS[config.aspect_ratio];
  const imgs = photos?.length ? photos : samples;

  useEffect(() => {
    let alive = true;
    if (config.frame_style === "custom_png" && config.custom_overlay_url) {
      loadImage(config.custom_overlay_url).then((im) => alive && setOverlay(im)).catch(() => alive && setOverlay(null));
    } else setOverlay(null);
    return () => { alive = false; };
  }, [config.frame_style, config.custom_overlay_url]);

  // make sure the chosen web fonts are loaded before drawing text on the canvas
  useEffect(() => {
    ensureFonts(config.font_family, config.blessing_font).then(() => setFontTick((t) => t + 1));
  }, [config.font_family, config.blessing_font]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !imgs) return;
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    if (ctx) drawComposition(ctx, config, imgs, overlay, { blessing });
  }, [config, imgs, overlay, W, H, fontTick, blessing]);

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
