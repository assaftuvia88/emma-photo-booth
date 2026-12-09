"use client";
/**
 * Circus backdrops for the green screen.
 * Built-ins are painted in code (no image files): lighting, depth and bokeh so they read as a scene behind people.
 * Uploaded backdrops are plain https images. Everything resolves to an `Img` that the chroma keyer can use.
 */
import type { Backdrop, BuiltinBackdrop } from "./config";
import { Img, loadImage } from "./compose";

export const BACKDROP_W = 1920;
export const BACKDROP_H = 1080;

type Ctx = CanvasRenderingContext2D;

function lcg(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; };
}

function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function bokeh(ctx: Ctx, seed: number, n: number, colors: string[], area: [number, number, number, number], rMin = 8, rMax = 40, alpha = 0.35) {
  const rand = lcg(seed);
  const [x0, y0, w, h] = area;
  for (let i = 0; i < n; i++) {
    const x = x0 + rand() * w, y = y0 + rand() * h, r = rMin + rand() * (rMax - rMin);
    glow(ctx, x, y, r, colors[Math.floor(rand() * colors.length)], alpha * (0.4 + rand() * 0.6));
  }
}

function bulb(ctx: Ctx, x: number, y: number, r: number, on = true) {
  if (on) glow(ctx, x, y, r * 4.5, "rgba(255,214,120,0.9)", 0.55);
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, on ? "#fffbe6" : "#d9c9a0");
  g.addColorStop(1, on ? "#ffc24a" : "#9b8250");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function vignette(ctx: Ctx, strength = 0.6) {
  const g = ctx.createRadialGradient(BACKDROP_W / 2, BACKDROP_H * 0.45, BACKDROP_H * 0.35, BACKDROP_W / 2, BACKDROP_H * 0.5, BACKDROP_W * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BACKDROP_W, BACKDROP_H);
}

