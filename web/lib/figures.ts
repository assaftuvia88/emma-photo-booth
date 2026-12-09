"use client";
/**
 * "Pose with a figure": a life-size cardboard cutout stands next to the guests, like the
 * "photo with the player" spots in stadium museums. Deliberately looks like a cutout (white edge + shadow),
 * so it reads as a fun prop, not a real photo.
 *
 * Built-in figures are ORIGINAL cartoon characters painted in code (no real people, no licensed characters).
 * The event owner can also upload their own transparent PNG (grandpa in a kit, the class mascot …).
 */
import { BoothConfig, BuiltinFigure, Figure } from "./config";
import { Img, loadImage } from "./compose";

export const BUILTIN_FIGURE_INFO: Record<BuiltinFigure, { name: string; emoji: string }> = {
  footballer: { name: "כוכב הכדורגל", emoji: "⚽" },
  ringmaster: { name: "מנהל הקרקס", emoji: "🎩" },
  astronaut: { name: "האסטרונאוט", emoji: "👩‍🚀" },
  princess: { name: "הנסיכה", emoji: "👑" },
};

const W = 640, H = 1440;
const INK = "#2b1a12";
type C = CanvasRenderingContext2D;

function blob(ctx: C, draw: () => void, fill: string | CanvasGradient, stroke = true) {
  ctx.beginPath(); draw(); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.lineJoin = "round"; ctx.stroke(); }
}
const rr = (ctx: C, x: number, y: number, w: number, h: number, r: number) => () => ctx.roundRect(x, y, w, h, r);
const ell = (ctx: C, x: number, y: number, rx: number, ry: number) => () => ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);

/** A friendly cartoon face (big eyes, rosy cheeks, smile). */
function face(ctx: C, cx: number, cy: number, r: number, skin: string, opts: { hair?: string; mustache?: boolean } = {}) {
  blob(ctx, ell(ctx, cx - r * 0.98, cy + r * 0.05, r * 0.2, r * 0.26), skin);
  blob(ctx, ell(ctx, cx + r * 0.98, cy + r * 0.05, r * 0.2, r * 0.26), skin);
  blob(ctx, ell(ctx, cx, cy, r, r * 1.05), skin);
  if (opts.hair) blob(ctx, () => { ctx.ellipse(cx, cy - r * 0.35, r * 1.02, r * 0.75, 0, Math.PI, 0); ctx.quadraticCurveTo(cx + r * 0.4, cy - r * 0.55, cx - r * 0.2, cy - r * 0.45); ctx.closePath(); }, opts.hair);
  for (const s of [-1, 1]) {
    blob(ctx, ell(ctx, cx + s * r * 0.36, cy + r * 0.05, r * 0.17, r * 0.22), "#fff", false);
    blob(ctx, ell(ctx, cx + s * r * 0.36, cy + r * 0.09, r * 0.1, r * 0.13), INK, false);
    blob(ctx, ell(ctx, cx + s * r * 0.33, cy + r * 0.03, r * 0.04, r * 0.05), "#fff", false);
    blob(ctx, ell(ctx, cx + s * r * 0.6, cy + r * 0.4, r * 0.16, r * 0.1), "rgba(255,110,110,.45)", false);
  }
  ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(cx, cy + r * 0.38, r * 0.32, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  if (opts.mustache) {
    blob(ctx, () => {
      ctx.moveTo(cx, cy + r * 0.3);
      ctx.bezierCurveTo(cx - r * 0.3, cy + r * 0.12, cx - r * 0.6, cy + r * 0.45, cx - r * 0.75, cy + r * 0.2);
      ctx.bezierCurveTo(cx - r * 0.5, cy + r * 0.55, cx - r * 0.15, cy + r * 0.45, cx, cy + r * 0.38);
      ctx.bezierCurveTo(cx + r * 0.15, cy + r * 0.45, cx + r * 0.5, cy + r * 0.55, cx + r * 0.75, cy + r * 0.2);
      ctx.bezierCurveTo(cx + r * 0.6, cy + r * 0.45, cx + r * 0.3, cy + r * 0.12, cx, cy + r * 0.3);
    }, "#3b2416");
  }
}

function footballer(ctx: C, label: string, color: string) {
  const skin = "#e9b48c";
  // legs + socks + boots
  for (const s of [-1, 1]) {
    blob(ctx, rr(ctx, W / 2 + s * 70 - 38, 930, 76, 300, 30), skin);
    blob(ctx, rr(ctx, W / 2 + s * 70 - 42, 1080, 84, 200, 26), color);
    blob(ctx, () => ctx.roundRect(W / 2 + s * 70 - 50 + (s > 0 ? 8 : -24), 1260, 104, 64, 30), "#1d1d1d");
  }
  // shorts
  blob(ctx, rr(ctx, W / 2 - 150, 840, 300, 170, 36), "#ffffff");
  // jersey + arms
  for (const s of [-1, 1]) {
    blob(ctx, () => { ctx.moveTo(W / 2 + s * 150, 520); ctx.lineTo(W / 2 + s * 250, 700); ctx.lineTo(W / 2 + s * 190, 740); ctx.lineTo(W / 2 + s * 120, 640); ctx.closePath(); }, color);
    blob(ctx, rr(ctx, W / 2 + s * 225 - 40, 700, 80, 210, 36), skin);
    blob(ctx, ell(ctx, W / 2 + s * 225, 920, 48, 46), skin);
  }
  blob(ctx, rr(ctx, W / 2 - 170, 500, 340, 380, 70), color);
  blob(ctx, () => { ctx.moveTo(W / 2 - 60, 500); ctx.lineTo(W / 2, 570); ctx.lineTo(W / 2 + 60, 500); ctx.closePath(); }, "#ffffff");
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `900 170px "Rubik", "Heebo", sans-serif`; ctx.lineWidth = 10; ctx.strokeStyle = INK;
  ctx.strokeText("10", W / 2, 720); ctx.fillText("10", W / 2, 720);
  if (label) {
    ctx.font = `800 52px "Rubik", "Heebo", sans-serif`;
    (ctx as C & { direction: string }).direction = "rtl";
    ctx.lineWidth = 7; ctx.strokeText(label, W / 2, 610, 300); ctx.fillText(label, W / 2, 610, 300);
  }
  // neck + head
  blob(ctx, rr(ctx, W / 2 - 40, 440, 80, 80, 20), skin);
  face(ctx, W / 2, 330, 150, skin, { hair: "#3a2414" });
  // ball
  blob(ctx, ell(ctx, W / 2 + 200, 1270, 70, 70), "#ffffff");
  ctx.fillStyle = INK;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; ctx.lineTo(W / 2 + 200 + Math.cos(a) * 26, 1270 + Math.sin(a) * 26); }
  ctx.fill();
}

