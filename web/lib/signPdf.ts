"use client";
/**
 * Printable signs as PDF: "scan to join the camera line" and "scan for the live album".
 * The sign is painted on a canvas (so Hebrew, emoji and the event fonts render exactly like on screen)
 * and placed in a PDF page of the chosen size. A table tent is an A4 folded in half: the top half is
 * printed upside down so both sides read correctly once folded.
 */
import type { BoothConfig } from "./config";
import { Img, loadImage } from "./compose";
import { makeT } from "./texts";
import { themeOf } from "./themes";

export type SignKind = "queue" | "album";
export type SignSize = "a4" | "a5" | "tent";
export const SIGN_SIZES: { value: SignSize; label: string }[] = [
  { value: "a4", label: "A4 (לתלייה)" },
  { value: "a5", label: "A5 (קטן)" },
  { value: "tent", label: "שולחני (A4 מקופל)" },
];

const DPI = 150;
const MM = DPI / 25.4;

/** Panel size in px for one face of the sign. */
function panel(size: SignSize): { w: number; h: number } {
  if (size === "a5") return { w: Math.round(148 * MM), h: Math.round(210 * MM) };
  if (size === "tent") return { w: Math.round(297 * MM), h: Math.round(105 * MM) };
  return { w: Math.round(210 * MM), h: Math.round(297 * MM) };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/), lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** a hex colour blended toward white by `k` (0..1) */
