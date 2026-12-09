"use client";
/**
 * Green-screen compositor (WebGL 1, runs on the iPad GPU).
 *
 * One shader does everything, and the SAME code renders the live preview and the full-resolution capture,
 * so what guests see is what they get:
 *  1. chroma key in YCbCr space (distance from the key colour → alpha, with a soft edge and a light matte choke)
 *  2. spill suppression (removes the green cast on hair/skin edges)
 *  3. the "real photo" layer, scaled by `realism`:
 *     - background depth (slight defocus), light wrap (backdrop light bleeding onto the subject's edges),
 *     - colour match (subject pulled toward the backdrop's average tint), gentle S-curve + warmth,
 *     - vignette and fine film grain so subject and backdrop read as ONE photograph.
 *
 * Without a green screen ("AI" mode) step 1 uses a person mask from lib/segment.ts instead of the colour key,
 * and spill suppression is off; everything else is identical.
 */
import type { Img } from "./compose";

export interface ChromaParams {
  keyColor: string;     // "#RRGGBB"
  similarity: number;   // 0..1
  smoothness: number;   // 0..1
  spill: number;        // 0..1
  realism: number;      // 0..1
}

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
// Textures are uploaded top-row-first (no UNPACK_FLIP_Y: flipping video on upload is a slow path on iOS),
// so v_uv.y runs top→bottom here.
void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_video;
uniform sampler2D u_bg;
uniform sampler2D u_bgBlur;
uniform vec2 u_bgScale;
uniform vec2 u_texel;
uniform vec2 u_keyCC;
uniform float u_sim;
uniform float u_smooth;
uniform float u_spill;
uniform float u_real;
uniform float u_time;
uniform vec3 u_bgAvg;
uniform float u_mirror; // 1 = mirror the camera only (live preview), never the backdrop
uniform sampler2D u_mask;
uniform float u_useMask; // 1 = AI person mask instead of the colour key

vec2 cc(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  return vec2((c.b - y) * 0.565, (c.r - y) * 0.713);
}
float keyA(vec2 uv) {
  if (u_useMask > 0.5) {
    // the mask is low resolution: a tight ramp around 0.5 gives a clean edge after linear upscaling
    return smoothstep(0.5 - u_smooth * 1.5, 0.5 + u_smooth * 1.5, texture2D(u_mask, uv).r);
  }
  float d = length(cc(texture2D(u_video, uv).rgb) - u_keyCC);
  return smoothstep(u_sim, u_sim + u_smooth, d);
}
void main() {
  vec2 vu = u_mirror > 0.5 ? vec2(1.0 - v_uv.x, v_uv.y) : v_uv;
  vec3 fg = texture2D(u_video, vu).rgb;
  float a = keyA(vu);
  // light matte choke: pull the edge in a little to kill green fringes
  vec2 t = u_texel * 1.5;
  float n = (keyA(vu + vec2(t.x, 0.0)) + keyA(vu - vec2(t.x, 0.0)) + keyA(vu + vec2(0.0, t.y)) + keyA(vu - vec2(0.0, t.y))) * 0.25;
  a = min(a, mix(a, n, 0.6) + 0.05);
  // wide alpha for light wrap
  vec2 w = u_texel * 9.0;
  float aw = (keyA(vu + vec2(w.x, 0.0)) + keyA(vu - vec2(w.x, 0.0)) + keyA(vu + vec2(0.0, w.y)) + keyA(vu - vec2(0.0, w.y))) * 0.25;

  // spill suppression
  float lim = max(fg.r, fg.b);
  fg.g = mix(fg.g, min(fg.g, lim), u_spill);

  vec2 bgUv = (v_uv - 0.5) * u_bgScale + 0.5;
  vec3 bg = texture2D(u_bg, bgUv).rgb;
  vec3 bgb = texture2D(u_bgBlur, bgUv).rgb;

  // depth: soften the backdrop a touch so the people are the sharpest thing in the frame
  bg = mix(bg, bgb, 0.45 * u_real);
  // colour match the subject to the scene
  float avgL = max(dot(u_bgAvg, vec3(0.299, 0.587, 0.114)), 0.05);
  vec3 tint = clamp(u_bgAvg / avgL, 0.6, 1.6);
  fg = mix(fg, fg * mix(vec3(1.0), tint, 0.55), 0.4 * u_real);
  // light wrap: backdrop light spilling around the subject's edges
  float wrap = clamp((1.0 - aw) * a, 0.0, 1.0);
  fg = mix(fg, fg + bgb * 0.55, wrap * 0.7 * u_real);

  vec3 col = mix(bg, fg, a);

  // one photograph: gentle S-curve, warmth, vignette, grain
  col = clamp(col, 0.0, 1.0);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.22 * u_real);
  col *= mix(vec3(1.0), vec3(1.05, 1.0, 0.93), u_real);
  float v = smoothstep(0.92, 0.3, length(v_uv - 0.5));
  col *= mix(1.0, 0.55 + 0.45 * v, 0.6 * u_real);
  float g = fract(sin(dot(v_uv * 1000.0 + u_time, vec2(12.9898, 78.233))) * 43758.5453);
  col += (g - 0.5) * 0.045 * u_real;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? ["", "00", "b1", "40"];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
}
function keyCC(hex: string): [number, number] {
  const [r, g, b] = hexToRgb(hex);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [(b - y) * 0.565, (r - y) * 0.713];
}

