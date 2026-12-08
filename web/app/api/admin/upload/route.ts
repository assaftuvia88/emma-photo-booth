import { BUCKET } from "@/lib/supabase";
import { checkPin, errorResponse, json, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

/** Uploads a transparent PNG frame overlay (kind=overlay) or an album cover image (kind=cover). */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    if (!(await checkPin(form.get("pin")))) return json({ error: "קוד שגוי" }, 401);
    const file = form.get("file");
    if (!(file instanceof File)) return json({ error: "לא נבחר קובץ" }, 400);
    const kindRaw = form.get("kind");
    const kind = kindRaw === "cover" ? "cover" : kindRaw === "backdrop" ? "backdrop" : kindRaw === "logo" ? "logo" : "overlay";
    if (file.size > 15 * 1024 * 1024) return json({ error: "הקובץ גדול מ-15MB" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (kind === "overlay" && !isPng) return json({ error: "יש להעלות קובץ PNG שקוף בלבד" }, 400);
    if (kind !== "overlay" && !isPng && !isJpg) return json({ error: "יש להעלות תמונת JPG או PNG" }, 400);

    const ext = isPng ? "png" : "jpg";
    const path = kind === "overlay" ? `overlays/frame-${Date.now()}.png`
      : kind === "backdrop" ? `backdrops/backdrop-${Date.now()}.${ext}`
      : kind === "logo" ? `logos/logo-${Date.now()}.${ext}` : `covers/cover-${Date.now()}.${ext}`;
    const sb = supabaseAdmin();
    const { error } = await sb.storage.from(BUCKET).upload(path, bytes, {
      contentType: isPng ? "image/png" : "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) return json({ error: error.message }, 400);
    const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
    return json({ ok: true, url: data.publicUrl });
  } catch (e) {
    return errorResponse(e);
  }
}
