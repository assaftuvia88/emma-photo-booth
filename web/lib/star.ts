"use client";
/**
 * "Star" photos: the guest stands next to a star, or becomes the star (cape + sky …).
 *
 * Every template has up to three images (bg, back overlay, front overlay) and a target `box`
 * (where the guest's body belongs: horizontal centre, floor line and body height, all 0..1 of the template).
 * The AI person mask (lib/segment.ts) cuts the guest out of the camera frame:
 *  - live: the guest is drawn where they really stand, the box is outlined and the booth says
 *    "come closer / step back / move ⬅️ ➡️" until they fit;
 *  - capture: the cut-out is scaled and moved so the body fills the box exactly (within sane limits).
 */
import type { StarBox, StarTemplate } from "./config";
import { Img, loadImage } from "./compose";
import type { PersonMask } from "./segment";

export interface StarImages { bg: Img | null; back: Img | null; front: Img | null; w: number; h: number }

const imgCache = new Map<string, Promise<Img | null>>();
const load = (url: string | null) => {
  if (!url) return Promise.resolve(null);
  let p = imgCache.get(url);
  if (!p) { p = loadImage(url).catch(() => null); imgCache.set(url, p); }
  return p;
};

/** The template's layers; its size follows the background (or the first overlay), at most 1800 px wide. */
export async function loadStar(t: StarTemplate): Promise<StarImages> {
  const [bg, back, front] = await Promise.all([load(t.bg), load(t.back), load(t.front)]);
  const ref = bg ?? back ?? front;
  const aspect = ref ? ref.w / ref.h : 3 / 2;
  const w = Math.min(1800, ref?.w ?? 1800);
  return { bg, back, front, w, h: Math.round(w / aspect) };
}

/** Where the box is in pixels of a w×h template (body ≈ 0.42 × its height wide). */
export function boxRect(box: StarBox, w: number, h: number) {
  const bh = box.h * h, bw = bh * 0.42;
  return { x: box.cx * w - bw / 2, y: box.bottom * h - bh, w: bw, h: bh };
}