function grain(ctx: Ctx, seed: number, amount = 0.05) {
  const rand = lcg(seed);
  ctx.save();
  for (let i = 0; i < 9000; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${amount * rand()})`;
    ctx.fillRect(rand() * BACKDROP_W, rand() * BACKDROP_H, 2, 2);
  }
  ctx.restore();
}

/** Ring floor (sawdust) with a red curb and gold rim — shared by the arena scenes. */
function ring(ctx: Ctx, cy: number, rx: number, ry: number) {
  const W = BACKDROP_W;
  // sawdust
  const floor = ctx.createRadialGradient(W / 2, cy, 10, W / 2, cy, rx);
  floor.addColorStop(0, "#e9c88a");
  floor.addColorStop(0.7, "#c99a58");
  floor.addColorStop(1, "#8a6233");
  ctx.fillStyle = floor;
  ctx.beginPath(); ctx.ellipse(W / 2, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  const rand = lcg(7);
  for (let i = 0; i < 2600; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand());
    ctx.fillStyle = `rgba(${rand() > 0.5 ? "255,240,200" : "90,60,25"},${0.15 + rand() * 0.2})`;
    ctx.fillRect(W / 2 + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 2, 2);
  }
  // curb
  ctx.lineWidth = ry * 0.16;
  ctx.strokeStyle = "#a3122a";
  ctx.beginPath(); ctx.ellipse(W / 2, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = ry * 0.035;
  ctx.strokeStyle = "#f2c454";
  ctx.beginPath(); ctx.ellipse(W / 2, cy - ry * 0.07, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
  // curb stars
  for (let i = 0; i < 14; i++) {
    const a = Math.PI + (i + 0.5) * (Math.PI / 14);
    star(ctx, W / 2 + Math.cos(a) * rx, cy + Math.sin(a) * ry, ry * 0.045, "#ffe08a");
  }
}

function star(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r, a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function spotlightCone(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, color: string, alpha: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, color.replace("A", String(alpha)));
  g.addColorStop(1, color.replace("A", "0"));
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0 - w0, y0); ctx.lineTo(x0 + w0, y0); ctx.lineTo(x1 + w1, y1); ctx.lineTo(x1 - w1, y1);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** Arched marquee sign with light bulbs and the event's logo text. */
function marqueeSign(ctx: Ctx, text: string, cx: number, cy: number, w: number, h: number) {
  ctx.save();
  const g = ctx.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  g.addColorStop(0, "#c8102e"); g.addColorStop(1, "#7a0a1c");
  ctx.fillStyle = g;
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + h / 2);
  ctx.lineTo(cx - w / 2, cy - h * 0.15);
  ctx.quadraticCurveTo(cx, cy - h * 0.95, cx + w / 2, cy - h * 0.15);
  ctx.lineTo(cx + w / 2, cy + h / 2);
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 10; ctx.strokeStyle = "#e8b53a"; ctx.stroke();
  // bulbs along the outline
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = cx - w / 2 + 26 + t * (w - 52);
    const yTop = cy - h * 0.15 - Math.sin(t * Math.PI) * h * 0.38;
    bulb(ctx, x, yTop + 14, 9, true);
  }
  for (let i = 0; i <= 8; i++) bulb(ctx, cx - w / 2 + 26, cy - h * 0.05 + i * (h * 0.55 / 8), 8);
  for (let i = 0; i <= 8; i++) bulb(ctx, cx + w / 2 - 26, cy - h * 0.05 + i * (h * 0.55 / 8), 8);
  // text
  let size = h * 0.42;
  ctx.font = `${size}px Rye, "Secular One", serif`;
  while (ctx.measureText(text).width > w * 0.82 && size > 20) { size -= 4; ctx.font = `${size}px Rye, "Secular One", serif`; }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const tg = ctx.createLinearGradient(0, cy - size / 2, 0, cy + size / 2);
  tg.addColorStop(0, "#fff3c4"); tg.addColorStop(0.5, "#f2c454"); tg.addColorStop(1, "#c98a1c");
  ctx.lineWidth = 8; ctx.strokeStyle = "#3b0610"; ctx.strokeText(text, cx, cy + h * 0.08);
  ctx.fillStyle = tg; ctx.fillText(text, cx, cy + h * 0.08);
  ctx.restore();
}

// ---------------------------------------------------------------- scenes

function bigtop(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  ctx.fillStyle = "#2a0710"; ctx.fillRect(0, 0, W, H);
  // back wall
  const wall = ctx.createLinearGradient(0, H * 0.45, 0, H);
  wall.addColorStop(0, "#5a0c1c"); wall.addColorStop(1, "#1e0409");
  ctx.fillStyle = wall; ctx.fillRect(0, H * 0.4, W, H * 0.6);
  for (let x = 0; x < W; x += 64) {
    const g = ctx.createLinearGradient(x, 0, x + 64, 0);
    g.addColorStop(0, "rgba(0,0,0,.25)"); g.addColorStop(0.5, "rgba(255,255,255,.04)"); g.addColorStop(1, "rgba(0,0,0,.25)");
    ctx.fillStyle = g; ctx.fillRect(x, H * 0.4, 64, H * 0.6);
  }
  // canopy: stripes radiating from the apex
  const ax = W / 2, ay = -H * 0.35, n = 28;
  const edgeY = (x: number) => H * 0.5 + Math.cos(((x - W / 2) / W) * Math.PI) * -H * 0.06;
  for (let i = 0; i < n; i++) {
    const x0 = -W * 0.3 + (i / n) * W * 1.6, x1 = -W * 0.3 + ((i + 1) / n) * W * 1.6;
    ctx.fillStyle = i % 2 ? "#f3e3c3" : "#b3122b";
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x0, edgeY(x0)); ctx.lineTo(x1, edgeY(x1)); ctx.closePath(); ctx.fill();
  }
  // canopy shading (light near apex, dark at sides)
  const sh = ctx.createRadialGradient(W / 2, 0, 50, W / 2, H * 0.1, W * 0.7);
  sh.addColorStop(0, "rgba(255,230,180,.18)"); sh.addColorStop(0.6, "rgba(0,0,0,.15)"); sh.addColorStop(1, "rgba(0,0,0,.7)");
  ctx.fillStyle = sh; ctx.fillRect(0, 0, W, H * 0.62);
  // scalloped valance with gold trim
  const sc = 64;
  for (let x = -sc; x < W + sc; x += sc) {
    const y = edgeY(x + sc / 2);
    ctx.fillStyle = (x / sc) % 2 ? "#b3122b" : "#8f0e22";
    ctx.beginPath(); ctx.arc(x + sc / 2, y, sc / 2, 0, Math.PI); ctx.fill();
    ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x + sc / 2, y, sc / 2, 0, Math.PI); ctx.stroke();
  }
  for (let x = sc / 2; x < W; x += sc) bulb(ctx, x, edgeY(x) + sc / 2 + 6, 7);
  // spotlights
  spotlightCone(ctx, W * 0.2, 0, W * 0.45, H, 20, 260, "rgba(255,240,200,A)", 0.35);
  spotlightCone(ctx, W * 0.8, 0, W * 0.55, H, 20, 260, "rgba(255,240,200,A)", 0.35);
  spotlightCone(ctx, W * 0.5, 0, W * 0.5, H, 14, 300, "rgba(255,250,230,A)", 0.25);
  ring(ctx, H * 0.97, W * 0.62, H * 0.2);
  glow(ctx, W / 2, H * 0.92, 520, "rgba(255,230,170,0.5)", 0.6);
  bokeh(ctx, 11, 70, ["rgba(255,210,120,1)", "rgba(255,170,90,1)", "rgba(255,255,230,1)"], [0, H * 0.05, W, H * 0.5], 4, 22, 0.35);
  vignette(ctx, 0.65);
  grain(ctx, 3, 0.04);
}

function curtain(ctx: Ctx, logo: string) {
  const W = BACKDROP_W, H = BACKDROP_H;
  ctx.fillStyle = "#14030a"; ctx.fillRect(0, 0, W, H);
  // back curtain: velvet folds
  const fold = 92;
  for (let x = 0; x < W; x += fold) {
    const g = ctx.createLinearGradient(x, 0, x + fold, 0);
    g.addColorStop(0, "#4d0715"); g.addColorStop(0.35, "#b0142f"); g.addColorStop(0.55, "#d02340");
    g.addColorStop(0.8, "#8a0d24"); g.addColorStop(1, "#3c0510");
    ctx.fillStyle = g; ctx.fillRect(x, 0, fold + 1, H * 0.84);
  }
  // spotlight pool on the curtain
  glow(ctx, W / 2, H * 0.45, 640, "rgba(255,225,170,0.85)", 0.55);
  // side drapes pulled aside
  const drape = (left: boolean) => {
    ctx.save();
    const x0 = left ? 0 : W, dir = left ? 1 : -1;
    for (let i = 0; i < 6; i++) {
      const xa = x0 + dir * i * 58, xb = x0 + dir * (i + 1) * 58;
      const g = ctx.createLinearGradient(xa, 0, xb, 0);
      g.addColorStop(0, "#3a0510"); g.addColorStop(0.5, "#a31230"); g.addColorStop(1, "#3a0510");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(xa, 0); ctx.lineTo(xb, 0);
      ctx.quadraticCurveTo(x0 + dir * (330 - i * 20), H * 0.55, x0 + dir * (150 + i * 10), H * 0.86);
      ctx.lineTo(x0, H * 0.86); ctx.closePath(); ctx.fill();
    }
    // gold tie-back
    ctx.fillStyle = "#e8b53a";
    ctx.beginPath(); ctx.ellipse(x0 + dir * 300, H * 0.56, 34, 16, dir * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  drape(true); drape(false);
  // valance with gold fringe
  const val = ctx.createLinearGradient(0, 0, 0, 170);
  val.addColorStop(0, "#5a0818"); val.addColorStop(1, "#a31230");
  ctx.fillStyle = val; ctx.fillRect(0, 0, W, 150);
  for (let x = 0; x < W; x += 120) {
    ctx.fillStyle = "#a31230"; ctx.beginPath(); ctx.arc(x + 60, 150, 60, 0, Math.PI); ctx.fill();
    ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x + 60, 150, 60, 0, Math.PI); ctx.stroke();
  }
  ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 3;
  for (let x = 0; x < W; x += 9) { ctx.beginPath(); ctx.moveTo(x, 150); ctx.lineTo(x, 150 + 46 + Math.sin(x) * 6); ctx.stroke(); }
  // stage floor
  const floor = ctx.createLinearGradient(0, H * 0.84, 0, H);
  floor.addColorStop(0, "#6b3f1f"); floor.addColorStop(1, "#2b170a");
  ctx.fillStyle = floor; ctx.fillRect(0, H * 0.84, W, H * 0.16);
  ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 2;
  for (let i = -20; i <= 20; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 40, H * 0.84); ctx.lineTo(W / 2 + i * 150, H); ctx.stroke(); }
  glow(ctx, W / 2, H * 0.93, 520, "rgba(255,220,160,0.6)", 0.6);
  marqueeSign(ctx, logo, W / 2, 330, 980, 230);
  bokeh(ctx, 5, 40, ["rgba(255,200,120,1)", "rgba(255,240,200,1)"], [0, 0, W, H], 4, 16, 0.25);
  vignette(ctx, 0.55);
  grain(ctx, 9, 0.035);
}

function nightfair(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0b0f2e"); sky.addColorStop(0.55, "#2a1650"); sky.addColorStop(0.8, "#6b2a52"); sky.addColorStop(1, "#1a0a14");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  const rand = lcg(21);
  for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${0.3 + rand() * 0.7})`; ctx.fillRect(rand() * W, rand() * H * 0.5, 2, 2); }
  glow(ctx, W * 0.82, H * 0.16, 90, "rgba(255,250,220,0.9)", 0.8); // moon
  ctx.fillStyle = "#fff6d8"; ctx.beginPath(); ctx.arc(W * 0.82, H * 0.16, 46, 0, Math.PI * 2); ctx.fill();
  // ferris wheel silhouette
  ctx.save(); ctx.strokeStyle = "rgba(255,200,120,.55)"; ctx.lineWidth = 4;
  const fx = W * 0.14, fy = H * 0.46, fr = 230;
  ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(a) * fr, fy + Math.sin(a) * fr); ctx.stroke();
    bulb(ctx, fx + Math.cos(a) * fr, fy + Math.sin(a) * fr, 7);
  }
  ctx.restore();
  // big tent
  const tx = W * 0.6, base = H * 0.86, tw = 1100, th = 560;
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    const x0 = tx - tw / 2 + (i / stripes) * tw, x1 = tx - tw / 2 + ((i + 1) / stripes) * tw;
    ctx.fillStyle = i % 2 ? "#f1e2c6" : "#c0142f";
    ctx.beginPath(); ctx.moveTo(tx, base - th); ctx.lineTo(x0, base - th * 0.42); ctx.lineTo(x0, base); ctx.lineTo(x1, base); ctx.lineTo(x1, base - th * 0.42); ctx.closePath(); ctx.fill();
  }
  const tshade = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0);
  tshade.addColorStop(0, "rgba(0,0,0,.55)"); tshade.addColorStop(0.5, "rgba(255,190,110,.12)"); tshade.addColorStop(1, "rgba(0,0,0,.6)");
  ctx.fillStyle = tshade;
  ctx.beginPath(); ctx.moveTo(tx, base - th); ctx.lineTo(tx - tw / 2, base - th * 0.42); ctx.lineTo(tx - tw / 2, base); ctx.lineTo(tx + tw / 2, base); ctx.lineTo(tx + tw / 2, base - th * 0.42); ctx.closePath(); ctx.fill();
  // entrance glow + flag
  glow(ctx, tx, base - 120, 260, "rgba(255,200,110,1)", 0.7);
  ctx.fillStyle = "#2a0a0a"; ctx.beginPath(); ctx.moveTo(tx - 110, base); ctx.quadraticCurveTo(tx, base - 330, tx + 110, base); ctx.fill();
  ctx.fillStyle = "rgba(255,190,100,.85)"; ctx.beginPath(); ctx.moveTo(tx - 80, base); ctx.quadraticCurveTo(tx, base - 270, tx + 80, base); ctx.fill();
  ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(tx, base - th); ctx.lineTo(tx, base - th - 110); ctx.stroke();
  ctx.fillStyle = "#e8b53a"; ctx.beginPath(); ctx.moveTo(tx, base - th - 110); ctx.lineTo(tx + 90, base - th - 85); ctx.lineTo(tx, base - th - 60); ctx.fill();
  // string lights (catenaries)
  const strand = (x0: number, y0: number, x1: number, y1: number, sag: number, n: number) => {
    ctx.strokeStyle = "rgba(20,10,10,.8)"; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i <= n; i++) { const t = i / n; bulb(ctx, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag + 6, 8); }
  };
  strand(-40, 120, W * 0.62, 40, 160, 18);
  strand(W * 0.62, 40, W + 40, 200, 130, 12);
  // ground
  const ground = ctx.createLinearGradient(0, base, 0, H);
  ground.addColorStop(0, "#3a1a14"); ground.addColorStop(1, "#120607");
  ctx.fillStyle = ground; ctx.fillRect(0, base, W, H - base);
  glow(ctx, W / 2, H, 700, "rgba(255,180,90,0.5)", 0.6);
  bokeh(ctx, 33, 55, ["rgba(255,190,90,1)", "rgba(255,120,120,1)", "rgba(140,200,255,1)"], [0, H * 0.55, W, H * 0.45], 10, 46, 0.3);
  vignette(ctx, 0.55);
  grain(ctx, 13, 0.035);
}

