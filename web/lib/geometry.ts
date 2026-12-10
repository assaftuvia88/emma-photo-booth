/**
 * Layout geometry shared by the /admin live preview and the /booth final render,
 * so the preview is pixel-identical to what guests receive.
 */
import { BoothConfig, DIMENSIONS } from "./config";

export interface Rect { x: number; y: number; w: number; h: number }

export interface Geometry {
  W: number; H: number;
  B: number; G: number; R: number;
  slots: Rect[];
  banner: Rect | null;
  pad: number;
  title: { text: string; size: number; cy: number } | null;
  subtitle: { text: string; size: number; cy: number } | null;
}

/** round-half-up */
export const rnd = (x: number) => Math.floor(x + 0.5);

export function computeGeometry(c: BoothConfig): Geometry {
  const [W, H] = DIMENSIONS[c.aspect_ratio] ?? DIMENSIONS["3:2"];
  // the border may take at most 30% of the short side, so the inner box always has room (sanitizer max is 300)
  const B = Math.min(Math.max(0, c.border_width | 0), Math.floor(Math.min(W, H) * 0.3));
  const G = Math.max(0, c.photo_gap | 0);
  const R = Math.max(0, c.corner_radius | 0);

  const title = (c.photo_title ?? c.event_title ?? "").trim();
  const sub = (c.photo_subtitle ?? c.event_subtitle ?? "").trim();
  const ix0 = B, iy0 = B, ix1 = W - B, iy1 = H - B;
  const maxBanner = rnd((iy1 - iy0) * 0.6);

  /** text block metrics for a given title size */
  const text = (F: number) => {
    const subSize = rnd(F * 0.55);
    const titleH = title ? rnd(F * 1.25) : 0;
    const subH = sub ? rnd(subSize * 1.3) : 0;
    const lineGap = title && sub ? rnd(F * 0.2) : 0;
    const pad = rnd(F * 0.35);
    return { F, subSize, titleH, subH, lineGap, pad, textH: titleH + lineGap + subH };
  };
  let t = text(Math.max(12, c.font_size | 0));
  // a huge title on a small inner box: shrink the type until the banner (capped at 60% of the box) holds it
  while (t.textH > 0 && t.textH + 2 * t.pad > maxBanner && t.F > 12) t = text(Math.max(12, Math.floor(t.F * 0.9)));
  const { F, subSize, titleH, subH, lineGap, pad, textH } = t;

  let bannerH = textH > 0 ? textH + 2 * pad : 0;
  if (c.layout_mode === "polaroid") bannerH = Math.max(bannerH, rnd(H * 0.24));
  bannerH = Math.min(bannerH, maxBanner);

  // gaps never eat more than a quarter of the photo space (only binds for extreme border/gap combinations)
  const free = iy1 - iy0 - bannerH;
  const bannerGap = bannerH > 0 ? Math.min(G, Math.floor(free * 0.25)) : 0;
  const area: Rect = { x: ix0, y: iy0, w: ix1 - ix0, h: Math.max(1, free - bannerGap) };
  const gapY = (rows: number) => Math.min(G, Math.floor((area.h * 0.5) / (rows - 1)));
  const gapX = Math.min(G, Math.floor(area.w * 0.5));

  // slot sizes are floored so the slots never spill past the photo area into the banner or the border
  const slots: Rect[] = [];
  if (c.layout_mode === "strip_3") {
    const g = gapY(3);
    const h = Math.max(1, Math.floor((area.h - 2 * g) / 3));
    for (let i = 0; i < 3; i++) slots.push({ x: area.x, y: area.y + i * (h + g), w: area.w, h });
  } else if (c.layout_mode === "collage_2x2") {
    const gy = gapY(2);
    const w = Math.max(1, Math.floor((area.w - gapX) / 2));
    const h = Math.max(1, Math.floor((area.h - gy) / 2));
    for (let i = 0; i < 4; i++) {
      // RTL reading order: shot 1 top-right, shot 2 top-left, shot 3 bottom-right, shot 4 bottom-left
      const x = i % 2 === 0 ? area.x + area.w - w : area.x;
      const y = area.y + Math.floor(i / 2) * (h + gy);
      slots.push({ x, y, w, h });
    }
  } else {
    slots.push(area);
  }

  let banner: Rect | null = null;
  let titleInfo: Geometry["title"] = null;
  let subInfo: Geometry["subtitle"] = null;
  if (bannerH > 0) {
    banner = { x: ix0, y: iy1 - bannerH, w: ix1 - ix0, h: bannerH };
    const top = banner.y + rnd((bannerH - textH) / 2);
    if (title) titleInfo = { text: title, size: F, cy: top + rnd(titleH / 2) };
    if (sub) subInfo = { text: sub, size: subSize, cy: top + titleH + lineGap + rnd(subH / 2) };
  }

  return { W, H, B, G, R, slots, banner, pad, title: titleInfo, subtitle: subInfo };
}

/** Deterministic LCG so confetti is identical in preview and final output. */
export function lcg(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296;
    return a / 4294967296;
  };
}

export const CONFETTI_COLORS = ["#F48FB1", "#81D4FA", "#FFD54F", "#A5D6A7", "#CE93D8"];
export const CONFETTI_SEED = 20240613;