/** Bounding box of the person in a mask (0..1 of the frame), or null when nobody is there. */
export function personBox(mask: PersonMask): { x: number; y: number; w: number; h: number } | null {
  const { data, w, h } = mask;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] > 140) {
        n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (n < w * h * 0.01) return null; // fewer than 1% of the pixels: nobody (or just a hand)
  return { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
}

/** The mask as an alpha image (white, mask in the alpha channel) for "destination-in" cut-outs. */
function maskCanvas(mask: PersonMask): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = mask.w; c.height = mask.h;
  const ctx = c.getContext("2d")!;
  const id = ctx.createImageData(mask.w, mask.h);
  for (let i = 0; i < mask.data.length; i++) {
    // a gentle ramp around 0.5 keeps the edge soft but tight
    const v = Math.min(255, Math.max(0, (mask.data[i] - 90) * 2.4));
    id.data[i * 4] = 255; id.data[i * 4 + 1] = 255; id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = v;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

/** The guest cut out of a frame (same size as the frame), optionally mirrored. */
function cutOut(frame: CanvasImageSource, fw: number, fh: number, mask: PersonMask, mirror: boolean, scale = 1): HTMLCanvasElement {
  const w = Math.round(fw * scale), h = Math.round(fh * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(frame, 0, 0, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  ctx.imageSmoothingQuality = "high";
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(maskCanvas(mask), 0, 0, w, h);
  return c;
}

/** Camera frame → template mapping (cover-fit, centred): frame point (fx,fy in 0..1) → template px. */
function coverMap(fw: number, fh: number, tw: number, th: number) {
  const k = Math.max(tw / fw, th / fh);
  const dw = fw * k, dh = fh * k;
  return { k, ox: (tw - dw) / 2, oy: (th - dh) / 2, dw, dh };
}

function drawCover(ctx: CanvasRenderingContext2D, img: Img, w: number, h: number) {
  const k = Math.max(w / img.w, h / img.h);
  ctx.drawImage(img.el, (w - img.w * k) / 2, (h - img.h * k) / 2, img.w * k, img.h * k);
}

export type StarHint = { text: string; ok: boolean; arrow?: "left" | "right" | "closer" | "back" };

/**
 * Where to go, comparing the guest (mask box, in the MIRRORED view they see) with the template box.
 * Directions are screen directions with arrows (in a mirror, "move to the ⬅️" works without thinking).
 */
export function starHint(pb: ReturnType<typeof personBox>, box: StarBox, fw: number, fh: number, tw: number, th: number): StarHint {
  if (!pb) return { text: "עמדו מול המצלמה 🙂", ok: false };
  const m = coverMap(fw, fh, tw, th);
  // mirrored: x → 1 - x
  const px = (1 - (pb.x + pb.w / 2)) * m.dw + m.ox, ph = pb.h * m.dh;
  const b = boxRect(box, tw, th);
  const size = ph / b.h;
  const dx = (px - (b.x + b.w / 2)) / b.w;
  if (size < 0.8) return { text: "התקרבו למצלמה 👣", ok: false, arrow: "closer" };
  if (size > 1.25) return { text: "התרחקו קצת אחורה 👣", ok: false, arrow: "back" };
  if (dx > 0.35) return { text: "זוזו לכיוון החץ", ok: false, arrow: "left" };
  if (dx < -0.35) return { text: "זוזו לכיוון החץ", ok: false, arrow: "right" };
  return { text: "מושלם! תישארו ככה ✨", ok: true };
}

/**
 * Live view: template + the guest where they really stand (mirrored, like a mirror) + the target box outline.
 * Drawn into `out` (sized by the caller). Returns the hint.
 */
export function drawStarLive(out: HTMLCanvasElement, s: StarImages, t: StarTemplate, video: HTMLVideoElement, mask: PersonMask | null): StarHint {
  const ctx = out.getContext("2d")!;
  const W = out.width, H = out.height;
  ctx.clearRect(0, 0, W, H);
  if (s.bg) drawCover(ctx, s.bg, W, H); else { ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); drawCoverRaw(ctx, video, video.videoWidth, video.videoHeight, W, H); ctx.restore(); }
  if (s.back) ctx.drawImage(s.back.el, 0, 0, W, H);
  const fw = video.videoWidth, fh = video.videoHeight;
  if (mask && fw) {
    const m = coverMap(fw, fh, W, H);
    const cut = cutOut(video, fw, fh, mask, true, Math.min(1, 960 / fw));
    ctx.drawImage(cut, m.ox, m.oy, m.dw, m.dh);
  } else if (!s.bg && fw) {
    // no mask yet and no scene: the plain camera is already the background
  }
  if (s.front) ctx.drawImage(s.front.el, 0, 0, W, H);
  // target outline: a rounded "body" shape where the guest should be
  const b = boxRect(t.box, W, H);
  const hint = mask && fw ? starHint(personBox(mask), t.box, fw, fh, W, H) : { text: "עמדו בתוך הקו המקווקו 👣", ok: false };
  ctx.save();
  ctx.setLineDash([W * 0.012, W * 0.008]);
  ctx.lineWidth = Math.max(3, W * 0.004);
  ctx.strokeStyle = hint.ok ? "rgba(74,222,128,.95)" : "rgba(255,255,255,.9)";
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 6;
  const hr = b.w * 0.36; // head
  ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + hr, hr, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(b.x, b.y + hr * 2.1, b.w, b.h - hr * 2.1, b.w * 0.3); ctx.stroke();
  ctx.restore();
  return hint;
}

function drawCoverRaw(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, w: number, h: number) {
  if (!sw || !sh) return;
  const k = Math.max(w / sw, h / sh);
  ctx.drawImage(src, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
}

/**
 * The final star photo from one (un-mirrored) camera frame: the guest is cut out and fitted into the box
 * (scale limited to 0.6–1.7× so nobody looks stretched). Without a mask, the frame itself is used under the overlays.
 */
export function composeStar(frame: Img, mask: PersonMask | null, s: StarImages, t: StarTemplate): Img {
  const c = document.createElement("canvas");
  c.width = s.w; c.height = s.h;
  const ctx = c.getContext("2d")!;
  const pb = mask ? personBox(mask) : null;
  if (s.bg) drawCover(ctx, s.bg, s.w, s.h); else drawCover(ctx, frame, s.w, s.h);
  if (s.back) ctx.drawImage(s.back.el, 0, 0, s.w, s.h);
  if (mask && pb && s.bg) {
    const cut = cutOut(frame.el, frame.w, frame.h, mask, false);
    const b = boxRect(t.box, s.w, s.h);
    // un-mirrored final: the box is in template coordinates, the person box in frame coordinates
    const personH = pb.h * frame.h;
    const k = Math.min(1.7, Math.max(0.6, b.h / personH));
    const pcx = (pb.x + pb.w / 2) * frame.w, pBottom = (pb.y + pb.h) * frame.h;
    const dx = b.x + b.w / 2 - pcx * k, dy = b.y + b.h - pBottom * k;
    ctx.drawImage(cut, dx, dy, frame.w * k, frame.h * k);
  } else if (s.bg) {
    // the AI did not find anyone: keep the moment anyway (camera photo in the frame of the scene)
    drawCover(ctx, frame, s.w, s.h);
  }
  // (no scene background: the camera picture itself is the background, the guest stays where they stood)
  if (s.front) ctx.drawImage(s.front.el, 0, 0, s.w, s.h);
  return { el: c, w: c.width, h: c.height };
}

/**
 * Suggests the box for a new template ("analyse"): with a cut-out star (a transparent overlay) the guest stands
 * beside it at the same height; with a photo background the AI finds the person in it; otherwise a sensible centre.
 */
export async function suggestBox(s: StarImages, kind: StarTemplate["kind"], findPeople: ((img: Img) => Promise<{ x: number; y: number; w: number; h: number } | null>) | null): Promise<StarBox> {
  const W = s.w, H = s.h;
  let star: { x: number; y: number; w: number; h: number } | null = null;
  const alphaBox = (img: Img) => {
    const c = document.createElement("canvas");
    const k = Math.min(1, 300 / img.w);
    c.width = Math.round(img.w * k); c.height = Math.round(img.h * k);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img.el, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x: x0 / c.width, y: y0 / c.height, w: (x1 - x0 + 1) / c.width, h: (y1 - y0 + 1) / c.height };
  };
  if (kind === "with") {
    const layer = s.front ?? s.back;
    if (layer) star = alphaBox(layer);
    if (!star && s.bg && findPeople) star = await findPeople(s.bg).catch(() => null);
    if (star) {
      // stand beside the star, on the side with more room, same height and floor line
      const room = star.x > 1 - (star.x + star.w) ? "left" : "right";
      const bw = (star.h * H * 0.42) / W;
      const cx = room === "left" ? Math.max(bw / 2 + 0.02, star.x - bw * 0.65) : Math.min(1 - bw / 2 - 0.02, star.x + star.w + bw * 0.65);
      return { cx, bottom: Math.min(1, star.y + star.h), h: Math.min(1, star.h * 0.98) };
    }
    return { cx: 0.3, bottom: 0.98, h: 0.75 };
  }
  // "you are the star": the costume overlay shows where the body goes
  const layer = s.back ?? s.front;
  const o = layer ? alphaBox(layer) : null;
  if (o) return { cx: o.x + o.w / 2, bottom: Math.min(1, o.y + o.h * 1.05), h: Math.min(1, o.h * 1.1) };
  return { cx: 0.5, bottom: 0.98, h: 0.8 };
}

/** Finds the people in a still image with the shared AI segmenter (for the admin "analyse" button). */
export async function findPeopleWith(seg: import("@mediapipe/tasks-vision").ImageSegmenter, segmentFrame: (s: typeof seg, c: HTMLCanvasElement, p: null) => PersonMask | null, img: Img) {
  const c = document.createElement("canvas");
  const k = Math.min(1, 640 / img.w);
  c.width = Math.round(img.w * k); c.height = Math.round(img.h * k);
  c.getContext("2d")!.drawImage(img.el, 0, 0, c.width, c.height);
  const m = segmentFrame(seg, c, null);
  return m ? personBox(m) : null;
}