function ringmaster(ctx: C) {
  const skin = "#efc29e";
  for (const s of [-1, 1]) {
    blob(ctx, rr(ctx, W / 2 + s * 65 - 40, 900, 80, 340, 30), "#1f1f2b");
    blob(ctx, () => ctx.roundRect(W / 2 + s * 65 - 52 + (s > 0 ? 8 : -20), 1225, 112, 64, 30), "#111");
  }
  // tailcoat
  blob(ctx, () => { ctx.moveTo(W / 2 - 170, 520); ctx.lineTo(W / 2 - 200, 1080); ctx.lineTo(W / 2 - 40, 960); ctx.lineTo(W / 2 + 40, 960); ctx.lineTo(W / 2 + 200, 1080); ctx.lineTo(W / 2 + 170, 520); ctx.closePath(); }, "#c8102e");
  blob(ctx, () => { ctx.moveTo(W / 2 - 60, 520); ctx.lineTo(W / 2 + 60, 520); ctx.lineTo(W / 2 + 45, 940); ctx.lineTo(W / 2 - 45, 940); ctx.closePath(); }, "#fff7e6");
  for (let i = 0; i < 4; i++) blob(ctx, ell(ctx, W / 2, 610 + i * 85, 14, 14), "#e8b53a");
  blob(ctx, () => { ctx.moveTo(W / 2 - 50, 540); ctx.lineTo(W / 2, 575); ctx.lineTo(W / 2 + 50, 540); ctx.lineTo(W / 2 + 50, 600); ctx.lineTo(W / 2, 575); ctx.lineTo(W / 2 - 50, 600); ctx.closePath(); }, "#1f1f2b");
  for (const s of [-1, 1]) {
    blob(ctx, rr(ctx, W / 2 + s * 210 - 42, 540, 84, 330, 38), "#c8102e");
    blob(ctx, ell(ctx, W / 2 + s * 210, 890, 46, 44), "#ffffff");
    for (let i = 0; i < 3; i++) blob(ctx, rr(ctx, W / 2 + s * 170 - 16, 560 + i * 26, 32, 10, 5), "#e8b53a", false);
  }
  // cane
  ctx.lineWidth = 16; ctx.strokeStyle = INK; ctx.beginPath(); ctx.moveTo(W / 2 + 210, 890); ctx.lineTo(W / 2 + 260, 1290); ctx.stroke();
  ctx.lineWidth = 9; ctx.strokeStyle = "#e8b53a"; ctx.stroke();
  blob(ctx, ell(ctx, W / 2 + 210, 880, 24, 24), "#e8b53a");
  blob(ctx, rr(ctx, W / 2 - 40, 440, 80, 90, 20), skin);
  face(ctx, W / 2, 335, 145, skin, { mustache: true });
  // top hat
  blob(ctx, ell(ctx, W / 2, 210, 200, 34), "#1f1f2b");
  blob(ctx, rr(ctx, W / 2 - 120, 40, 240, 175, 18), "#1f1f2b");
  blob(ctx, rr(ctx, W / 2 - 120, 160, 240, 40, 6), "#c8102e");
}

