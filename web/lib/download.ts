"use client";

async function toFile(url: string, filename: string): Promise<File> {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type || "image/jpeg" });
}

function anchorDownload(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

const isAbort = (e: unknown) => (e as Error)?.name === "AbortError";

/**
 * "Save to gallery": on iOS/Android the native share sheet offers "Save Image",
 * which puts the photo straight into the camera roll. Desktop falls back to a download.
 */
export async function saveToGallery(url: string, filename: string) {
  try {
    const file = await toFile(url, filename);
    const isTouch = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
    if (isTouch && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (isAbort(e)) return; }
    }
    anchorDownload(file, filename);
  } catch {
    window.open(url, "_blank");
  }
}

/** WhatsApp / native share: share the image itself when possible, otherwise the link. */
export async function shareWhatsApp(opts: { url: string; imageUrl?: string | null; text: string; filename?: string }) {
  const { url, imageUrl, text, filename = "photo.jpg" } = opts;
  if (imageUrl && navigator.canShare) {
    try {
      const file = await toFile(imageUrl, filename);
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: `${text}\n${url}` });
        return;
      }
    } catch (e) { if (isAbort(e)) return; }
  }
  if (navigator.share) {
    try { await navigator.share({ title: text, text, url }); return; } catch (e) { if (isAbort(e)) return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank");
}
