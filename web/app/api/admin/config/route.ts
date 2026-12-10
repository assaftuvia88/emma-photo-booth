import { THEME_IDS } from "@/lib/themes";
import {
  ASPECT_OPTIONS, BLESSING_FONTS, BLESSING_FRAMES, PHOTO_SHAPES, BUILTIN_BACKDROPS, BUILTIN_FIGURES, COVER_FONTS, COVER_STYLES, DEFAULT_COVER, FONT_OPTIONS, FRAME_OPTIONS,
  isLayout, LAYOUT_OPTIONS, SCREENSAVER_OPTIONS, TEMPLATE_KEYS,
} from "@/lib/config";
import { isTextKey } from "@/lib/texts";
import { checkPin, errorResponse, json, rpcFailure, supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const HEX = /^#[0-9a-fA-F]{6}$/;
const oneOf = <T extends string>(v: unknown, opts: readonly T[]) => (opts as readonly unknown[]).includes(v) ? (v as T) : undefined;
const int = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
const color = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v : undefined);

const PIN = /^\d{4,12}$/;

/**
 * Admin-supplied image URLs must live in this project's own public bucket (overlays/ or covers/),
 * i.e. files uploaded through /api/admin/upload. A foreign host without CORS would taint the booth
 * canvas and make every session fail. Returns the URL, null (cleared) or undefined (rejected → field left unchanged).
 */
function bucketUrl(folder: "overlays" | "covers" | "backdrops" | "logos") {
  return (v: unknown): string | null | undefined => {
    if (v === null) return null;
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
    if (typeof v !== "string" || !base || v.length > 500) return undefined;
    const prefix = `${base}/storage/v1/object/public/booth-media/${folder}/`;
    if (!v.startsWith(prefix)) return undefined;
    return /^[A-Za-z0-9._-]+$/.test(v.slice(prefix.length)) ? v : undefined;
  };
}
const overlayUrl = bucketUrl("overlays");
const coverUrl = bucketUrl("covers");
const backdropUrl = bucketUrl("backdrops");
const logoUrl = bucketUrl("logos");
const unit = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined);

/** Text overrides: only known keys, strings ≤ 200 chars; empty strings are dropped (= default). */
function sanitizeTexts(v: unknown) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!isTextKey(k) || typeof val !== "string") continue;
    const t = val.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, 200);
    if (t) out[k] = t;
  }
  return out;
}

/** Green-screen backdrops: built-ins ("builtin:<key>") or images uploaded to booth-media/backdrops/. */
function sanitizeBackdrops(v: unknown) {
  if (!Array.isArray(v)) return undefined;
  const out: { id: string; name: string; src: string }[] = [];
  const seen = new Set<string>();
  for (const raw of v.slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const b = raw as Record<string, unknown>;
    const id = typeof b.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(b.id) ? b.id : null;
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 40) : "";
    let src: string | null | undefined = null;
    if (typeof b.src === "string" && b.src.startsWith("builtin:")) src = (BUILTIN_BACKDROPS as readonly string[]).includes(b.src.slice(8)) ? b.src : null;
    else src = backdropUrl(b.src);
    if (!id || !name || !src || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, src });
  }
  return out.length ? out : undefined;
}

function sanitizeFigures(v: unknown) {
  if (!Array.isArray(v)) return undefined;
  const out: { id: string; name: string; src: string; side: "left" | "right"; scale: number }[] = [];
  const seen = new Set<string>();
  for (const raw of v.slice(0, 12)) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const id = typeof f.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(f.id) ? f.id : null;
    const name = typeof f.name === "string" ? f.name.trim().slice(0, 40) : "";
    let src: string | null | undefined = null;
    if (typeof f.src === "string" && f.src.startsWith("builtin:")) src = (BUILTIN_FIGURES as readonly string[]).includes(f.src.slice(8)) ? f.src : null;
    else src = overlayUrl(f.src);
    const scale = typeof f.scale === "number" && Number.isFinite(f.scale) ? Math.min(1.3, Math.max(0.4, f.scale)) : 1;
    if (!id || !name || !src || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, src, side: f.side === "left" ? "left" : "right", scale });
  }
  return out;
}