function spotlight(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#07060f"); bg.addColorStop(1, "#1c0a18");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // stands with crowd bokeh
  bokeh(ctx, 41, 160, ["rgba(255,220,160,1)", "rgba(255,120,160,1)", "rgba(120,180,255,1)", "rgba(255,255,255,1)"], [0, H * 0.25, W, H * 0.35], 3, 14, 0.45);
  // coloured beams
  const beams: [number, string][] = [[0.08, "rgba(255,90,90,A)"], [0.3, "rgba(255,210,120,A)"], [0.5, "rgba(255,255,240,A)"], [0.7, "rgba(255,210,120,A)"], [0.92, "rgba(120,170,255,A)"]];
  beams.forEach(([x, c], i) => spotlightCone(ctx, W * x, 0, W * (0.5 + (x - 0.5) * 0.35), H * 0.95, 12, 240 + i * 10, c, 0.32));
  // haze
  const haze = ctx.createLinearGradient(0, H * 0.4, 0, H);
  haze.addColorStop(0, "rgba(255,230,210,0)"); haze.addColorStop(1, "rgba(255,230,210,.18)");
  ctx.fillStyle = haze; ctx.fillRect(0, 0, W, H);
  ring(ctx, H * 0.98, W * 0.7, H * 0.22);
  glow(ctx, W / 2, H * 0.9, 600, "rgba(255,240,210,0.7)", 0.55);
  // falling confetti
  const rand = lcg(77), cols = ["#e8b53a", "#c8102e", "#ffffff", "#5fa8ff", "#ff7bb0"];
  for (let i = 0; i < 220; i++) {
    ctx.save();
    ctx.translate(rand() * W, rand() * H * 0.8);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = cols[i % cols.length]; ctx.globalAlpha = 0.55 + rand() * 0.4;
    ctx.fillRect(-6, -2.5, 12, 5);
    ctx.restore();
  }
  vignette(ctx, 0.6);
  grain(ctx, 17, 0.04);
}

