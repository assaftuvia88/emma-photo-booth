/** Shared canvas renderer: used by /admin (live preview) and /booth (final output). */
import { drawBlessingFrame, photoShapePath, strokable } from "./shapes";
import { BOLD_FONTS, BoothConfig } from "./config";
import { CONFETTI_COLORS, CONFETTI_SEED, computeGeometry, lcg, Rect, rnd } from "./geometry";

export interface Img { el: CanvasImageSource; w: number; h: number }

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** stroke drawn fully inside the rect */
function strokeInside(ctx: CanvasRenderingContext2D, s: Rect, r: number, width: number, color: string) {
  if (width <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  const h = width / 2;
  roundRectPath(ctx, s.x + h, s.y + h, s.w - width, s.h - width, Math.max(0, r - h));
  ctx.stroke();
  ctx.restore();
}

export function fontWeight(family: string, bold: boolean) {
  return bold && (BOLD_FONTS as string[]).includes(family) ? 700 : 400;
}

export interface DrawOptions {
  /** Guest blessing to write on the polaroid caption strip (polaroid layout only). */
  blessing?: string | null;
  /** The design's background image (cfg.bg_image_url, loaded by the caller): behind photos + text box. */
  background?: Img | null;
  /** The event logo (cfg.logo_image_url when cfg.logo_on_photo), placed in proportion to the design. */
  logo?: Img | null;
}

/** The logo URL to stamp on photos for this design, if any. */
export const photoLogoUrl = (cfg: Pick<BoothConfig, "logo_image_url" | "logo_on_photo">) =>
  cfg.logo_on_photo !== false && cfg.logo_image_url ? cfg.logo_image_url : null;

/** Loads the design's background image and logo (failures just leave them out). */
export async function loadDecor(cfg: BoothConfig): Promise<Pick<DrawOptions, "background" | "logo">> {
  const lu = photoLogoUrl(cfg);
  const [background, logo] = await Promise.all([
    cfg.bg_image_url ? loadImage(cfg.bg_image_url).catch(() => null) : null,
    lu ? loadImage(lu).catch(() => null) : null,
  ]);
  return { background, logo };
}

/** Logo box (w×h) that fits inside maxW×maxH keeping the logo's proportions. */
function fitLogo(logo: Img, maxW: number, maxH: number) {
  const k = Math.min(maxW / logo.w, maxH / logo.h);
  return { w: rnd(logo.w * k), h: rnd(logo.h * k) };
}

/** Greedy RTL word-wrap that shrinks the font until the text fits the box. */
function fitText(ctx: CanvasRenderingContext2D, text: string, family: string, maxW: number, maxH: number, start: number, maxLines = 4) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  for (let size = start; size >= 14; size -= 2) {
    ctx.font = `400 ${size}px "${family}", cursive`;
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width <= maxW || !cur) cur = t;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    const lh = size * 1.12;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (lines.length <= maxLines && lines.length * lh <= maxH && widest <= maxW) return { lines, size, lh };
  }
  ctx.font = `400 14px "${family}", cursive`;
  return { lines: [text.slice(0, 60)], size: 14, lh: 16 };
}