function sanitizeStars(v: unknown) {
  if (!Array.isArray(v)) return undefined;
  const out: unknown[] = [];
  const seen = new Set<string>();
  const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  for (const raw of v.slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    const id = typeof t.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(t.id) ? t.id : null;
    const name = typeof t.name === "string" ? t.name.trim().slice(0, 40) : "";
    if (!id || !name || seen.has(id)) continue;
    // uploaded images, or a sample shipped with the app (/samples/…)
    const sample = (u: unknown) => (typeof u === "string" && /^\/samples\/[A-Za-z0-9_-]{1,60}\.(jpg|png)$/.test(u) ? u : null);
    const bg = t.bg ? backdropUrl(t.bg) ?? overlayUrl(t.bg) ?? sample(t.bg) : null;
    const back = t.back ? overlayUrl(t.back) ?? null : null;
    const front = t.front ? overlayUrl(t.front) ?? null : null;
    if (!bg && !back && !front) continue;
    const b = (t.box && typeof t.box === "object" ? t.box : {}) as Record<string, unknown>;
    seen.add(id);
    out.push({
      id, name, kind: t.kind === "you" ? "you" : "with", bg, back, front,
      box: { cx: num(b.cx, 0, 1, 0.5), bottom: num(b.bottom, 0.2, 1.1, 0.98), h: num(b.h, 0.1, 1.2, 0.75) },
    });
  }
  return out;
}

/** Visual fields only (used for the base config and for every per-design template). */
function sanitizeTemplate(c: Record<string, unknown>) {
  const out: Record<string, unknown> = {
    aspect_ratio: oneOf(c.aspect_ratio, ASPECT_OPTIONS.map((o) => o.value)),
    frame_style: oneOf(c.frame_style, FRAME_OPTIONS.map((o) => o.value)),
    custom_overlay_url: overlayUrl(c.custom_overlay_url),
    bg_image_url: backdropUrl(c.bg_image_url),
    photo_shape: oneOf(c.photo_shape, PHOTO_SHAPES.map((o) => o.value)),
    bg_color: color(c.bg_color),
    accent_color: color(c.accent_color),
    banner_bg_color: color(c.banner_bg_color),
    text_color: color(c.text_color),
    font_family: oneOf(c.font_family, FONT_OPTIONS),
    font_size: int(c.font_size, 12, 200),
    border_width: int(c.border_width, 0, 300),
    photo_gap: int(c.photo_gap, 0, 200),
    corner_radius: int(c.corner_radius, 0, 300),
  };
  for (const k of Object.keys(out)) if (out[k] === undefined || !(TEMPLATE_KEYS as readonly string[]).includes(k)) delete out[k];
  return out;
}

function sanitizeCover(v: unknown) {
  const c = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    style: oneOf(c.style, COVER_STYLES.map((o) => o.value)) ?? DEFAULT_COVER.style,
    title: str(c.title, 120) ?? "",
    subtitle: str(c.subtitle, 160) ?? "",
    image_url: coverUrl(c.image_url) ?? null,
    bg_color: color(c.bg_color) ?? DEFAULT_COVER.bg_color,
    text_color: color(c.text_color) ?? DEFAULT_COVER.text_color,
    accent_color: color(c.accent_color) ?? DEFAULT_COVER.accent_color,
    font_family: oneOf(c.font_family, COVER_FONTS) ?? DEFAULT_COVER.font_family,
    back_text: str(c.back_text, 200) ?? DEFAULT_COVER.back_text,
  };
}