function poster(ctx: Ctx, logo: string) {
  const W = BACKDROP_W, H = BACKDROP_H;
  ctx.fillStyle = "#f4e4c1"; ctx.fillRect(0, 0, W, H);
  // sunburst
  const cx = W / 2, cy = H * 0.62, rays = 36;
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * Math.PI * 2, a1 = ((i + 1) / rays) * Math.PI * 2;
    ctx.fillStyle = i % 2 ? "#f4e4c1" : "#d2332e";
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * W * 1.3, cy + Math.sin(a0) * W * 1.3);
    ctx.lineTo(cx + Math.cos(a1) * W * 1.3, cy + Math.sin(a1) * W * 1.3);
    ctx.closePath(); ctx.fill();
  }
  glow(ctx, cx, cy, 700, "rgba(255,245,215,1)", 0.75);
  // gold star frame
  ctx.strokeStyle = "#1f2b5c"; ctx.lineWidth = 26; ctx.strokeRect(40, 40, W - 80, H - 80);
  ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 8; ctx.strokeRect(70, 70, W - 140, H - 140);
  for (let x = 120; x < W - 80; x += 120) { star(ctx, x, 40, 13, "#e8b53a"); star(ctx, x, H - 40, 13, "#e8b53a"); }
  for (let y = 120; y < H - 80; y += 120) { star(ctx, 40, y, 13, "#e8b53a"); star(ctx, W - 40, y, 13, "#e8b53a"); }
  // ribbon banner with the logo
  ctx.save();
  ctx.fillStyle = "#1f2b5c";
  ctx.beginPath(); ctx.moveTo(W * 0.18, 130); ctx.lineTo(W * 0.82, 130); ctx.lineTo(W * 0.86, 205); ctx.lineTo(W * 0.82, 280); ctx.lineTo(W * 0.18, 280); ctx.lineTo(W * 0.14, 205); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#e8b53a"; ctx.lineWidth = 6; ctx.stroke();
  let size = 120;
  ctx.font = `${size}px Rye, "Secular One", serif`;
  while (ctx.measureText(logo).width > W * 0.58 && size > 30) { size -= 4; ctx.font = `${size}px Rye, "Secular One", serif`; }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#f2c454"; ctx.fillText(logo, W / 2, 210);
  ctx.restore();
  // aged paper
  const rand = lcg(99);
  for (let i = 0; i < 60; i++) glow(ctx, rand() * W, rand() * H, 40 + rand() * 160, "rgba(120,80,30,1)", 0.05);
  ctx.globalCompositeOperation = "multiply";
  const age = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75);
  age.addColorStop(0, "rgba(255,255,255,1)"); age.addColorStop(1, "rgba(190,150,100,1)");
  ctx.fillStyle = age; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  grain(ctx, 23, 0.06);
}


// ---------------------------------------------------------------- themed scenes (princess / jungle / space / ocean)