function astronaut(ctx: C) {
  const suit = "#f4f6fb";
  blob(ctx, rr(ctx, W / 2 - 200, 520, 400, 420, 90), "#cfd6e4"); // backpack
  for (const s of [-1, 1]) {
    blob(ctx, rr(ctx, W / 2 + s * 75 - 55, 900, 110, 330, 46), suit);
    blob(ctx, () => ctx.roundRect(W / 2 + s * 75 - 64, 1210, 128, 86, 34), "#9aa4b8");
    blob(ctx, rr(ctx, W / 2 + s * 230 - 52, 560, 104, 330, 48), suit);
    blob(ctx, ell(ctx, W / 2 + s * 230, 900, 58, 52), "#e8604c");
  }
  blob(ctx, rr(ctx, W / 2 - 175, 500, 350, 470, 90), suit);
  blob(ctx, rr(ctx, W / 2 - 90, 640, 180, 130, 18), "#dfe5f0");
  for (const [i, c] of ["#e8604c", "#3ba3ff", "#ffd166"].entries()) blob(ctx, ell(ctx, W / 2 - 50 + i * 50, 705, 18, 18), c);
  blob(ctx, rr(ctx, W / 2 + 70, 560, 70, 46, 6), "#3b6fd8"); // mission patch
  // helmet
  blob(ctx, ell(ctx, W / 2, 330, 210, 205), suit);
  const g = ctx.createLinearGradient(W / 2 - 150, 220, W / 2 + 150, 440);
  g.addColorStop(0, "#5b7cff"); g.addColorStop(0.55, "#1a2160"); g.addColorStop(1, "#0b0f33");
  blob(ctx, ell(ctx, W / 2, 335, 160, 140), g);
  blob(ctx, ell(ctx, W / 2 - 70, 285, 40, 22), "rgba(255,255,255,.55)", false);
  blob(ctx, ell(ctx, W / 2 + 60, 380, 18, 10), "rgba(255,255,255,.35)", false);
  ctx.fillStyle = "#ffd166"; ctx.font = `60px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
}

function princess(ctx: C) {
  const skin = "#f1c3a3";
  // gown
  const g = ctx.createLinearGradient(0, 560, 0, 1320);
  g.addColorStop(0, "#ff8fc4"); g.addColorStop(1, "#d6338a");
  blob(ctx, () => { ctx.moveTo(W / 2 - 110, 600); ctx.bezierCurveTo(W / 2 - 200, 900, W / 2 - 290, 1150, W / 2 - 300, 1320); ctx.lineTo(W / 2 + 300, 1320); ctx.bezierCurveTo(W / 2 + 290, 1150, W / 2 + 200, 900, W / 2 + 110, 600); ctx.closePath(); }, g);
  ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.lineWidth = 6;
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(W / 2 - 250 + i * 100, 1310); ctx.quadraticCurveTo(W / 2 - 160 + i * 64, 1000, W / 2 - 60 + i * 24, 720); ctx.stroke(); }
  blob(ctx, rr(ctx, W / 2 - 130, 500, 260, 160, 50), "#ff8fc4");
  for (const s of [-1, 1]) {
    blob(ctx, ell(ctx, W / 2 + s * 140, 540, 60, 50), "#ffc1df");
    blob(ctx, rr(ctx, W / 2 + s * 175 - 30, 560, 60, 300, 28), skin);
    blob(ctx, ell(ctx, W / 2 + s * 175, 870, 36, 34), skin);
  }
  blob(ctx, rr(ctx, W / 2 - 34, 440, 68, 80, 20), skin);
  // long hair behind the face
  blob(ctx, () => { ctx.ellipse(W / 2, 330, 175, 150, 0, Math.PI, 0); ctx.lineTo(W / 2 + 185, 620); ctx.quadraticCurveTo(W / 2, 560, W / 2 - 185, 620); ctx.closePath(); }, "#f2c14e");
  face(ctx, W / 2, 335, 140, skin, { hair: "#f2c14e" });
  // crown
  blob(ctx, () => { ctx.moveTo(W / 2 - 95, 210); ctx.lineTo(W / 2 - 110, 120); ctx.lineTo(W / 2 - 50, 170); ctx.lineTo(W / 2, 95); ctx.lineTo(W / 2 + 50, 170); ctx.lineTo(W / 2 + 110, 120); ctx.lineTo(W / 2 + 95, 210); ctx.closePath(); }, "#f6d36b");
  for (const x of [-60, 0, 60]) blob(ctx, ell(ctx, W / 2 + x, 185, 12, 12), x ? "#3ba3ff" : "#e8304c", false);
}

const cache = new Map<string, Promise<Img>>();

/** The figure as a transparent image (built-ins are painted once per label/colour). */
export function figureImage(fig: Pick<Figure, "src">, cfg: Pick<BoothConfig, "celebrant_name" | "accent_color">): Promise<Img> {
  const key = `${fig.src}|${cfg.celebrant_name}|${cfg.accent_color}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      if (!fig.src.startsWith("builtin:")) return loadImage(fig.src);
      try { await document.fonts.load(`900 100px "Rubik"`, "10אב"); } catch { /* system font */ }
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const ctx = c.getContext("2d")!;
      const kind = fig.src.slice(8) as BuiltinFigure;
      if (kind === "footballer") footballer(ctx, (cfg.celebrant_name || "").slice(0, 10), "#c8102e");
      else if (kind === "ringmaster") ringmaster(ctx);
      else if (kind === "astronaut") astronaut(ctx);
      else princess(ctx);
      return { el: c, w: W, h: H };
    })();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

