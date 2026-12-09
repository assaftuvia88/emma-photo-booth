/**
 * Special cuts for photos and blessing cards (part of the single renderer: used only by compose.ts).
 * Each shape builds a Path2D inside a rect; `rule` says how to fill/clip it ("evenodd" shapes cut
 * holes/notches out of the rect).
 */
import type { PhotoShape, BlessingFrame } from "./config";

export interface R { x: number; y: number; w: number; h: number }
export interface ShapePath { path: Path2D; rule: CanvasFillRule }

const TAU = Math.PI * 2;

function roundRect(p: Path2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
}

/** circles of radius r placed every ~step along the rect's edges (corners included) */
function edgeCircles(p: Path2D, s: R, r: number, step: number) {
  const n = Math.max(2, Math.round(s.w / step)), m = Math.max(2, Math.round(s.h / step));
  for (let i = 0; i <= n; i++) {
    const x = s.x + (s.w * i) / n;
    p.moveTo(x + r, s.y); p.arc(x, s.y, r, 0, TAU);
    p.moveTo(x + r, s.y + s.h); p.arc(x, s.y + s.h, r, 0, TAU);
  }
  for (let j = 1; j < m; j++) {
    const y = s.y + (s.h * j) / m;
    p.moveTo(s.x + r, y); p.arc(s.x, y, r, 0, TAU);
    p.moveTo(s.x + s.w + r, y); p.arc(s.x + s.w, y, r, 0, TAU);
  }
}

function heart(p: Path2D, s: R) {
  const size = Math.min(s.w, s.h * 1.08);
  const w = size, h = size * 0.92;
  const x = s.x + (s.w - w) / 2, y = s.y + (s.h - h) / 2;
  p.moveTo(x + w / 2, y + h * 0.28);
  p.bezierCurveTo(x + w / 2, y + h * 0.02, x + w * 0.02, y - h * 0.02, x + w * 0.02, y + h * 0.33);
  p.bezierCurveTo(x + w * 0.02, y + h * 0.62, x + w * 0.38, y + h * 0.8, x + w / 2, y + h);
  p.bezierCurveTo(x + w * 0.62, y + h * 0.8, x + w * 0.98, y + h * 0.62, x + w * 0.98, y + h * 0.33);
  p.bezierCurveTo(x + w * 0.98, y - h * 0.02, x + w / 2, y + h * 0.02, x + w / 2, y + h * 0.28);
  p.closePath();
}

/** The photo's cut. `rad` = the design's corner radius. */
export function photoShapePath(shape: PhotoShape, s: R, rad: number): ShapePath {
  const p = new Path2D();
  const unit = Math.min(s.w, s.h);
  switch (shape) {
    case "arch": {
      const r = s.w / 2, top = s.y + Math.min(r, s.h * 0.6);
      const br = Math.min(rad, s.w / 4);
      p.moveTo(s.x, top);
      p.arc(s.x + r, top, r, Math.PI, 0);
      p.lineTo(s.x + s.w, s.y + s.h - br);
      p.arcTo(s.x + s.w, s.y + s.h, s.x + s.w - br, s.y + s.h, br);
      p.lineTo(s.x + br, s.y + s.h);
      p.arcTo(s.x, s.y + s.h, s.x, s.y + s.h - br, br);
      p.closePath();
      return { path: p, rule: "nonzero" };
    }
    case "oval":
      p.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, TAU);
      return { path: p, rule: "nonzero" };
    case "heart":
      heart(p, s);
      return { path: p, rule: "nonzero" };
    case "scallop": {
      // lace edge: an inset rect plus bumps along its edges (union)
      const r = Math.max(6, unit * 0.045);
      const inner = { x: s.x + r, y: s.y + r, w: s.w - 2 * r, h: s.h - 2 * r };
      p.rect(inner.x, inner.y, inner.w, inner.h);
      edgeCircles(p, inner, r, r * 2);
      return { path: p, rule: "nonzero" };
    }
    case "stamp": {
      // postage stamp: perforation holes bitten out of the edges
      const r = Math.max(4, unit * 0.022);
      p.rect(s.x, s.y, s.w, s.h);
      edgeCircles(p, s, r, r * 3.2);
      return { path: p, rule: "evenodd" };
    }
    case "ticket": {
      // circus ticket: rounded notches at the corners and in the middle of the long sides
      const r = Math.max(8, unit * 0.065);
      p.rect(s.x, s.y, s.w, s.h);
      for (const [cx, cy] of [[s.x, s.y], [s.x + s.w, s.y], [s.x, s.y + s.h], [s.x + s.w, s.y + s.h]] as const) {
        p.moveTo(cx + r, cy); p.arc(cx, cy, r, 0, TAU);
      }
      const rm = r * 0.7;
      if (s.w >= s.h) { p.moveTo(s.x + s.w / 2 + rm, s.y); p.arc(s.x + s.w / 2, s.y, rm, 0, TAU); p.moveTo(s.x + s.w / 2 + rm, s.y + s.h); p.arc(s.x + s.w / 2, s.y + s.h, rm, 0, TAU); }
      else { p.moveTo(s.x + rm, s.y + s.h / 2); p.arc(s.x, s.y + s.h / 2, rm, 0, TAU); p.moveTo(s.x + s.w + rm, s.y + s.h / 2); p.arc(s.x + s.w, s.y + s.h / 2, rm, 0, TAU); }
      return { path: p, rule: "evenodd" };
    }
    default:
      roundRect(p, s.x, s.y, s.w, s.h, rad);
      return { path: p, rule: "nonzero" };
  }
}