function sky(ctx: Ctx, stops: [number, string][], y1 = BACKDROP_H) {
  const g = ctx.createLinearGradient(0, 0, 0, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g; ctx.fillRect(0, 0, BACKDROP_W, y1);
}

function sparkle(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.save(); ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, q = i % 2 ? r * 0.18 : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  ctx.closePath(); ctx.fill(); ctx.restore();
  glow(ctx, x, y, r * 2.2, "rgba(255,255,255,0.9)", 0.35);
}

function tower(ctx: Ctx, x: number, base: number, w: number, h: number, body: string, roof: string) {
  ctx.fillStyle = body; ctx.fillRect(x - w / 2, base - h, w, h);
  ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x - w * 0.62, base - h); ctx.lineTo(x, base - h - w * 1.5); ctx.lineTo(x + w * 0.62, base - h); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#f6d77a"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, base - h - w * 1.5); ctx.lineTo(x, base - h - w * 1.5 - 40); ctx.stroke();
  ctx.fillStyle = "#ff7eb6"; ctx.beginPath(); ctx.moveTo(x, base - h - w * 1.5 - 40); ctx.lineTo(x + 34, base - h - w * 1.5 - 30); ctx.lineTo(x, base - h - w * 1.5 - 20); ctx.fill();
  ctx.fillStyle = "rgba(255,236,170,.9)";
  for (let k = 1; k <= 2; k++) { const wy = base - h + (h * k) / 3; ctx.beginPath(); ctx.ellipse(x, wy, w * 0.12, w * 0.2, 0, 0, Math.PI * 2); ctx.fill(); }
}

function castle(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#5b2a86"], [0.45, "#c45ca8"], [0.8, "#ffb3c7"], [1, "#ffe0e9"]]);
  const rand = lcg(21);
  for (let i = 0; i < 120; i++) sparkle(ctx, rand() * W, rand() * H * 0.55, 3 + rand() * 9, i % 5 ? "#fff6fb" : "#ffe28a");
  glow(ctx, W * 0.5, H * 0.62, 640, "rgba(255,220,240,1)", 0.45);
  // far hills
  ctx.fillStyle = "#d58ab8"; ctx.beginPath(); ctx.moveTo(0, H * 0.78);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H * 0.74 + Math.sin(x / 180) * 26);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  // castle
  const base = H * 0.8, cx = W / 2;
  ctx.fillStyle = "#fde3f0"; ctx.fillRect(cx - 360, base - 300, 720, 300);
  for (let x = cx - 360; x < cx + 360; x += 48) ctx.fillRect(x, base - 330, 30, 32);
  ctx.fillStyle = "#b65e95"; ctx.beginPath(); ctx.moveTo(cx - 90, base); ctx.lineTo(cx - 90, base - 150); ctx.arc(cx, base - 150, 90, Math.PI, 0); ctx.lineTo(cx + 90, base); ctx.fill();
  tower(ctx, cx - 420, base, 120, 420, "#fbd3e7", "#c2407f");
  tower(ctx, cx + 420, base, 120, 420, "#fbd3e7", "#c2407f");
  tower(ctx, cx - 210, base - 300, 90, 200, "#fde3f0", "#d9539a");
  tower(ctx, cx + 210, base - 300, 90, 200, "#fde3f0", "#d9539a");
  tower(ctx, cx, base - 300, 130, 280, "#fbd3e7", "#a8326f");
  // foreground meadow
  const gr = ctx.createLinearGradient(0, H * 0.8, 0, H); gr.addColorStop(0, "#f7a8c9"); gr.addColorStop(1, "#e27aa9");
  ctx.fillStyle = gr; ctx.fillRect(0, H * 0.8, W, H * 0.2);
  bokeh(ctx, 22, 60, ["rgba(255,240,250,1)", "rgba(255,210,120,1)"], [0, H * 0.55, W, H * 0.45], 4, 18, 0.4);
  vignette(ctx, 0.45);
}

function ballroom(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#3c1036"], [0.6, "#7a2b62"], [1, "#2a0b25"]]);
  // arched windows with moonlight
  for (let i = 0; i < 5; i++) {
    const x = W * (0.1 + i * 0.2), top = H * 0.16, w = 200, h = 470;
    const g = ctx.createLinearGradient(0, top, 0, top + h); g.addColorStop(0, "#9fb8ff"); g.addColorStop(1, "#3a3d8a");
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - w / 2, top + h); ctx.lineTo(x - w / 2, top + w / 2); ctx.arc(x, top + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w / 2, top + h); ctx.fill();
    ctx.strokeStyle = "#e8c66b"; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = "rgba(232,198,107,.6)"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + h); ctx.moveTo(x - w / 2, top + h * 0.55); ctx.lineTo(x + w / 2, top + h * 0.55); ctx.stroke();
  }
  // pillars
  for (let i = 0; i < 6; i++) {
    const x = W * (i * 0.2), g = ctx.createLinearGradient(x - 50, 0, x + 50, 0);
    g.addColorStop(0, "#c9a0b8"); g.addColorStop(0.5, "#fff0f6"); g.addColorStop(1, "#b48aa3");
    ctx.fillStyle = g; ctx.fillRect(x - 46, 0, 92, H * 0.78);
  }
  // chandeliers
  for (const x of [W * 0.3, W * 0.7]) {
    glow(ctx, x, H * 0.14, 360, "rgba(255,220,150,1)", 0.55);
    ctx.strokeStyle = "#e8c66b"; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(x, H * 0.14, 150, 40, 0, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; bulb(ctx, x + Math.cos(a) * 150, H * 0.14 + Math.sin(a) * 40, 9); }
  }
  // glossy floor
  const fl = ctx.createLinearGradient(0, H * 0.78, 0, H); fl.addColorStop(0, "#f4d7e6"); fl.addColorStop(1, "#b67d9d");
  ctx.fillStyle = fl; ctx.fillRect(0, H * 0.78, W, H * 0.22);
  ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 2;
  for (let x = -W; x < 2 * W; x += 140) { ctx.beginPath(); ctx.moveTo(W / 2 + (x - W / 2) * 0.25, H * 0.78); ctx.lineTo(x, H); ctx.stroke(); }
  bokeh(ctx, 33, 90, ["rgba(255,215,140,1)", "rgba(255,190,230,1)"], [0, 0, W, H * 0.7], 4, 24, 0.4);
  vignette(ctx, 0.55);
}

function leaf(ctx: Ctx, x: number, y: number, len: number, ang: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -len * 0.32, len, 0); ctx.quadraticCurveTo(len * 0.5, len * 0.32, 0, 0); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = Math.max(1, len * 0.02); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len * 0.95, 0); ctx.stroke();
  ctx.restore();
}

