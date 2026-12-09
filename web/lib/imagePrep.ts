"use client";

/**
 * Admin uploads: any image the browser can open (JPG / PNG / WebP / HEIC on iPhone) is resized and
 * re-encoded on the device before it is sent, so it always fits the server's ~4.5 MB request limit
 * and is a format the server accepts. PNG keeps transparency (logos, frames); JPEG for photos.
 */
const LIMIT = 4_000_000; // bytes, below Vercel's 4.5 MB body limit (form fields included)

function toBlob(c: HTMLCanvasElement, type: string, q?: number) {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("לא הצלחנו לעבד את התמונה"))), type, q));
}

async function decode(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file);
    return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch {
    // Safari sometimes refuses createImageBitmap for some files: fall back to <img>
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new Error("הקובץ הזה לא נפתח כתמונה. נסו JPG או PNG"); }
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  }
}

export async function prepareImage(file: File, opts: { maxSide: number; png: boolean }): Promise<File> {
  const { src, w, h, close } = await decode(file);
  try {
    let side = opts.maxSide;
    for (let attempt = 0; attempt < 5; attempt++) {
      const k = Math.min(1, side / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("לא הצלחנו לעבד את התמונה");
      if (!opts.png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(src, 0, 0, c.width, c.height);
      const blob = opts.png ? await toBlob(c, "image/png") : await toBlob(c, "image/jpeg", 0.88);
      c.width = c.height = 0; // free memory on iPad
      if (blob.size <= LIMIT) {
        const base = file.name.replace(/\.[^.]+$/, "") || "image";
        return new File([blob], `${base}.${opts.png ? "png" : "jpg"}`, { type: blob.type });
      }
      side = Math.round(side * 0.75);
    }
    throw new Error("התמונה גדולה מדי גם אחרי הקטנה");
  } finally { close(); }
}