interface BlurAvg { blur: HTMLCanvasElement; avg: [number, number, number] }
/** One blur per backdrop image (the preview and capture keyers share it; getImageData is a GPU readback). */
const blurCache = new WeakMap<object, BlurAvg>();

/** Small blurred copy of the backdrop (downscale → upscale; works everywhere, no ctx.filter needed). */
function blurAndAverage(src: Img): BlurAvg {
  const hit = blurCache.get(src.el as object);
  if (hit) return hit;
  const small = document.createElement("canvas");
  small.width = 48; small.height = Math.max(1, Math.round((48 * src.h) / src.w));
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(src.el, 0, 0, small.width, small.height);
  const d = sctx.getImageData(0, 0, small.width, small.height).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  const blur = document.createElement("canvas");
  blur.width = 480; blur.height = Math.max(1, Math.round((480 * src.h) / src.w));
  const bctx = blur.getContext("2d")!;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(small, 0, 0, blur.width, blur.height);
  const out: BlurAvg = { blur, avg: [r / n / 255, g / n / 255, b / n / 255] };
  blurCache.set(src.el as object, out);
  return out;
}

export interface KeyerOptions {
  /** Keep the drawing buffer after compositing (needed only when the canvas is read back later, e.g. capture). */
  preserve?: boolean;
}

interface GlState {
  gl: WebGLRenderingContext;
  prog: WebGLProgram;
  tex: { video: WebGLTexture; bg: WebGLTexture; bgBlur: WebGLTexture; mask: WebGLTexture };
  u: Record<string, WebGLUniformLocation | null>;
  videoSize: [number, number]; // allocated size of the video texture (0×0 = not yet)
}

export class ChromaKeyer {
  readonly canvas: HTMLCanvasElement;
  private s: GlState | null = null;            // null while the GPU context is lost
  private bgImg: Img | null = null;            // re-uploaded after a context restore
  private bgEl: CanvasImageSource | null = null;
  private bgSize: [number, number] = [16, 9];
  private bgAvg: [number, number, number] = [0.5, 0.4, 0.35];
  private params: ChromaParams = { keyColor: "#00B140", similarity: 0.3, smoothness: 0.1, spill: 0.65, realism: 0.6 };
  private keyCache: { hex: string; cc: [number, number] } = { hex: "", cc: [0, 0] };
  private readonly preserve: boolean;

  /** Mirror the camera (not the backdrop) — for the live preview, so the backdrop text stays readable. */
  mirrorVideo = false;

  constructor(canvas?: HTMLCanvasElement, opts: KeyerOptions = {}) {
    this.canvas = canvas ?? document.createElement("canvas");
    this.preserve = opts.preserve ?? !canvas; // off-screen capture keyers keep their buffer by default
    this.s = this.init();
    if (!this.s) throw new Error("WebGL לא זמין במכשיר הזה");
    // iOS drops GL contexts under memory pressure / after backgrounding: keep the keyer usable
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
  }

  private onLost = (e: Event) => { e.preventDefault(); this.s = null; };
  private onRestored = () => {
    this.s = this.init();
    const img = this.bgImg;
    this.bgEl = null;
    if (img && this.s) this.setBackdrop(img);
  };

  /** False while the GPU context is lost (render() is then a no-op until it is restored). */
  get ready() { return !!this.s; }