function jungle(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#cfe9a6"], [0.5, "#6fae4f"], [1, "#24502a"]]);
  // light rays
  for (let i = 0; i < 6; i++) spotlightCone(ctx, W * (0.3 + i * 0.09), 0, W * (0.15 + i * 0.12), H, 30, 140, "rgba(255,250,200,A)", 0.22);
  const rand = lcg(41);
  const layers: [string, number, number][] = [["#4d8a3a", 70, 220], ["#2f6b2c", 60, 300], ["#1c4a1f", 45, 380]];
  layers.forEach(([c, n, len], li) => {
    for (let i = 0; i < n; i++) {
      const edge = rand() < 0.5;
      const x = edge ? (rand() < 0.5 ? rand() * W * 0.28 : W - rand() * W * 0.28) : rand() * W;
      const y = edge ? rand() * H : (rand() < 0.5 ? rand() * H * 0.22 : H - rand() * H * 0.25);
      leaf(ctx, x, y, len * (0.6 + rand() * 0.6), rand() * Math.PI * 2, c);
    }
    if (li === 0) glow(ctx, W / 2, H * 0.45, 600, "rgba(255,255,210,1)", 0.25);
  });
  // vines
  ctx.strokeStyle = "#3d6b2a"; ctx.lineWidth = 9;
  for (let i = 0; i < 7; i++) {
    const x = W * (0.08 + i * 0.14); ctx.beginPath(); ctx.moveTo(x, -10);
    ctx.bezierCurveTo(x + 60, H * 0.2, x - 60, H * 0.35, x + 20, H * (0.35 + (i % 3) * 0.08)); ctx.stroke();
    for (let k = 0; k < 5; k++) leaf(ctx, x + (k % 2 ? 20 : -20), H * (0.06 + k * 0.07), 46, k % 2 ? 0.6 : 2.5, "#5c9c3f");
  }
  bokeh(ctx, 42, 50, ["rgba(255,255,200,1)"], [0, 0, W, H * 0.7], 4, 16, 0.35);
  vignette(ctx, 0.5);
}

function savanna(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#ff9a3c"], [0.45, "#ffcf6b"], [0.7, "#ffe9a8"], [1, "#e0a85a"]]);
  glow(ctx, W * 0.5, H * 0.66, 260, "rgba(255,255,220,1)", 0.9);
  ctx.fillStyle = "#fff4cf"; ctx.beginPath(); ctx.arc(W * 0.5, H * 0.66, 150, 0, Math.PI * 2); ctx.fill();
  // hills
  ctx.fillStyle = "#c9803f"; ctx.beginPath(); ctx.moveTo(0, H * 0.72);
  for (let x = 0; x <= W; x += 30) ctx.lineTo(x, H * 0.7 + Math.sin(x / 260) * 20);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  const gr = ctx.createLinearGradient(0, H * 0.75, 0, H); gr.addColorStop(0, "#d9a04e"); gr.addColorStop(1, "#8f5d27");
  ctx.fillStyle = gr; ctx.fillRect(0, H * 0.76, W, H * 0.24);
  // acacia trees
  const acacia = (x: number, y: number, s: number) => {
    ctx.fillStyle = "#3b2414"; ctx.fillRect(x - 8 * s, y - 200 * s, 16 * s, 200 * s);
    ctx.beginPath(); ctx.moveTo(x, y - 160 * s); ctx.lineTo(x - 90 * s, y - 250 * s); ctx.lineTo(x - 78 * s, y - 256 * s); ctx.lineTo(x, y - 180 * s); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x - 20 * s, y - 270 * s, 230 * s, 46 * s, 0, 0, Math.PI * 2); ctx.fill();
  };
  acacia(W * 0.14, H * 0.82, 1.2); acacia(W * 0.86, H * 0.8, 1); acacia(W * 0.68, H * 0.74, 0.5);
  // grass tufts
  const rand = lcg(51); ctx.strokeStyle = "#6e4520"; ctx.lineWidth = 3;
  for (let i = 0; i < 260; i++) { const x = rand() * W, y = H * 0.8 + rand() * H * 0.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rand() - 0.5) * 20, y - 20 - rand() * 30); ctx.stroke(); }
  // birds
  ctx.strokeStyle = "#4a2a14"; ctx.lineWidth = 4;
  for (let i = 0; i < 6; i++) { const x = W * (0.3 + i * 0.06), y = H * (0.22 + (i % 3) * 0.05); ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.quadraticCurveTo(x - 9, y - 10, x, y); ctx.quadraticCurveTo(x + 9, y - 10, x + 18, y); ctx.stroke(); }
  vignette(ctx, 0.4);
  grain(ctx, 52, 0.04);
}

function planet(ctx: Ctx, x: number, y: number, r: number, c1: string, c2: string, ringed: boolean) {
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  if (ringed) { ctx.strokeStyle = "rgba(255,230,190,.6)"; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r * 0.45, -0.35, Math.PI, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (ringed) { ctx.strokeStyle = "rgba(255,230,190,.75)"; ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r * 0.45, -0.35, 0, Math.PI); ctx.stroke(); }
}

function starfield(ctx: Ctx, seed: number, n: number) {
  const rand = lcg(seed);
  for (let i = 0; i < n; i++) {
    const r = rand() < 0.94 ? 0.6 + rand() * 1.6 : 2.5 + rand() * 2.5;
    ctx.fillStyle = `rgba(255,255,255,${0.4 + rand() * 0.6})`;
    ctx.beginPath(); ctx.arc(rand() * BACKDROP_W, rand() * BACKDROP_H, r, 0, Math.PI * 2); ctx.fill();
    if (r > 2.5) glow(ctx, rand() * BACKDROP_W, rand() * BACKDROP_H, r * 6, "rgba(200,220,255,1)", 0.3);
  }
}