export function drawComposition(
  ctx: CanvasRenderingContext2D,
  cfg: BoothConfig,
  images: (Img | null)[],
  overlay: Img | null,
  opts: DrawOptions = {},
) {
  const g = computeGeometry(cfg);
  const { W, H, B, R } = g;
  const accent = cfg.accent_color;
  const thin = Math.max(2, rnd(Math.min(W, H) / 400));

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = cfg.bg_color;
  ctx.fillRect(0, 0, W, H);
  // 0. background image (cover) — the text box is drawn solid on top, so it stays readable
  if (opts.background) {
    const bg = opts.background, k = Math.max(W / bg.w, H / bg.h);
    ctx.drawImage(bg.el, (W - bg.w * k) / 2, (H - bg.h * k) / 2, bg.w * k, bg.h * k);
  }
  // 0b. circus stripes in the outer border band
  if (cfg.frame_style === "stripes" && B >= 8) {
    ctx.save();
    const band = new Path2D();
    band.rect(0, 0, W, H);
    band.rect(rnd(B * 0.72), rnd(B * 0.72), W - 2 * rnd(B * 0.72), H - 2 * rnd(B * 0.72));
    ctx.clip(band, "evenodd");
    const sw = Math.max(10, rnd(B * 0.55));
    ctx.fillStyle = cfg.banner_bg_color; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent;
    for (let x = -H; x < W + H; x += sw * 2) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + sw, 0); ctx.lineTo(x + sw + H, H); ctx.lineTo(x + H, H); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // 1. confetti (drawn under everything, so it shows in the margins)
  if (cfg.frame_style === "confetti") {
    const rand = lcg(CONFETTI_SEED);
    const count = rnd((W * H) / 5000);
    const minS = Math.max(8, rnd(B * 0.2));
    const maxS = Math.max(minS + 6, rnd(B * 0.5));
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = rand() * H;
      const s = rnd(minS + rand() * (maxS - minS));
      const kind = Math.floor(rand() * 3);
      const pick = rand(), idx = Math.floor(rand() * CONFETTI_COLORS.length);
      ctx.fillStyle = pick < 0.4 ? accent : CONFETTI_COLORS[idx];
      const cx = rnd(x), cy = rnd(y), hs = rnd(s / 2);
      ctx.beginPath();
      if (kind === 0) ctx.arc(cx, cy, hs, 0, Math.PI * 2);
      else if (kind === 1) ctx.rect(cx - hs, cy - hs, s, s);
      else { ctx.moveTo(cx, cy - hs); ctx.lineTo(cx + hs, cy); ctx.lineTo(cx, cy + hs); ctx.lineTo(cx - hs, cy); ctx.closePath(); }
      ctx.fill();
    }
  }

  // 2. photos
  const shape = cfg.photo_shape ?? "rect";
  g.slots.forEach((s, i) => {
    const rad = Math.min(R, Math.floor(s.w / 2), Math.floor(s.h / 2));
    const cut = photoShapePath(shape, s, rad);
    if (shape !== "rect") {
      // a soft shadow under special cuts lifts them off the background
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = Math.max(6, rnd(Math.min(s.w, s.h) * 0.03)); ctx.shadowOffsetY = Math.max(2, rnd(Math.min(s.w, s.h) * 0.01));
      ctx.fillStyle = cfg.banner_bg_color;
      ctx.fill(cut.path, cut.rule);
      ctx.restore();
    }
    ctx.save();
    ctx.clip(cut.path, cut.rule);
    const im = images.length ? images[i % images.length] : null;
    if (im) {
      const scale = Math.max(s.w / im.w, s.h / im.h);
      const dw = im.w * scale, dh = im.h * scale;
      ctx.drawImage(im.el, s.x + (s.w - dw) / 2, s.y + (s.h - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = cfg.banner_bg_color;
      ctx.fillRect(s.x, s.y, s.w, s.h);
    }
    ctx.restore();
    if (shape === "rect") {
      if (cfg.frame_style === "clean_border") strokeInside(ctx, s, rad, thin * 2, accent);
      if (cfg.frame_style === "double_gold" || cfg.frame_style === "marquee" || cfg.frame_style === "stars" || cfg.frame_style === "sparkles" || cfg.frame_style === "planets") strokeInside(ctx, s, rad, thin, accent);
    } else if (strokable(shape) && cfg.frame_style !== "none" && cfg.frame_style !== "custom_png") {
      ctx.save(); ctx.lineWidth = cfg.frame_style === "clean_border" ? thin * 2 : thin; ctx.strokeStyle = accent; ctx.stroke(cut.path); ctx.restore();
    }
  });

  // 3. banner + texts
  if (g.banner) {
    const b = g.banner;
    const rad = Math.min(R, Math.floor(b.w / 2), Math.floor(b.h / 2));
    ctx.fillStyle = cfg.banner_bg_color;
    roundRectPath(ctx, b.x, b.y, b.w, b.h, rad);
    ctx.fill();
    if (cfg.frame_style === "clean_border") strokeInside(ctx, b, rad, thin * 2, accent);
    if (cfg.frame_style === "double_gold" || cfg.frame_style === "marquee") strokeInside(ctx, b, rad, thin, accent);

    const cx = b.x + b.w / 2;
    const maxW = b.w - 2 * g.pad;
    const logo = opts.logo ?? null;
    ctx.fillStyle = cfg.text_color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    (ctx as CanvasRenderingContext2D & { direction: string }).direction = "rtl";
    const drawLine = (t: { text: string; size: number; cy: number }, bold: boolean, lx = cx, lw = maxW) => {
      let size = t.size;
      const w = fontWeight(cfg.font_family, bold);
      const set = () => (ctx.font = `${w} ${size}px "${cfg.font_family}", sans-serif`);
      set();
      while (ctx.measureText(t.text).width > lw && size > 12) { size -= 2; set(); }
      ctx.fillText(t.text, lx, t.cy);
    };
    const blessing = cfg.layout_mode === "polaroid" ? (opts.blessing ?? "").trim() : "";
    if (blessing) {
      // polaroid caption: handwritten blessing on top, a small footer (logo + event title) underneath
      const both = !!(g.title && g.subtitle);
      const titleBoxH = logo ? rnd(b.h * (both ? 0.34 : 0.3)) : g.title || g.subtitle ? rnd(b.h * (both ? 0.32 : 0.26)) : 0;
      // a decorative card (ticket / lace / ribbon …) behind the handwriting; text stays inside it
      const area = { x: b.x + g.pad * 0.3, y: b.y + g.pad * 0.3, w: b.w - g.pad * 0.6, h: b.h - titleBoxH - g.pad * 0.5 };
      const inner = drawBlessingFrame(ctx, cfg.blessing_frame ?? "none", area, accent, cfg.banner_bg_color);
      const framed = (cfg.blessing_frame ?? "none") !== "none";
      const box = framed ? { y: inner.y, h: inner.h } : { y: b.y + g.pad * 0.6, h: b.h - titleBoxH - g.pad * 1.2 };
      const fit = fitText(ctx, blessing, cfg.blessing_font, framed ? inner.w : maxW, box.h, rnd(b.h * 0.34));
      const top = box.y + (box.h - fit.lines.length * fit.lh) / 2 + fit.lh / 2;
      ctx.fillStyle = cfg.text_color;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      fit.lines.forEach((l, i) => ctx.fillText(l, framed ? inner.x + inner.w / 2 : cx, top + i * fit.lh));
      if (titleBoxH) {
        // footer row: [logo][title / subtitle] centred as one group, sized from the caption strip so it stays in proportion
        const rowCy = b.y + b.h - g.pad * 0.6 - titleBoxH / 2;
        const lb = logo ? fitLogo(logo, maxW * 0.45, titleBoxH * 0.92) : { w: 0, h: 0 };
        const lines = [g.title && { t: g.title.text, bold: true, max: g.title.size }, g.subtitle && { t: g.subtitle.text, bold: false, max: g.subtitle.size }]
          .filter(Boolean) as { t: string; bold: boolean; max: number }[];
        const gap = logo && lines.length ? rnd(titleBoxH * 0.3) : 0;
        const room = maxW - lb.w - gap;
        // first line ~half the strip (less when two lines share it), second line ~70% of the first
        const base = rnd(titleBoxH * (both ? (logo ? 0.36 : 0.42) : logo ? 0.5 : 0.62));
        const fitted = lines.map((l, i) => {
          let size = Math.min(l.max, i ? rnd(base * 0.72) : base);
          const font = () => `${fontWeight(cfg.font_family, l.bold)} ${size}px "${cfg.font_family}", sans-serif`;
          ctx.font = font();
          while (ctx.measureText(l.t).width > room && size > 12) { size -= 2; ctx.font = font(); }
          return { ...l, size, font: font(), w: ctx.measureText(l.t).width };
        });
        const tw = fitted.reduce((m, l) => Math.max(m, l.w), 0);
        const total = lb.w + gap + tw;
        if (logo) ctx.drawImage(logo.el, rnd(cx + total / 2 - lb.w), rnd(rowCy - lb.h / 2), lb.w, lb.h); // RTL: logo first (right)
        if (fitted.length) {
          const lh = fitted.map((l) => l.size * 1.2);
          let y = rowCy - lh.reduce((a2, h2) => a2 + h2, 0) / 2;
          ctx.globalAlpha = 0.75;
          fitted.forEach((l, i) => {
            ctx.font = l.font;
            ctx.fillText(l.t, cx - total / 2 + tw / 2, y + lh[i] / 2);
            y += lh[i];
          });
          ctx.globalAlpha = 1;
        }
      }
    } else if (logo) {
      // logo at the reading start (right), texts centred in the remaining space
      const hasText = !!(g.title || g.subtitle);
      const lb = fitLogo(logo, hasText ? maxW * 0.34 : maxW * 0.8, b.h - g.pad * 1.1);
      if (!hasText) ctx.drawImage(logo.el, rnd(cx - lb.w / 2), rnd(b.y + (b.h - lb.h) / 2), lb.w, lb.h);
      else {
        const gap = rnd(g.pad * 0.8);
        ctx.drawImage(logo.el, rnd(b.x + b.w - g.pad - lb.w), rnd(b.y + (b.h - lb.h) / 2), lb.w, lb.h);
        const tw = maxW - lb.w - gap, tx = b.x + g.pad + tw / 2;
        if (g.title) drawLine(g.title, true, tx, tw);
        if (g.subtitle) drawLine(g.subtitle, false, tx, tw);
      }
    } else {
      if (g.title) drawLine(g.title, true);
      if (g.subtitle) drawLine(g.subtitle, false);
    }
  } else if (opts.logo && g.slots.length) {
    // no text box: a small logo badge in the bottom corner of the photos
    const minX = Math.min(...g.slots.map((s) => s.x)), maxY = Math.max(...g.slots.map((s) => s.y + s.h));
    const m = Math.min(W, H), inset = rnd(m * 0.03);
    const lb = fitLogo(opts.logo, m * 0.26, m * 0.13);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = rnd(m * 0.012);
    ctx.drawImage(opts.logo.el, minX + inset, maxY - inset - lb.h, lb.w, lb.h);
    ctx.restore();
  }

  // 4. double gold outer frame lines
  if (cfg.frame_style === "double_gold" && B >= 8) {
    const o1 = rnd(B * 0.3), w1 = Math.max(2, rnd(B * 0.12));
    const o2 = rnd(B * 0.62), w2 = Math.max(1, rnd(B * 0.05));
    const rr = rnd(R * 0.5);
    strokeInside(ctx, { x: o1, y: o1, w: W - 2 * o1, h: H - 2 * o1 }, rr, w1, accent);
    strokeInside(ctx, { x: o2, y: o2, w: W - 2 * o2, h: H - 2 * o2 }, rr, w2, accent);
  }

  // 4b. circus marquee: warm light bulbs running around the border
  if (cfg.frame_style === "marquee" && B >= 10) {
    const inset = B / 2;
    const r = Math.max(4, rnd(B * 0.17));
    const step = Math.max(r * 3.4, rnd(B * 0.9));
    const pts: [number, number][] = [];
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / step));
      for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
    };
    edge(inset, inset, W - inset, inset);
    edge(W - inset, inset, W - inset, H - inset);
    edge(W - inset, H - inset, inset, H - inset);
    edge(inset, H - inset, inset, inset);
    for (const [x, y] of pts) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, "rgba(255,214,120,0.75)");
      g.addColorStop(1, "rgba(255,214,120,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r * 3.2, y - r * 3.2, r * 6.4, r * 6.4);
      const b = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      b.addColorStop(0, "#fffbe6");
      b.addColorStop(1, "#ffc24a");
      ctx.fillStyle = b;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 4c. golden stars running around the border
  if (cfg.frame_style === "stars" && B >= 10) {
    const inset = B / 2, r = Math.max(5, rnd(B * 0.24)), step = Math.max(r * 3, rnd(B * 1.1));
    ctx.fillStyle = accent;
    const run = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / step));
      for (let i = 0; i < n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n, rr = i % 2 ? r * 0.7 : r;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? rr * 0.45 : rr; ctx.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); }
        ctx.closePath(); ctx.fill();
      }
    };
    run(inset, inset, W - inset, inset); run(W - inset, inset, W - inset, H - inset);
    run(W - inset, H - inset, inset, H - inset); run(inset, H - inset, inset, inset);
  }

  // 4d. film strip: dark border with sprocket holes
  if (cfg.frame_style === "film" && B >= 10) {
    ctx.save();
    const band = new Path2D();
    band.rect(0, 0, W, H);
    band.rect(rnd(B * 0.8), rnd(B * 0.8), W - 2 * rnd(B * 0.8), H - 2 * rnd(B * 0.8));
    ctx.fillStyle = "#141414"; ctx.fill(band, "evenodd");
    const hw = Math.max(6, rnd(B * 0.34)), hh = Math.max(5, rnd(B * 0.24)), gap = hw * 1.9, y0 = rnd(B * 0.4 - hh / 2);
    ctx.fillStyle = "#f4efe6";
    for (let x = gap / 2; x < W - hw; x += gap) {
      roundRectPath(ctx, x, y0, hw, hh, hh * 0.25); ctx.fill();
      roundRectPath(ctx, x, H - y0 - hh, hw, hh, hh * 0.25); ctx.fill();
    }
    ctx.restore();
  }

  // 4e. themed borders (princess sparkles, jungle leaves, space planets, ocean bubbles)
  if ((cfg.frame_style === "sparkles" || cfg.frame_style === "leaves" || cfg.frame_style === "planets" || cfg.frame_style === "bubbles") && B >= 10) {
    const inset = B / 2, unit = Math.max(6, B * 0.3), step = Math.max(unit * 2.6, rnd(B * 1.05));
    const pts: [number, number, number][] = [];
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / step)), a = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, a]);
    };
    edge(inset, inset, W - inset, inset); edge(W - inset, inset, W - inset, H - inset);
    edge(W - inset, H - inset, inset, H - inset); edge(inset, H - inset, inset, inset);
    const rand = lcg(CONFETTI_SEED + 7);
    pts.forEach(([x, y, a], i) => {
      const k = 0.7 + rand() * 0.5;
      ctx.save(); ctx.translate(x, y);
      if (cfg.frame_style === "sparkles") {
        const r = unit * (i % 2 ? 0.75 : 1.15) * k;
        ctx.fillStyle = i % 3 ? accent : "#f6d77a";
        ctx.beginPath();
        for (let q = 0; q < 8; q++) { const t = (q * Math.PI) / 4, rr = q % 2 ? r * 0.22 : r; ctx.lineTo(Math.cos(t) * rr, Math.sin(t) * rr); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(step / 2 * Math.cos(a), step / 2 * Math.sin(a), unit * 0.16, 0, Math.PI * 2); ctx.fill();
      } else if (cfg.frame_style === "leaves") {
        const len = unit * 2.2 * k;
        for (const side of [-1, 1]) {
          ctx.save(); ctx.rotate(a + side * 0.75 + (i % 2 ? 0.2 : -0.2));
          ctx.fillStyle = side < 0 ? accent : "#5c9c3f";
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -len * 0.33, len, 0); ctx.quadraticCurveTo(len * 0.5, len * 0.33, 0, 0); ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,.2)"; ctx.lineWidth = Math.max(1, len * 0.03); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
          ctx.restore();
        }
      } else if (cfg.frame_style === "planets") {
        const cols = [accent, "#ffd166", "#4cc9f0", "#ff6b9d"];
        if (i % 2) {
          const r = unit * 0.85 * k, c = cols[i % cols.length];
          const g = ctx.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r); g.addColorStop(0, "#ffffff"); g.addColorStop(0.25, c); g.addColorStop(1, c);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
          if (i % 4 === 1) { ctx.strokeStyle = "rgba(255,240,200,.85)"; ctx.lineWidth = Math.max(1.5, r * 0.18); ctx.beginPath(); ctx.ellipse(0, 0, r * 1.7, r * 0.45, -0.4, 0, Math.PI * 2); ctx.stroke(); }
        } else {
          const r = unit * 0.55;
          ctx.fillStyle = "#fff6d8"; ctx.beginPath();
          for (let q = 0; q < 10; q++) { const t = -Math.PI / 2 + (q * Math.PI) / 5, rr = q % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(t) * rr, Math.sin(t) * rr); }
          ctx.closePath(); ctx.fill();
        }
      } else {
        const r = unit * (i % 3 === 0 ? 1.05 : i % 3 === 1 ? 0.6 : 0.8) * k;
        ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = Math.max(1.5, r * 0.14); ctx.stroke();
        ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, r * 0.08); ctx.beginPath(); ctx.arc(0, 0, r * 0.82, Math.PI * 0.1, Math.PI * 0.6); ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(-r * 0.38, -r * 0.38, r * 0.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    });
  }

  // 5. custom transparent PNG on top
  if (cfg.frame_style === "custom_png" && overlay) ctx.drawImage(overlay.el, 0, 0, W, H);

  ctx.restore();
}