function lighten(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * k));
  return `rgb(${ch.join(",")})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}

async function fontsReady(families: string[]) {
  try { await Promise.all(families.map((f) => document.fonts.load(`700 60px "${f}"`, "אבג"))); } catch { /* fall back */ }
}

/** Paints one face of a sign. `qr` is a canvas with the QR code. */
function paintFace(ctx: CanvasRenderingContext2D, w: number, h: number, cfg: BoothConfig, kind: SignKind, qr: HTMLCanvasElement, logo: Img | null, url: string) {
  const th = themeOf(cfg), p = th.palette, t = makeT(cfg);
  const font = `"${th.font}", "Heebo", sans-serif`;
  const landscape = w > h;
  const u = Math.min(w, h) / 100; // layout unit
  ctx.save();
  // background: frame colour with a soft glow
  const g = ctx.createRadialGradient(w / 2, h * 0.35, u * 5, w / 2, h / 2, Math.max(w, h) * 0.8);
  g.addColorStop(0, lighten(p.frame, 0.3));
  g.addColorStop(1, p.frame);
  ctx.fillStyle = p.frame; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // decorative border + theme stickers in the corners
  ctx.strokeStyle = p.gold; ctx.lineWidth = u * 0.9;
  roundRect(ctx, u * 3, u * 3, w - u * 6, h - u * 6, u * 3); ctx.stroke();
  ctx.lineWidth = u * 0.3;
  roundRect(ctx, u * 4.6, u * 4.6, w - u * 9.2, h - u * 9.2, u * 2.2); ctx.stroke();
  ctx.font = `${Math.round(u * 7)}px "Noto Color Emoji", "Apple Color Emoji", sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const st = th.stickers;
  [[u * 9, u * 9], [w - u * 9, u * 9], [u * 9, h - u * 9], [w - u * 9, h - u * 9]].forEach(([x, y], i) => ctx.fillText(st[i % st.length], x, y));

  (ctx as CanvasRenderingContext2D & { direction: string }).direction = "rtl";
  const headline = kind === "queue" ? t("poster_headline") : "📖 סרקו לאלבום החי!";
  const lines = kind === "queue"
    ? [t("poster_step1"), t("poster_step2"), t("poster_step4"), t("poster_step5")]
    : ["כל התמונות והברכות של האירוע", "מתעדכן בזמן אמת, אפשר להוריד ולשתף ✨"];

  // the paper card that holds the QR code
  const qrSize = landscape ? h * 0.62 : Math.min(w * 0.5, h * 0.3);
  const drawQr = (cx: number, cy: number) => {
    const pad = qrSize * 0.07;
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = u * 2; ctx.shadowOffsetY = u * 0.6;
    roundRect(ctx, cx - qrSize / 2 - pad, cy - qrSize / 2 - pad, qrSize + pad * 2, qrSize + pad * 2, u * 2.5); ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, cx - qrSize / 2, cy - qrSize / 2, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
  };
  const drawLogo = (cx: number, top: number, maxW: number, maxH: number) => {
    if (logo) {
      const k = Math.min(maxW / logo.w, maxH / logo.h);
      ctx.drawImage(logo.el, cx - (logo.w * k) / 2, top, logo.w * k, logo.h * k);
      return top + logo.h * k;
    }
    ctx.fillStyle = p.gold; ctx.font = `700 ${Math.round(maxH * 0.62)}px ${font}`;
    ctx.textBaseline = "top";
    (ctx as CanvasRenderingContext2D & { direction: string }).direction = "ltr";
    ctx.fillText(cfg.logo_text, cx, top, maxW);
    (ctx as CanvasRenderingContext2D & { direction: string }).direction = "rtl";
    ctx.textBaseline = "middle";
    return top + maxH * 0.75;
  };
  const text = (s: string, cx: number, y: number, size: number, maxW: number, color: string, weight = 700) => {
    ctx.font = `${weight} ${Math.round(size)}px ${font}`; ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const ls = wrap(ctx, s, maxW);
    ls.forEach((l, i) => ctx.fillText(l, cx, y + i * size * 1.2));
    return y + ls.length * size * 1.2;
  };

  if (landscape) {
    // table tent face: QR on the left, words on the right
    const qx = u * 10 + qrSize / 2 + qrSize * 0.07, qy = h / 2;
    drawQr(qx, qy);
    const right = qx + qrSize / 2 + u * 8, cx = (right + w - u * 8) / 2, maxW = w - u * 8 - right;
    let y = drawLogo(cx, u * 10, maxW, h * 0.2) + u * 3;
    y = text(cfg.event_title, cx, y + u * 2, u * 6, maxW, "#fff");
    y = text(headline, cx, y + u * 4, u * 8.5, maxW, p.gold);
    lines.slice(0, 3).forEach((l) => { y = text(l, cx, y + u * 1.8, u * 4.2, maxW, "rgba(255,255,255,.92)", 400); });
  } else {
    const cx = w / 2, maxW = w - u * 18;
    let y = drawLogo(cx, u * 10, maxW * 0.8, h * 0.11) + u * 3;
    y = text(cfg.event_title, cx, y + u * 2, u * 6.4, maxW, "#fff");
    y = text(headline, cx, y + u * 5, u * 8, maxW, p.gold);
    const qy = y + u * 5 + qrSize / 2;
    drawQr(cx, qy);
    y = qy + qrSize / 2 + u * 8;
    // the steps shrink until they fit above the link at the bottom
    const items = lines.map((l, i) => (kind === "queue" ? `${i + 1}. ${l}` : l));
    const bottom = h - u * 11;
    let f = u * 4.4;
    const height = (size: number) => {
      ctx.font = `400 ${Math.round(size)}px ${font}`;
      return items.reduce((acc, l) => acc + u * 1.4 + wrap(ctx, l, maxW).length * size * 1.2, 0);
    };
    while (f > u * 2.6 && y + height(f) > bottom) f -= u * 0.2;
    items.forEach((l) => { y = text(l, cx, y + u * 1.4, f, maxW, "rgba(255,255,255,.94)", 400); });
  }
  // the link, small, for anyone without a camera app
  (ctx as CanvasRenderingContext2D & { direction: string }).direction = "ltr";
  ctx.font = `400 ${Math.round(u * 2.6)}px "Heebo", sans-serif`; ctx.fillStyle = "rgba(255,255,255,.75)";
  ctx.fillText(url.replace(/^https?:\/\//, ""), w / 2, h - u * 7);
  ctx.restore();
}

/** Paints the whole printed page of a sign (also used for the on-screen preview). */
export async function renderSign(cfg: BoothConfig, kind: SignKind, size: SignSize, qr: HTMLCanvasElement, url: string): Promise<HTMLCanvasElement> {
  const th = themeOf(cfg);
  await fontsReady([th.font, "Heebo"]);
  const logo = cfg.logo_image_url ? await loadImage(cfg.logo_image_url).catch(() => null) : null;
  const face = panel(size);
  const c = document.createElement("canvas");
  if (size === "tent") {
    // A4 landscape: bottom half is the front, top half is the back (rotated 180° so it reads after folding)
    c.width = face.w; c.height = face.h * 2;
    const ctx = c.getContext("2d")!;
    ctx.save(); ctx.translate(0, face.h); paintFace(ctx, face.w, face.h, cfg, kind, qr, logo, url); ctx.restore();
    ctx.save(); ctx.translate(face.w, face.h); ctx.rotate(Math.PI); paintFace(ctx, face.w, face.h, cfg, kind, qr, logo, url); ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.setLineDash([12, 10]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, face.h); ctx.lineTo(face.w, face.h); ctx.stroke();
  } else {
    c.width = face.w; c.height = face.h;
    paintFace(c.getContext("2d")!, face.w, face.h, cfg, kind, qr, logo, url);
  }
  return c;
}

/** Builds the sign and downloads it as a PDF. `qr` is a high-resolution canvas of the QR code. */
export async function downloadSign(cfg: BoothConfig, kind: SignKind, size: SignSize, qr: HTMLCanvasElement, url: string) {
  const c = await renderSign(cfg, kind, size, qr, url);
  const { jsPDF } = await import("jspdf");
  const pageMm: [number, number] = size === "a5" ? [148, 210] : size === "tent" ? [297, 210] : [210, 297];
  const pdf = new jsPDF({ orientation: size === "tent" ? "landscape" : "portrait", unit: "mm", format: size === "a5" ? "a5" : "a4" });
  pdf.addImage(c.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, pageMm[0], pageMm[1]);
  pdf.save(`${cfg.slug}-${kind === "queue" ? "queue" : "album"}-sign-${size}.pdf`);
}