/** White "cardboard" edge around the figure's silhouette + a soft floor shadow. */
function cutout(fig: Img, h: number): HTMLCanvasElement {
  const k = h / fig.h, w = Math.round(fig.w * k), edge = Math.max(3, Math.round(h * 0.012));
  const c = document.createElement("canvas");
  c.width = w + edge * 2; c.height = Math.round(h) + edge * 2;
  const ctx = c.getContext("2d")!;
  // silhouette in white, stamped around → outline
  const sil = document.createElement("canvas");
  sil.width = w; sil.height = Math.round(h);
  const s = sil.getContext("2d")!;
  s.drawImage(fig.el, 0, 0, w, sil.height);
  s.globalCompositeOperation = "source-in"; s.fillStyle = "#fff"; s.fillRect(0, 0, w, sil.height);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ctx.drawImage(sil, edge + Math.cos(a) * edge, edge + Math.sin(a) * edge); }
  ctx.drawImage(sil, edge, edge);
  ctx.drawImage(fig.el, edge, edge, w, sil.height);
  return c;
}

/**
 * Stands the figure next to the guests in one captured frame. `side` is where it stands in the live,
 * mirrored preview; the captured frame is not mirrored, so it goes on the other side here.
 */
export function placeFigure(shot: Img, fig: Img, side: Figure["side"], scale: number, cropAspect = shot.w / shot.h): Img {
  const out = document.createElement("canvas");
  out.width = shot.w; out.height = shot.h;
  const ctx = out.getContext("2d")!;
  ctx.drawImage(shot.el, 0, 0, shot.w, shot.h);
  // the design crops the frame to its photo slot (centre crop): keep the whole figure inside that window
  const cw = Math.min(shot.w, shot.h * cropAspect), left = (shot.w - cw) / 2;
  let h = shot.h * 0.94 * Math.max(0.4, Math.min(1.3, scale));
  h = Math.min(h, (cw * 0.45 * fig.h) / fig.w); // never wider than ~half the visible photo
  const cut = cutout(fig, h);
  const realSide = side === "left" ? "right" : "left";
  const margin = cw * 0.05;
  const x = realSide === "left" ? left + margin : left + cw - cut.width - margin;
  const y = shot.h - cut.height + shot.h * 0.02; // feet a touch below the frame edge
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = shot.h * 0.025; ctx.shadowOffsetX = realSide === "left" ? shot.h * 0.012 : -shot.h * 0.012; ctx.shadowOffsetY = shot.h * 0.01;
  ctx.drawImage(cut, x, y);
  ctx.restore();
  return { el: out, w: out.width, h: out.height };
}

/** The same white edge for the live preview overlay (CSS-sized). */
export async function figurePreviewUrl(fig: Figure, cfg: Pick<BoothConfig, "celebrant_name" | "accent_color">): Promise<string> {
  const img = await figureImage(fig, cfg);
  return cutout(img, Math.min(900, img.h)).toDataURL("image/png");
}