/** Whitelist + validate every field before it touches the DB. */
function sanitize(c: Record<string, unknown>) {
  const out: Record<string, unknown> = {
    event_title: str(c.event_title, 120),
    event_subtitle: str(c.event_subtitle, 160),
    photo_title: c.photo_title === null ? null : str(c.photo_title, 120),
    photo_subtitle: c.photo_subtitle === null ? null : str(c.photo_subtitle, 160),
    celebrant_name: typeof c.celebrant_name === "string" && c.celebrant_name.trim() ? c.celebrant_name.trim().slice(0, 40) : undefined,
    layout_mode: oneOf(c.layout_mode, LAYOUT_OPTIONS.map((o) => o.value)),
    aspect_ratio: oneOf(c.aspect_ratio, ASPECT_OPTIONS.map((o) => o.value)),
    frame_style: oneOf(c.frame_style, FRAME_OPTIONS.map((o) => o.value)),
    bg_color: color(c.bg_color),
    accent_color: color(c.accent_color),
    banner_bg_color: color(c.banner_bg_color),
    text_color: color(c.text_color),
    font_family: oneOf(c.font_family, FONT_OPTIONS),
    font_size: int(c.font_size, 12, 200),
    border_width: int(c.border_width, 0, 300),
    photo_gap: int(c.photo_gap, 0, 200),
    corner_radius: int(c.corner_radius, 0, 300),
    countdown_seconds: int(c.countdown_seconds, 1, 10),
    auto_reset_seconds: int(c.auto_reset_seconds, 5, 600),
    enable_gif: typeof c.enable_gif === "boolean" ? c.enable_gif : undefined,
    queue_enabled: typeof c.queue_enabled === "boolean" ? c.queue_enabled : undefined,
    queue_turn_seconds: int(c.queue_turn_seconds, 15, 300),
    blessing_font: oneOf(c.blessing_font, BLESSING_FONTS),
    blessing_frame: oneOf(c.blessing_frame, BLESSING_FRAMES.map((o) => o.value)),
    bg_image_url: backdropUrl(c.bg_image_url),
    photo_shape: oneOf(c.photo_shape, PHOTO_SHAPES.map((o) => o.value)),
    logo_text: typeof c.logo_text === "string" && c.logo_text.trim() ? c.logo_text.trim().slice(0, 40) : undefined,
    logo_image_url: logoUrl(c.logo_image_url),
    proximity_check: typeof c.proximity_check === "boolean" ? c.proximity_check : undefined,
    guest_restyle: typeof c.guest_restyle === "boolean" ? c.guest_restyle : undefined,
    logo_on_photo: typeof c.logo_on_photo === "boolean" ? c.logo_on_photo : undefined,
    screensaver_style: oneOf(c.screensaver_style, SCREENSAVER_OPTIONS.map((o) => o.value)),
    theme: oneOf(c.theme, THEME_IDS),
    screensaver_tagline: str(c.screensaver_tagline, 80)?.trim(),
    texts: sanitizeTexts(c.texts),
    chroma_enabled: typeof c.chroma_enabled === "boolean" ? c.chroma_enabled : undefined,
    chroma_mode: c.chroma_mode === "ai" || c.chroma_mode === "green" ? c.chroma_mode : undefined,
    figures_enabled: typeof c.figures_enabled === "boolean" ? c.figures_enabled : undefined,
    figures: sanitizeFigures(c.figures),
    star_templates: sanitizeStars(c.star_templates),
    chroma_key_color: color(c.chroma_key_color),
    chroma_similarity: unit(c.chroma_similarity),
    chroma_smoothness: unit(c.chroma_smoothness),
    chroma_spill: unit(c.chroma_spill),
    realism: unit(c.realism),
    backdrops: sanitizeBackdrops(c.backdrops),
  };
  if (Array.isArray(c.enabled_layouts)) {
    const en = Array.from(new Set(c.enabled_layouts.filter(isLayout)));
    if (en.length) { out.enabled_layouts = en; out.layout_mode = en[0]; }
  }
  if (c.layout_templates && typeof c.layout_templates === "object") {
    const t: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(c.layout_templates as Record<string, unknown>))
      if (isLayout(k) && v && typeof v === "object") t[k] = sanitizeTemplate(v as Record<string, unknown>);
    out.layout_templates = t;
  }
  if (c.album_cover !== undefined) out.album_cover = sanitizeCover(c.album_cover);
  const overlay = overlayUrl(c.custom_overlay_url);
  if (overlay !== undefined) out.custom_overlay_url = overlay;
  if (Array.isArray(c.prompts)) {
    const bank = c.prompts.map((p) => String(p ?? "").trim().slice(0, 120)).filter(Boolean).slice(0, 80);
    if (bank.length) out.prompts = bank;
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!(await checkPin(body.pin))) return json({ error: "קוד שגוי" }, 401);
    const sb = supabaseAdmin();

    if (!body.config || typeof body.config !== "object") return json({ error: "חסרות הגדרות לשמירה" }, 400);
    // validate the new PIN BEFORE changing anything, so a bad PIN never half-applies the request
    const rawPin: unknown = body.new_pin;
    let newPin: string | null = null;
    if (rawPin !== undefined && rawPin !== null && rawPin !== "") {
      if (typeof rawPin !== "string" || !PIN.test(rawPin)) return json({ error: "קוד PIN חייב להכיל 4–12 ספרות" }, 400);
      newPin = rawPin;
    }

    const patch = sanitize(body.config as Record<string, unknown>);
    // one PIN-checked RPC applies the patch (and the optional new PIN) atomically
    const event = Number.isInteger(body.event) && body.event > 0 ? body.event : 1;
    const { data, error } = await sb.rpc("admin_update_config", { p_pin: body.pin, p_patch: patch, p_new_pin: newPin, p_event: event });
    const fail = rpcFailure(error, data);
    if (fail) return json({ error: fail.error }, fail.status);
    return json({ ok: true, config: data });
  } catch (e) {
    return errorResponse(e);
  }
}