/** Procedural "sample portrait" photos for the admin preview (no external assets needed). */
export function makeSamplePhotos(): Img[] {
  const palettes = [
    ["#FBCFE8", "#F9A8D4", "#7C3AED"],
    ["#BAE6FD", "#7DD3FC", "#0F766E"],
    ["#FDE68A", "#FCA5A5", "#B45309"],
    ["#BBF7D0", "#99F6E4", "#1D4ED8"],
  ];
  return palettes.map(([a, b, shirt], i) => {
    const w = 1600, h = 900; // 16:9, like the iPad front camera
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d")!;
    const gr = x.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, a); gr.addColorStop(1, b);
    x.fillStyle = gr; x.fillRect(0, 0, w, h);
    // bokeh
    for (let k = 0; k < 14; k++) {
      x.fillStyle = `rgba(255,255,255,${0.12 + ((k * 37) % 10) / 60})`;
      x.beginPath(); x.arc(((k * 263 + i * 97) % w), ((k * 149 + i * 53) % h), 30 + ((k * 13) % 50), 0, Math.PI * 2); x.fill();
    }
    // people silhouettes (1–3 per shot)
    const people = (i % 3) + 1;
    for (let p = 0; p < people; p++) {
      const cx = w * ((p + 1) / (people + 1));
      const s = 1 - Math.abs(p - (people - 1) / 2) * 0.08;
      x.fillStyle = "#F2D3B8";
      x.beginPath(); x.arc(cx, h * 0.42, 105 * s, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#4B3621";
      x.beginPath(); x.arc(cx, h * 0.36, 110 * s, Math.PI, 0); x.fill();
      x.fillStyle = shirt;
      x.beginPath(); x.ellipse(cx, h * 0.98, 210 * s, 260 * s, 0, Math.PI, 0); x.fill();
      x.fillStyle = "#3b2a20";
      x.beginPath(); x.arc(cx - 35 * s, h * 0.42, 9, 0, Math.PI * 2); x.arc(cx + 35 * s, h * 0.42, 9, 0, Math.PI * 2); x.fill();
      x.strokeStyle = "#3b2a20"; x.lineWidth = 7;
      x.beginPath(); x.arc(cx, h * 0.45, 40 * s, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
    }
    return { el: c, w, h };
  });
}

export function loadImage(url: string): Promise<Img> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => resolve({ el: im, w: im.naturalWidth, h: im.naturalHeight });
    im.onerror = reject;
    im.src = url;
  });
}

/** Waits for the event fonts (both weights) so canvas text never falls back to a system font. */
export async function ensureFonts(family: string, extra?: string) {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`${fontWeight(family, true)} 40px "${family}"`, "אבג"),
        document.fonts.load(`400 40px "${family}"`, "אבג"),
        ...(extra ? [document.fonts.load(`400 40px "${extra}"`, "אבג")] : []),
      ]),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
  } catch { /* render with whatever is available */ }
}

/** Renders the final composition at full output resolution (used by /booth). */
export async function renderFinal(cfg: BoothConfig, shots: Img[], overlay: Img | null, opts: DrawOptions = {}): Promise<HTMLCanvasElement> {
  await ensureFonts(cfg.font_family, opts.blessing ? cfg.blessing_font : undefined);
  const g = computeGeometry(cfg);
  const c = document.createElement("canvas");
  c.width = g.W; c.height = g.H;
  drawComposition(c.getContext("2d")!, cfg, shots, overlay, opts);
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("יצירת התמונה נכשלה"))), type, quality));
}