function galaxy(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  ctx.fillStyle = "#05061a"; ctx.fillRect(0, 0, W, H);
  glow(ctx, W * 0.3, H * 0.4, 700, "rgba(124,60,255,1)", 0.45);
  glow(ctx, W * 0.72, H * 0.55, 620, "rgba(255,70,170,1)", 0.35);
  glow(ctx, W * 0.55, H * 0.3, 500, "rgba(40,180,255,1)", 0.3);
  starfield(ctx, 61, 1400);
  planet(ctx, W * 0.84, H * 0.24, 130, "#ffd59a", "#c4602f", true);
  planet(ctx, W * 0.12, H * 0.78, 90, "#9ee7ff", "#2b5fb8", false);
  planet(ctx, W * 0.62, H * 0.12, 34, "#ffffff", "#9a8cff", false);
  // comet
  const cg = ctx.createLinearGradient(W * 0.2, H * 0.15, W * 0.36, H * 0.26); cg.addColorStop(0, "rgba(255,255,255,0)"); cg.addColorStop(1, "rgba(255,255,255,.9)");
  ctx.strokeStyle = cg; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(W * 0.2, H * 0.15); ctx.lineTo(W * 0.36, H * 0.26); ctx.stroke();
  glow(ctx, W * 0.36, H * 0.26, 40, "rgba(255,255,255,1)", 0.9);
  vignette(ctx, 0.5);
}

function moon(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#02030f"], [1, "#141a3d"]]);
  starfield(ctx, 71, 1000);
  // earth
  glow(ctx, W * 0.75, H * 0.25, 260, "rgba(80,160,255,1)", 0.6);
  planet(ctx, W * 0.75, H * 0.25, 150, "#8fd3ff", "#1f4fa8", false);
  ctx.fillStyle = "rgba(80,170,90,.85)";
  ctx.beginPath(); ctx.ellipse(W * 0.73, H * 0.22, 60, 38, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W * 0.79, H * 0.3, 40, 26, -0.3, 0, Math.PI * 2); ctx.fill();
  // lunar ground
  const gr = ctx.createLinearGradient(0, H * 0.62, 0, H); gr.addColorStop(0, "#c9c9d6"); gr.addColorStop(1, "#6d6f82");
  ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(0, H * 0.7);
  for (let x = 0; x <= W; x += 30) ctx.lineTo(x, H * 0.68 + Math.sin(x / 210) * 24 + Math.sin(x / 57) * 6);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  const rand = lcg(72);
  for (let i = 0; i < 26; i++) {
    const x = rand() * W, y = H * 0.74 + rand() * H * 0.24, r = 18 + rand() * 60;
    ctx.fillStyle = "rgba(70,70,90,.35)"; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y + 2, r, r * 0.32, 0, 0, Math.PI); ctx.stroke();
  }
  // flag
  ctx.strokeStyle = "#ddd"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(W * 0.18, H * 0.76); ctx.lineTo(W * 0.18, H * 0.5); ctx.stroke();
  ctx.fillStyle = "#ff5d8f"; ctx.fillRect(W * 0.18, H * 0.5, 150, 90);
  star(ctx, W * 0.18 + 75, H * 0.5 + 45, 26, "#ffe08a");
  vignette(ctx, 0.45);
}

function underwater(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#5fd4f0"], [0.45, "#1b8fc4"], [1, "#063b69"]]);
  for (let i = 0; i < 7; i++) spotlightCone(ctx, W * (0.2 + i * 0.1), 0, W * (0.1 + i * 0.13), H, 26, 120, "rgba(220,250,255,A)", 0.25);
  // sand
  const sd = ctx.createLinearGradient(0, H * 0.82, 0, H); sd.addColorStop(0, "#f2d49b"); sd.addColorStop(1, "#c99b5a");
  ctx.fillStyle = sd; ctx.beginPath(); ctx.moveTo(0, H * 0.86);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H * 0.84 + Math.sin(x / 150) * 14);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  // seaweed + coral
  const rand = lcg(81);
  for (let i = 0; i < 16; i++) {
    const x = (i < 8 ? rand() * W * 0.3 : W - rand() * W * 0.3), h = 180 + rand() * 320;
    ctx.strokeStyle = i % 3 ? "#1f8a5b" : "#2fb57a"; ctx.lineWidth = 16 + rand() * 10; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, H * 0.9);
    for (let k = 1; k <= 6; k++) ctx.lineTo(x + Math.sin(k + i) * 30, H * 0.9 - (h * k) / 6);
    ctx.stroke();
  }
  const coral = (x: number, c: string) => {
    ctx.strokeStyle = c; ctx.lineWidth = 18; ctx.lineCap = "round";
    const br = (x0: number, y0: number, a: number, l: number, d: number) => {
      const x1 = x0 + Math.cos(a) * l, y1 = y0 + Math.sin(a) * l;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      if (d > 0) { br(x1, y1, a - 0.5, l * 0.72, d - 1); br(x1, y1, a + 0.45, l * 0.7, d - 1); }
    };
    br(x, H * 0.9, -Math.PI / 2, 110, 3);
  };
  coral(W * 0.2, "#ff7a8a"); coral(W * 0.82, "#ff9f43"); coral(W * 0.9, "#ff6fb0");
  // bubbles
  for (let i = 0; i < 70; i++) {
    const x = rand() * W, y = rand() * H * 0.85, r = 4 + rand() * 18;
    ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, Math.PI * 2); ctx.fill();
  }
  vignette(ctx, 0.5);
}

