import { GIFEncoder, applyPalette, quantize } from "gifenc";
import type { Img } from "./compose";

/**
 * Builds a looping animated GIF from the captured shots, entirely in the browser.
 * Frames are center-cropped to a common size (long edge `maxEdge`) and yielded between
 * frames so the UI stays responsive on the iPad.
 */
export async function makeGif(shots: Img[], opts: { maxEdge?: number; delay?: number } = {}): Promise<Blob> {
  const { maxEdge = 640, delay = 650 } = opts;
  const first = shots[0];
  const scale = maxEdge / Math.max(first.w, first.h);
  const w = Math.round(first.w * scale), h = Math.round(first.h * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;

  const gif = GIFEncoder();
  for (const s of shots) {
    const k = Math.max(w / s.w, h / s.h);
    const dw = s.w * k, dh = s.h * k;
    ctx.drawImage(s.el, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const { data } = ctx.getImageData(0, 0, w, h);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), w, h, { palette, delay });
    await new Promise((r) => setTimeout(r, 0));
  }
  gif.finish();
  const bytes = gif.bytes();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "image/gif" });
}