  private init(): GlState | null {
    const gl = this.canvas.getContext("webgl", {
      preserveDrawingBuffer: this.preserve, premultipliedAlpha: false, antialias: false, alpha: false, depth: false, stencil: false,
    });
    if (!gl || gl.isContextLost()) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    gl.useProgram(p);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const k of ["u_video", "u_bg", "u_bgBlur", "u_bgScale", "u_texel", "u_keyCC", "u_sim", "u_smooth", "u_spill", "u_real", "u_time", "u_bgAvg", "u_mirror", "u_mask", "u_useMask"])
      u[k] = gl.getUniformLocation(p, k);
    const mk = (unit: number) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    // each texture stays bound to its own unit for the context's lifetime → no rebinding per frame
    const tex = { video: mk(0), bg: mk(1), bgBlur: mk(2), mask: mk(3) };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.uniform1i(u.u_video, 0); gl.uniform1i(u.u_bg, 1); gl.uniform1i(u.u_bgBlur, 2); gl.uniform1i(u.u_mask, 3);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // masks are 1 byte per pixel
    return { gl, prog: p, tex, u, videoSize: [0, 0] };
  }

  setParams(p: Partial<ChromaParams>) { this.params = { ...this.params, ...p }; }

  private useMask = false;
  /** AI mode: the person mask for the frame about to be rendered (null = back to the colour key). */
  setMask(mask: { data: Uint8Array; w: number; h: number } | null) {
    this.useMask = !!mask;
    const st = this.s;
    if (!st || !mask) return;
    const gl = st.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, mask.w, mask.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, mask.data);
  }

  /** Uploads the backdrop (skipped when the same image is already on the GPU). */
  setBackdrop(img: Img) {
    this.bgImg = img;
    const st = this.s;
    if (!st || this.bgEl === img.el) return;
    const gl = st.gl;
    const { blur, avg } = blurAndAverage(img);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, st.tex.bg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img.el as TexImageSource);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, st.tex.bgBlur);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blur);
    this.bgEl = img.el;
    this.bgSize = [img.w, img.h];
    this.bgAvg = avg;
  }

  /** Composites one frame (video element or any image) at `width`×`height` (defaults to the source size). Returns false while the context is lost. */
  render(source: TexImageSource, srcW: number, srcH: number, width = srcW, height = srcH): boolean {
    const st = this.s;
    if (!st) return false;
    const { gl, u } = st;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    // same size as last frame → update in place (no re-allocation of GPU memory every frame)
    if (st.videoSize[0] === srcW && st.videoSize[1] === srcH) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      st.videoSize = [srcW, srcH];
    }
    // cover-fit the backdrop to the frame's aspect
    const fa = srcW / srcH, ba = this.bgSize[0] / this.bgSize[1];
    const scale: [number, number] = fa > ba ? [1, ba / fa] : [fa / ba, 1];
    const p = this.params;
    if (this.keyCache.hex !== p.keyColor) this.keyCache = { hex: p.keyColor, cc: keyCC(p.keyColor) };
    const [cb, cr] = this.keyCache.cc;
    gl.uniform2f(u.u_bgScale, scale[0], scale[1]);
    gl.uniform2f(u.u_texel, 1 / srcW, 1 / srcH);
    gl.uniform2f(u.u_keyCC, cb, cr);
    gl.uniform1f(u.u_sim, 0.02 + p.similarity * 0.32);
    gl.uniform1f(u.u_smooth, 0.005 + p.smoothness * 0.2);
    gl.uniform1f(u.u_spill, this.useMask ? 0 : p.spill);
    gl.uniform1f(u.u_useMask, this.useMask ? 1 : 0);
    gl.uniform1f(u.u_real, p.realism);
    gl.uniform1f(u.u_time, (performance.now() % 10000) / 10);
    gl.uniform3f(u.u_bgAvg, this.bgAvg[0], this.bgAvg[1], this.bgAvg[2]);
    gl.uniform1f(u.u_mirror, this.mirrorVideo ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }

  /** Snapshot of the current canvas as a plain 2D canvas (safe to keep after the GL canvas is redrawn). */
  snapshot(): Img {
    const c = document.createElement("canvas");
    c.width = this.canvas.width; c.height = this.canvas.height;
    c.getContext("2d")!.drawImage(this.canvas, 0, 0);
    return { el: c, w: c.width, h: c.height };
  }

  /** Frees the GPU memory now instead of waiting for GC (iOS caps live WebGL contexts). */
  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    const st = this.s;
    this.s = null;
    this.bgImg = null; this.bgEl = null;
    if (!st) return;
    const { gl } = st;
    gl.deleteTexture(st.tex.video); gl.deleteTexture(st.tex.bg); gl.deleteTexture(st.tex.bgBlur); gl.deleteTexture(st.tex.mask);
    gl.deleteProgram(st.prog);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Sample "guest on a green screen" for the admin preview (no camera needed). */
export function makeGreenScreenSample(): Img {
  const w = 960, h = 540;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#00a83c"); g.addColorStop(1, "#00c04a");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  // uneven lighting on the cloth, like a real green screen
  const l = x.createRadialGradient(w * 0.3, h * 0.2, 10, w * 0.3, h * 0.2, w * 0.7);
  l.addColorStop(0, "rgba(255,255,255,.12)"); l.addColorStop(1, "rgba(0,0,0,.18)");
  x.fillStyle = l; x.fillRect(0, 0, w, h);
  const person = (cx: number, s: number, shirt: string) => {
    x.fillStyle = shirt; x.beginPath(); x.ellipse(cx, h * 1.02, 150 * s, 190 * s, 0, Math.PI, 0); x.fill();
    x.fillStyle = "#e9c3a0"; x.beginPath(); x.arc(cx, h * 0.5, 78 * s, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#3b2416"; x.beginPath(); x.arc(cx, h * 0.45, 82 * s, Math.PI, 0); x.fill();
    x.fillStyle = "#2b1a12"; x.beginPath(); x.arc(cx - 26 * s, h * 0.5, 7 * s, 0, Math.PI * 2); x.arc(cx + 26 * s, h * 0.5, 7 * s, 0, Math.PI * 2); x.fill();
    x.strokeStyle = "#2b1a12"; x.lineWidth = 5 * s; x.beginPath(); x.arc(cx, h * 0.53, 30 * s, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
  };
  person(w * 0.36, 1, "#3f51b5");
  person(w * 0.64, 0.9, "#e91e63");
  return { el: c, w, h };
}