function beach(ctx: Ctx) {
  const W = BACKDROP_W, H = BACKDROP_H;
  sky(ctx, [[0, "#6ec6ff"], [0.55, "#bfe9ff"], [1, "#fff6e0"]], H * 0.56);
  glow(ctx, W * 0.78, H * 0.18, 220, "rgba(255,250,210,1)", 0.9);
  ctx.fillStyle = "#fff8d6"; ctx.beginPath(); ctx.arc(W * 0.78, H * 0.18, 80, 0, Math.PI * 2); ctx.fill();
  // clouds
  ctx.fillStyle = "rgba(255,255,255,.95)";
  for (const [x, y, s] of [[0.2, 0.16, 1], [0.48, 0.1, 0.7], [0.6, 0.3, 0.8]] as const) {
    for (const [dx, dy, r] of [[0, 0, 60], [55, -20, 70], [120, 0, 55], [60, 15, 60]] as const) { ctx.beginPath(); ctx.arc(W * x + dx * s, H * y + dy * s, r * s, 0, Math.PI * 2); ctx.fill(); }
  }
  // sea
  const sea = ctx.createLinearGradient(0, H * 0.52, 0, H * 0.72); sea.addColorStop(0, "#1a8fd1"); sea.addColorStop(1, "#4fd1d9");
  ctx.fillStyle = sea; ctx.fillRect(0, H * 0.52, W, H * 0.22);
  ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 4;
  for (let row = 0; row < 5; row++) { ctx.beginPath(); for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H * (0.56 + row * 0.035) + Math.sin(x / 40 + row) * 4); ctx.stroke(); }
  // sand + foam
  const sd = ctx.createLinearGradient(0, H * 0.72, 0, H); sd.addColorStop(0, "#fbe3b0"); sd.addColorStop(1, "#e8bf7a");
  ctx.fillStyle = sd; ctx.beginPath(); ctx.moveTo(0, H * 0.74);
  for (let x = 0; x <= W; x += 30) ctx.lineTo(x, H * 0.72 + Math.sin(x / 120) * 12);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  // palm tree
  const px = W * 0.1, py = H * 0.95;
  ctx.strokeStyle = "#8a5a2b"; ctx.lineWidth = 36; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + 60, H * 0.5, px + 150, H * 0.24); ctx.stroke();
  for (let k = 0; k < 7; k++) leaf(ctx, px + 150, H * 0.24, 260, -Math.PI + (k * Math.PI) / 6 + 0.2, k % 2 ? "#2e8b3a" : "#3fae4a");
  // starfish + shells
  star(ctx, W * 0.72, H * 0.9, 34, "#ff8a5b"); star(ctx, W * 0.9, H * 0.84, 22, "#ffb35b");
  vignette(ctx, 0.3);
}

const PAINTERS: Record<BuiltinBackdrop, (ctx: Ctx, logo: string) => void> = {
  bigtop: (c) => bigtop(c),
  curtain,
  nightfair: (c) => nightfair(c),
  spotlight: (c) => spotlight(c),
  poster,
  castle: (c) => castle(c),
  ballroom: (c) => ballroom(c),
  jungle: (c) => jungle(c),
  savanna: (c) => savanna(c),
  galaxy: (c) => galaxy(c),
  moon: (c) => moon(c),
  underwater: (c) => underwater(c),
  beach: (c) => beach(c),
};

// ---------------------------------------------------------------- resolve + cache

/**
 * Full-size backdrops are 1920×1080 canvases (~8 MB each). Keep only the few most recently used: the booth
 * needs one per guest (preview + capture share it), and older iPads kill tabs that hoard canvas memory.
 */
const CACHE_MAX = 3;
const cache = new Map<string, Promise<Img>>();

function remember<T>(map: Map<string, Promise<T>>, key: string, max: number, make: () => Promise<T>): Promise<T> {
  const hit = map.get(key);
  if (hit) { map.delete(key); map.set(key, hit); return hit; } // LRU: move to the end
  const p = make();
  map.set(key, p);
  p.catch(() => { if (map.get(key) === p) map.delete(key); });
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  return p;
}

async function paintBuiltin(src: string, logoText: string, w: number, h: number): Promise<Img> {
  const name = src.slice(8) as BuiltinBackdrop;
  const paint = PAINTERS[name] ?? PAINTERS.bigtop;
  try { await document.fonts?.load('80px "Rye"', "Emma"); } catch { /* fall back */ }
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  if (w !== BACKDROP_W || h !== BACKDROP_H) ctx.scale(w / BACKDROP_W, h / BACKDROP_H); // painters work in 1920×1080 units
  paint(ctx, logoText);
  return { el: c, w, h };
}

/** Resolves a backdrop to an image (built-ins are painted once per logo text and cached). */
export function backdropImage(b: Pick<Backdrop, "src">, logoText: string): Promise<Img> {
  return remember(cache, `${b.src}|${logoText}`, CACHE_MAX, () =>
    b.src.startsWith("builtin:") ? paintBuiltin(b.src, logoText, BACKDROP_W, BACKDROP_H) : loadImage(b.src));
}

const thumbCache = new Map<string, Promise<Img>>();

/**
 * Small preview of a backdrop for pickers (phone /queue, admin list). Built-ins are painted directly at
 * thumbnail size (≈1/36 of the pixels of the full scene), so a phone showing 5 tiles never allocates 40 MB
 * of canvases. Uploaded backdrops are just the image (the browser decodes/downsamples it).
 */
export function backdropThumb(b: Pick<Backdrop, "src">, logoText: string, width = 320): Promise<Img> {
  const w = Math.max(16, Math.round(width)), h = Math.round((w * BACKDROP_H) / BACKDROP_W);
  return remember(thumbCache, `${b.src}|${logoText}|${w}`, 24, () =>
    b.src.startsWith("builtin:") ? paintBuiltin(b.src, logoText, w, h) : loadImage(b.src));
}

export function findBackdrop(list: Backdrop[], id: string | null | undefined): Backdrop | null {
  if (!list.length) return null;
  return list.find((b) => b.id === id) ?? list[0];
}