/** Shapes whose outline can be stroked nicely (evenodd notches look odd when stroked). */
export const strokable = (shape: PhotoShape) => shape !== "stamp" && shape !== "ticket" && shape !== "scallop";

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  ctx.closePath(); ctx.fill();
}

function smallHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const p = new Path2D();
  heart(p, { x: x - s / 2, y: y - s / 2, w: s, h: s });
  ctx.fill(p);
}

/**
 * Decorative card behind the polaroid blessing (inside the caption strip `b`). Returns the inner
 * rect the text must stay within.
 */
export function drawBlessingFrame(ctx: CanvasRenderingContext2D, frame: BlessingFrame, b: R, accent: string, paper: string): R {
  if (frame === "none") return b;
  const u = Math.min(b.w, b.h);
  const lw = Math.max(2, u * 0.012);
  ctx.save();
  ctx.lineWidth = lw;
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  const inset = (d: number): R => ({ x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d });
  let inner = inset(u * 0.12);

  if (frame === "ticket") {
    const c = inset(u * 0.04);
    const t = photoShapePath("ticket", c, 0);
    ctx.fillStyle = paper; ctx.fill(t.path, "evenodd");
    ctx.save(); ctx.clip(t.path, "evenodd");
    ctx.setLineDash([lw * 3, lw * 2.2]); ctx.strokeRect(c.x + u * 0.07, c.y + u * 0.07, c.w - u * 0.14, c.h - u * 0.14);
    ctx.restore();
    ctx.fillStyle = accent;
    const rs = u * 0.05;
    star(ctx, c.x + u * 0.16, c.y + c.h / 2, rs); star(ctx, c.x + c.w - u * 0.16, c.y + c.h / 2, rs);
    inner = { x: c.x + u * 0.26, y: c.y + u * 0.1, w: c.w - u * 0.52, h: c.h - u * 0.2 };
  } else if (frame === "scallop") {
    const c = inset(u * 0.05);
    const t = photoShapePath("scallop", c, 0);
    ctx.fillStyle = paper; ctx.fill(t.path);
    const r = Math.max(6, Math.min(c.w, c.h) * 0.045);
    ctx.setLineDash([lw * 1.5, lw * 1.5]);
    ctx.strokeRect(c.x + r * 2, c.y + r * 2, c.w - r * 4, c.h - r * 4);
    inner = { x: c.x + r * 2.6, y: c.y + r * 2.2, w: c.w - r * 5.2, h: c.h - r * 4.4 };
  } else if (frame === "ribbon") {
    // a ribbon banner with forked tails behind the text
    const h = b.h * 0.62, y = b.y + (b.h - h) / 2, tail = h * 0.55, x0 = b.x + u * 0.05, x1 = b.x + b.w - u * 0.05;
    const p = new Path2D();
    p.moveTo(x0, y); p.lineTo(x0 + tail, y + h / 2); p.lineTo(x0, y + h);
    p.lineTo(x1, y + h); p.lineTo(x1 - tail, y + h / 2); p.lineTo(x1, y); p.closePath();
    ctx.globalAlpha = 0.16; ctx.fill(p); ctx.globalAlpha = 1;
    ctx.stroke(p);
    inner = { x: x0 + tail * 1.1, y: y + h * 0.08, w: x1 - x0 - tail * 2.2, h: h * 0.84 };
  } else if (frame === "gold") {
    const c1 = inset(u * 0.05), c2 = inset(u * 0.085);
    ctx.lineWidth = lw * 1.4; ctx.strokeRect(c1.x, c1.y, c1.w, c1.h);
    ctx.lineWidth = lw * 0.6; ctx.strokeRect(c2.x, c2.y, c2.w, c2.h);
    const d = u * 0.045;
    for (const [x, y] of [[c1.x, c1.y], [c1.x + c1.w, c1.y], [c1.x, c1.y + c1.h], [c1.x + c1.w, c1.y + c1.h]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); ctx.fill();
    }
  } else if (frame === "hearts" || frame === "stars") {
    const c = inset(u * 0.06);
    ctx.setLineDash([lw * 0.5, lw * 2.4]); ctx.lineCap = "round"; ctx.lineWidth = lw * 1.3;
    ctx.strokeRect(c.x, c.y, c.w, c.h);
    ctx.setLineDash([]);
    const s = u * 0.13;
    const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h], [c.x + c.w / 2, c.y], [c.x + c.w / 2, c.y + c.h]] as const;
    for (const [x, y] of pts) {
      ctx.fillStyle = paper; ctx.beginPath(); ctx.arc(x, y, s * 0.62, 0, TAU); ctx.fill();
      ctx.fillStyle = accent;
      if (frame === "hearts") smallHeart(ctx, x, y, s); else star(ctx, x, y, s * 0.55);
    }
  }
  ctx.restore();
  return inner;
}
