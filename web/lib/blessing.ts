"use client";
import { BoothConfig, GuestStyle, normalizeConfig, PhotoSession } from "./config";
import { canvasToBlob, Img, loadDecor, loadImage, renderFinal } from "./compose";
import { BUCKET, supabase } from "./supabase";

export const MAX_BLESSING = 140; // fits nicely on a polaroid strip

/** Template the session was shot with (snapshot), falling back to the live config. */
export function sessionTemplate(s: Pick<PhotoSession, "template" | "layout_mode" | "guest_style">, live: BoothConfig | null): BoothConfig | null {
  const style = cleanGuestStyle(s.guest_style);
  if (s.template) return normalizeConfig({ ...s.template, ...style, layout_mode: s.layout_mode ?? s.template.layout_mode });
  return live && Object.keys(style).length ? normalizeConfig({ ...live, ...style }) : live;
}

/** Only the three design keys a guest may change. */
export function cleanGuestStyle(g: unknown): GuestStyle {
  if (!g || typeof g !== "object") return {};
  const o = g as Record<string, unknown>;
  const out: GuestStyle = {};
  if (typeof o.frame_style === "string") out.frame_style = o.frame_style as GuestStyle["frame_style"];
  if (typeof o.photo_shape === "string") out.photo_shape = o.photo_shape as GuestStyle["photo_shape"];
  if (typeof o.blessing_frame === "string") out.blessing_frame = o.blessing_frame as GuestStyle["blessing_frame"];
  return out;
}

export async function loadSessionImages(urls: string[]): Promise<Img[]> {
  return Promise.all(urls.map((u) => loadImage(u)));
}

/**
 * Re-renders a polaroid with the guest's blessing written on the caption strip,
 * uploads it as sessions/<id>/blessing_<ts>.jpg and stores it on the session.
 */
export async function stampPolaroidBlessing(opts: {
  id: string;
  template: BoothConfig;
  text: string;
  shots?: Img[];            // in-memory captures (booth) — otherwise loaded from rawUrls
  rawUrls?: string[];
  guestStyle?: GuestStyle;  // also stores the guest's own design choice with the new image
}): Promise<string> {
  const { id, template, text } = opts;
  const shots = opts.shots ?? (await loadSessionImages(opts.rawUrls ?? []));
  if (!shots.length) throw new Error("התמונות המקוריות חסרות");
  let overlay: Img | null = null;
  if (template.frame_style === "custom_png" && template.custom_overlay_url)
    overlay = await loadImage(template.custom_overlay_url).catch(() => null);

  const decor = await loadDecor(template);
  const canvas = await renderFinal(template, shots, overlay, { blessing: text, ...decor });
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
  const sb = supabase();
  const path = `sessions/${id}/blessing_${Date.now()}.jpg`;
  const { error: upErr } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (upErr) throw upErr;
  const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const patch: Record<string, unknown> = { blessing_image_url: url };
  if (template.layout_mode === "polaroid") patch.guest_message = text || null;
  if (opts.guestStyle) patch.guest_style = opts.guestStyle;
  const { error } = await sb.from("photo_sessions").update(patch).eq("id", id);
  if (error) throw error;
  return url;
}

/** Plain blessing (non-polaroid designs): shown beside the photo in the album book. */
export async function saveBlessingText(id: string, text: string) {
  const { error } = await supabase().from("photo_sessions").update({ guest_message: text }).eq("id", id);
  if (error) throw error;
}

/** Album page design picked by the guest (null = automatic). */
export async function saveAlbumStyle(id: string, style: number | null) {
  const { error } = await supabase().from("photo_sessions").update({ album_style: style }).eq("id", id);
  if (error) throw error;
}

/** The guest hides their photo from the album (or brings it back). Their own page keeps showing it. */
export async function setPhotoHidden(id: string, hidden: boolean) {
  const { error } = await supabase().from("photo_sessions").update({ hidden }).eq("id", id);
  if (error) throw error;
}

/** The guest deletes their photo: it disappears from the album, the tablet slideshow and their page. */
export async function deletePhoto(id: string) {
  const { data, error } = await supabase().rpc("guest_photo_delete", { p_id: id });
  if (error) throw error;
  return data === true;
}
