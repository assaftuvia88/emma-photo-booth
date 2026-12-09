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
 * "Save": a direct download (no share sheet). Android → Downloads/Gallery; iPhone → the Files app
 * (Downloads); desktop → the downloads folder. "Share" is the separate button for the share sheet.
 */
export async function saveToGallery(url: string, filename: string) {
  try {
    anchorDownload(await toFile(url, filename), filename);
  } catch {
    window.open(url, "_blank");
  }
}

/** Share: only the image file itself (no link, no text). Without file sharing, save the image instead. */
export async function shareImage(imageUrl: string, filename = "photo.jpg") {
  try {
    const file = await toFile(imageUrl, filename);
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (isAbort(e)) return; }
    }
    anchorDownload(file, filename);
  } catch {
    window.open(imageUrl, "_blank");
  }
}
