import type { ThemeId } from "./themes";
export type LayoutMode = "single" | "polaroid" | "strip_3" | "collage_2x2" | "star";
export type AspectRatio = "3:2" | "2:3" | "4:5" | "1:1" | "9:16";
export type FrameStyle = "none" | "clean_border" | "double_gold" | "confetti" | "custom_png" | "marquee" | "stars" | "stripes" | "film" | "sparkles" | "leaves" | "planets" | "bubbles";
/** the cut of each photo (lib/shapes.ts) */
export type PhotoShape = "rect" | "arch" | "oval" | "heart" | "scallop" | "stamp" | "ticket";
/** decorative card behind the polaroid blessing (lib/shapes.ts) */
export type BlessingFrame = "none" | "ticket" | "scallop" | "ribbon" | "gold" | "hearts" | "stars";
export type FontFamily = "Heebo" | "Rubik" | "Varela Round" | "Secular One" | "Suez One" | "Karantina" | "Frank Ruhl Libre";

export interface BoothConfig {
  id: number;
  /** the event's link: /e/<slug>/… */
  slug: string;
  archived: boolean;
  event_title: string;
  event_subtitle: string;
  /** text printed on the photos; null → event_title / event_subtitle, '' → none */
  photo_title: string | null;
  photo_subtitle: string | null;
  layout_mode: LayoutMode;
  aspect_ratio: AspectRatio;
  frame_style: FrameStyle;
  custom_overlay_url: string | null;
  /** uploaded image behind the photos and the text box (the text box itself stays solid) */
  bg_image_url: string | null;
  photo_shape: PhotoShape;
  bg_color: string;
  accent_color: string;
  banner_bg_color: string;
  text_color: string;
  font_family: FontFamily;
  font_size: number;
  border_width: number;
  photo_gap: number;
  corner_radius: number;
  prompts: string[];
  /** the birthday child's name — used in the idle animation, blessings and copy */
  celebrant_name: string;
  /** brand mark shown on the screensaver, phone and poster (e.g. "Emma's Circus") */
  logo_text: string;
  /** uploaded logo image (booth-media/logos/); replaces the text logo when set */
  logo_image_url: string | null;
  /** guests must pick, on their phone, the picture shown on the tablet before shooting */
  proximity_check: boolean;
  /** Guests may restyle their photo (frame / cut / blessing frame) and pick their album page design. */
  guest_restyle: boolean;
  /** Stamp the uploaded logo on every photo (in proportion to the design). */
  logo_on_photo: boolean;
  /** Event concept (lib/themes.ts): drives album stickers and the themed screensaver. */
  theme: ThemeId;
  /** tablet idle screen look, and the line under the logo on it */
  screensaver_style: ScreensaverStyle;
  screensaver_tagline: string;
  /** overrides of guest-facing texts (lib/texts.ts); missing/empty = default */
  texts: Record<string, string>;
  /** green screen: replace the key colour with the guest's chosen backdrop */
  chroma_enabled: boolean;
  /** how the background is replaced: a green cloth (colour key) or AI person detection (no green screen) */
  chroma_mode: ChromaMode;
  /** cardboard figures guests can pose with (lib/figures.ts) */
  figures_enabled: boolean;
  /** templates for the "star" photo type */
  star_templates: StarTemplate[];
  figures: Figure[];
  chroma_key_color: string;
  chroma_similarity: number;
  chroma_smoothness: number;
  chroma_spill: number;
  /** 0..1 strength of the "real photo" layer: light wrap, colour match, depth, grade, grain */
  realism: number;
  backdrops: Backdrop[];
  countdown_seconds: number;
  auto_reset_seconds: number;
  enable_gif: boolean;
  /** camera queue: guests scan a QR, wait their turn on the phone, and the phone becomes the shutter */
  queue_enabled: boolean;
  queue_turn_seconds: number;
  enabled_layouts: LayoutMode[];
  layout_templates: Partial<Record<LayoutMode, Partial<TemplateFields>>>;
  blessing_font: BlessingFont;
  blessing_frame: BlessingFrame;
  album_cover: AlbumCover;
  updated_at?: string;
}

/** Visual fields that each design (layout) can override. Everything else is shared. */
export const TEMPLATE_KEYS = [
  "aspect_ratio", "frame_style", "custom_overlay_url", "bg_image_url", "photo_shape", "bg_color", "accent_color", "banner_bg_color",
  "text_color", "font_family", "font_size", "border_width", "photo_gap", "corner_radius",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export type TemplateFields = Pick<BoothConfig, TemplateKey>;
export const isTemplateKey = (k: string): k is TemplateKey => (TEMPLATE_KEYS as readonly string[]).includes(k);

export type BlessingFont = "Gveret Levin" | "Amatic SC" | "Playpen Sans Hebrew" | "Solitreo";
export const BLESSING_FONTS: BlessingFont[] = ["Gveret Levin", "Amatic SC", "Playpen Sans Hebrew", "Solitreo"];

export type CoverStyle = "classic" | "photo" | "minimal";
export type CoverFont = "Secular One" | "Frank Ruhl Libre" | "Suez One" | "Bellefair" | "Heebo" | "Rubik" | "Varela Round" | "Karantina" | "Gveret Levin";
export const COVER_FONTS: CoverFont[] = ["Secular One", "Frank Ruhl Libre", "Suez One", "Bellefair", "Karantina", "Gveret Levin", "Heebo", "Rubik", "Varela Round"];
export const COVER_STYLES: { value: CoverStyle; label: string }[] = [
  { value: "classic", label: "קלאסי עם מסגרת" },
  { value: "photo", label: "תמונה על כל הכריכה" },
  { value: "minimal", label: "מינימליסטי" },
];

export interface AlbumCover {
  style: CoverStyle;
  title: string;          // empty → event_title
  subtitle: string;       // empty → event_subtitle
  image_url: string | null;
  bg_color: string;
  text_color: string;
  accent_color: string;
  font_family: CoverFont;
  back_text: string;
}

export const DEFAULT_COVER: AlbumCover = {
  style: "classic",
  title: "",
  subtitle: "",
  image_url: null,
  bg_color: "#5B2A3C",
  text_color: "#F6E7C1",
  accent_color: "#D4AF37",
  font_family: "Frank Ruhl Libre",
  back_text: "תודה שחגגתם איתנו 💛",
};

export interface PhotoSession {
  id: string;
  event_id: number;
  final_image_url: string | null;
  gif_url: string | null;
  raw_photo_urls: string[];
  guest_message: string | null;
  layout_mode: LayoutMode | null;
  template: BoothConfig | null;
  blessing_image_url: string | null;
  /** Design the guest picked on their own page (overrides the template it was shot with). */
  guest_style?: GuestStyle | null;
  /** Album page design the guest picked (index into the album recipes); null = automatic. */
  album_style?: number | null;
  /** the guest hid this photo from the album (it stays on their own page) */
  hidden?: boolean;
  created_at: string;
}

export type GuestStyle = Partial<Pick<BoothConfig, "frame_style" | "photo_shape" | "blessing_frame">>;

export type ChromaMode = "green" | "ai";

export type ScreensaverStyle = "circus" | "balloons" | "night" | "slideshow" | "minimal" | "princess" | "jungle" | "space" | "ocean";
export const SCREENSAVER_OPTIONS: { value: ScreensaverStyle; label: string; hint: string }[] = [
  { value: "circus", label: "🎪 קרקס", hint: "אוהל מסתובב, זרקורים ונורות" },
  { value: "balloons", label: "🎈 בלונים", hint: "בלונים עולים וקונפטי בצבעי פסטל" },
  { value: "night", label: "⭐ לילה זוהר", hint: "שמיים עם כוכבים מנצנצים וירח" },
  { value: "slideshow", label: "🖼️ מצגת תמונות", hint: "התמונות האחרונות מהמסיבה מתחלפות (קרקס עד שיש תמונות)" },
  { value: "minimal", label: "✨ פשוט ונקי", hint: "לוגו ושם על צבעי האירוע" },
  { value: "princess", label: "👑 נסיכות", hint: "טירה ורודה, נצנצים וכתרים מרחפים" },
  { value: "jungle", label: "🦁 ג׳ונגל", hint: "עלים נושרים וחיות מציצות" },
  { value: "space", label: "🚀 חלל", hint: "כוכבים, כוכבי לכת וחללית חולפת" },
  { value: "ocean", label: "🧜‍♀️ ים", hint: "בועות עולות ודגים שוחים" },
];

export const SESSION_COLUMNS =
  "id,event_id,final_image_url,gif_url,raw_photo_urls,guest_message,layout_mode,template,blessing_image_url,guest_style,album_style,hidden,created_at";

/** The image to show for a session: the blessing-stamped polaroid if there is one. */
export const displayImage = (s: Pick<PhotoSession, "blessing_image_url" | "final_image_url">) =>
  s.blessing_image_url ?? s.final_image_url;

/** Bank of shot prompts. Each session draws different ones at random (no repeats within a session). */
export const DEFAULT_PROMPTS = [
  "חיוך הכי גדול שיש! 😁",
  "פרצוף מפחיד! 👻",
  "צוחקים בקול! 😂",
  "פרצוף מופתע! 😲",
  "כולם מתחבקים! 🤗",
  "פוזה של כוכבי קולנוע! 🌟",
  "פרצוף של אריה! 🦁",
  "נשיקה לאוויר! 😘",
  "עושים פרצוף עצוב 😢",
  "מצביעים על החוגגת! 👉",
  "ידיים למעלה, חוגגים! 🙌",
  "פרצוף מטורף! 🤪",
  "פוזה של דוגמנים 💃",
  "עושים לב עם הידיים 🫶",
  "פרצוף כועס! 😠",
  "כולם קופצים! 🦘",
  "מחזיקים עוגה דמיונית 🎂",
  "פרצוף של חתול 🐱",
  "לשון בחוץ! 😛",
  "עיניים עצומות... ופוקחים! 👀",
  "פוזה של גיבורי על 🦸",
  "סלפי של חברים הכי טובים 🤳",
  "מעמידים פנים שישנים 😴",
  "פרצוף של מדען מטורף 🧪",
  "כולם עושים V ✌️",
  "פרצוף מצחיק עם הלחיים 🐡",
  "פוזה של רוקנרול 🎸",
  "מחיאות כפיים לחוגגת! 👏",
  "מסתכלים למעלה, מופתעים ☝️",
  "פרצוף של בייבי 👶",
  "רוקדים! 🕺",
  "פוזה של מלכה ונסיכים 👑",
];


export const DEFAULT_CONFIG: BoothConfig = {
  id: 1,
  slug: "emma",
  archived: false,
  event_title: "יום הולדת שמח אמה!",
  event_subtitle: "",
  photo_title: null,
  photo_subtitle: null,
  layout_mode: "collage_2x2",
  aspect_ratio: "3:2",
  frame_style: "double_gold",
  custom_overlay_url: null,
  bg_image_url: null,
  photo_shape: "rect",
  bg_color: "#FDF4F8",
  accent_color: "#D4AF37",
  banner_bg_color: "#FFFCF5",
  text_color: "#B98C1E",
  font_family: "Heebo",
  font_size: 56,
  border_width: 36,
  photo_gap: 24,
  corner_radius: 16,
  prompts: DEFAULT_PROMPTS,
  celebrant_name: "אמה",
  logo_text: "Emma's Circus",
  logo_image_url: null,
  proximity_check: true,
  guest_restyle: false,
  logo_on_photo: true,
  theme: "circus",
  screensaver_style: "circus",
  screensaver_tagline: "✦ ברוכים הבאים לקרקס ✦",
  texts: {},
  chroma_enabled: false,
  chroma_mode: "green",
  figures_enabled: false,
  star_templates: [],
  figures: [
    { id: "footballer", name: "כוכב הכדורגל", src: "builtin:footballer", side: "right", scale: 1 },
    { id: "ringmaster", name: "מנהל הקרקס", src: "builtin:ringmaster", side: "right", scale: 1 },
  ],
  chroma_key_color: "#00B140",
  chroma_similarity: 0.3,
  chroma_smoothness: 0.1,
  chroma_spill: 0.65,
  realism: 0.6,
  backdrops: [],
  countdown_seconds: 3,
  auto_reset_seconds: 25,
  enable_gif: true,
  queue_enabled: false,
  queue_turn_seconds: 60,
  enabled_layouts: ["collage_2x2"],
  layout_templates: {},
  blessing_font: "Gveret Levin",
  blessing_frame: "ticket",
  album_cover: DEFAULT_COVER,
};

export const DIMENSIONS: Record<AspectRatio, [number, number]> = {
  "3:2": [1800, 1200],
  "2:3": [1200, 1800],
  "4:5": [1200, 1500],
  "1:1": [1500, 1500],
  "9:16": [1080, 1920],
};

export const SHOTS_BY_LAYOUT: Record<LayoutMode, number> = {
  single: 1,
  polaroid: 1,
  strip_3: 3,
  collage_2x2: 4,
  star: 1,
};

export const shotCount = (l: LayoutMode) => SHOTS_BY_LAYOUT[l] ?? 4;

export const LAYOUT_OPTIONS: { value: LayoutMode; label: string }[] = [
  { value: "single", label: "תמונה בודדת" },
  { value: "polaroid", label: "פולארויד" },
  { value: "strip_3", label: "סטריפ 3 תמונות" },
  { value: "collage_2x2", label: "קולאז' 2×2" },
  { value: "star", label: "⭐ תמונה עם כוכב" },
];

export const ASPECT_OPTIONS: { value: AspectRatio; label: string }[] = [
  { value: "3:2", label: "3:2 · 10×15 לרוחב" },
  { value: "2:3", label: "2:3 · 10×15 לאורך" },
  { value: "4:5", label: "4:5 · אינסטגרם" },
  { value: "1:1", label: "1:1 · ריבוע" },
  { value: "9:16", label: "9:16 · סטורי" },
];

export const PHOTO_SHAPES: { value: PhotoShape; label: string }[] = [
  { value: "rect", label: "▭ רגיל" },
  { value: "arch", label: "⌒ קשת" },
  { value: "oval", label: "⬭ אובל" },
  { value: "heart", label: "♥ לב" },
  { value: "scallop", label: "❀ תחרה" },
  { value: "stamp", label: "✉ בול דואר" },
  { value: "ticket", label: "🎟 כרטיס קרקס" },
];
export const BLESSING_FRAMES: { value: BlessingFrame; label: string }[] = [
  { value: "ticket", label: "🎟 כרטיס קרקס" },
  { value: "scallop", label: "❀ תחרה" },
  { value: "ribbon", label: "🎀 סרט" },
  { value: "gold", label: "✦ זהב קלאסי" },
  { value: "hearts", label: "♥ לבבות" },
  { value: "stars", label: "★ כוכבים" },
  { value: "none", label: "ללא" },
];

export const FRAME_OPTIONS: { value: FrameStyle; label: string }[] = [
  { value: "marquee", label: "נורות קרקס" },
  { value: "none", label: "ללא" },
  { value: "clean_border", label: "מסגרת נקייה" },
  { value: "double_gold", label: "זהב כפול" },
  { value: "confetti", label: "קונפטי" },
  { value: "stars", label: "כוכבי זהב" },
  { value: "stripes", label: "פסי קרקס" },
  { value: "film", label: "סרט צילום" },
  { value: "sparkles", label: "👑 נצנצי נסיכות" },
  { value: "leaves", label: "🌿 עלי ג׳ונגל" },
  { value: "planets", label: "🪐 כוכבי לכת" },
  { value: "bubbles", label: "🫧 בועות ים" },
  { value: "custom_png", label: "PNG מותאם" },
];

export const FONT_OPTIONS: FontFamily[] = ["Heebo", "Rubik", "Varela Round", "Secular One", "Suez One", "Karantina", "Frank Ruhl Libre"];

/** Fonts that ship a real bold weight (others render at 400 to avoid faux-bold). */
export const BOLD_FONTS: FontFamily[] = ["Heebo", "Rubik", "Karantina", "Frank Ruhl Libre"];

/** A backdrop guests can choose for the green screen. `src` is "builtin:<key>" (drawn in code) or an https image URL. */
export interface Backdrop { id: string; name: string; src: string }

/**
 * "Star" photo templates. kind "with": pose next to a star (a photo or cutout the event owner supplies);
 * kind "you": the guest becomes the star (e.g. a sky + a cape overlay, and the guest "flies").
 * Layers, back to front: bg → back overlay → the guest (cut out by the AI person mask) → front overlay.
 * `box` is where the guest should be in the template (0..1 of its width/height): horizontal centre, floor line
 * (bottom of the body) and body height. The booth guides the guest into it and fits the cut-out exactly.
 */
export interface StarBox { cx: number; bottom: number; h: number }
export interface StarTemplate {
  id: string; name: string; kind: "with" | "you";
  bg: string | null; back: string | null; front: string | null;
  box: StarBox;
}

/** A cardboard figure to pose with: a built-in original character ("builtin:…") or an uploaded transparent PNG. */
export interface Figure { id: string; name: string; src: string; side: "left" | "right"; scale: number }
export const BUILTIN_FIGURES = ["footballer", "ringmaster", "astronaut", "princess"] as const;
export type BuiltinFigure = (typeof BUILTIN_FIGURES)[number];

export const BUILTIN_BACKDROPS = ["bigtop", "curtain", "nightfair", "spotlight", "poster", "castle", "ballroom", "jungle", "savanna", "galaxy", "moon", "underwater", "beach"] as const;
export type BuiltinBackdrop = (typeof BUILTIN_BACKDROPS)[number];

export const DEFAULT_BACKDROPS: Backdrop[] = [
  { id: "bigtop", name: "בתוך האוהל הגדול", src: "builtin:bigtop" },
  { id: "curtain", name: "הבמה עם הווילון", src: "builtin:curtain" },
  { id: "nightfair", name: "יריד בלילה", src: "builtin:nightfair" },
  { id: "spotlight", name: "זרקורים בזירה", src: "builtin:spotlight" },
  { id: "poster", name: "פוסטר קרקס וינטג׳", src: "builtin:poster" },
];

export interface Preset {
  name: string;
  emoji: string;
  values: Partial<BoothConfig>;
}

/** The circus palette used by the circus presets and the live event. */
export const CIRCUS = { bg: "#FFF4E0", accent: "#C8102E", banner: "#FFF9EE", text: "#7A0A1C", gold: "#E8B53A" };

export const PRESETS: Preset[] = [
  {
    name: "קרקס · קולאז' עם נורות",
    emoji: "🎪",
    values: {
      layout_mode: "collage_2x2", aspect_ratio: "3:2", frame_style: "marquee",
      bg_color: "#7A0A1C", accent_color: "#E8B53A", banner_bg_color: "#FFF4E0", text_color: "#7A0A1C",
      font_family: "Secular One", font_size: 60, border_width: 56, photo_gap: 20, corner_radius: 10,
    },
  },
  {
    name: "קרקס · פולארויד",
    emoji: "🎟️",
    values: {
      layout_mode: "polaroid", aspect_ratio: "4:5", frame_style: "clean_border",
      bg_color: "#FFF4E0", accent_color: "#C8102E", banner_bg_color: "#FFF4E0", text_color: "#7A0A1C",
      font_family: "Secular One", font_size: 58, border_width: 60, photo_gap: 20, corner_radius: 6,
    },
  },
  {
    name: "קולאז' 4 תמונות 10×15",
    emoji: "🖼️",
    values: {
      layout_mode: "collage_2x2", aspect_ratio: "3:2", frame_style: "double_gold",
      bg_color: "#FDF4F8", accent_color: "#D4AF37", banner_bg_color: "#FFFCF5", text_color: "#B98C1E",
      font_family: "Heebo", font_size: 56, border_width: 36, photo_gap: 24, corner_radius: 16,
    },
  },
  {
    name: "תמונה בודדת עם מסגרת זהב",
    emoji: "✨",
    values: {
      layout_mode: "single", aspect_ratio: "2:3", frame_style: "double_gold",
      bg_color: "#1F1B16", accent_color: "#D4AF37", banner_bg_color: "#2A241C", text_color: "#E8C766",
      font_family: "Secular One", font_size: 64, border_width: 60, photo_gap: 28, corner_radius: 10,
    },
  },
  {
    name: "פולארויד רטרו",
    emoji: "📷",
    values: {
      layout_mode: "polaroid", aspect_ratio: "4:5", frame_style: "none",
      bg_color: "#FAF7F0", accent_color: "#C9B79C", banner_bg_color: "#FAF7F0", text_color: "#3B3A36",
      font_family: "Varela Round", font_size: 60, border_width: 64, photo_gap: 20, corner_radius: 4,
    },
  },
  {
    name: "סטריפ 3 תמונות לסטורי",
    emoji: "🎞️",
    values: {
      layout_mode: "strip_3", aspect_ratio: "9:16", frame_style: "confetti",
      bg_color: "#FFF0F6", accent_color: "#EC4899", banner_bg_color: "#FFFFFF", text_color: "#BE185D",
      font_family: "Rubik", font_size: 64, border_width: 48, photo_gap: 20, corner_radius: 24,
    },
  },
];

const LAYOUTS: LayoutMode[] = ["single", "polaroid", "strip_3", "collage_2x2", "star"];
export const isLayout = (v: unknown): v is LayoutMode => LAYOUTS.includes(v as LayoutMode);

export function normalizeConfig(raw: Partial<BoothConfig> | null | undefined): BoothConfig {
  const c = { ...DEFAULT_CONFIG, ...(raw ?? {}) } as BoothConfig;
  const p = Array.isArray(c.prompts) ? c.prompts.map((x) => String(x ?? "").trim()).filter(Boolean) : [];
  c.prompts = p.length ? p : DEFAULT_PROMPTS;
  c.celebrant_name = (typeof c.celebrant_name === "string" && c.celebrant_name.trim()) || "אמה";
  c.logo_text = (typeof c.logo_text === "string" && c.logo_text.trim()) || "Emma's Circus";
  if (!SCREENSAVER_OPTIONS.some((o) => o.value === c.screensaver_style)) c.screensaver_style = "circus";
  if (!["circus", "princess", "jungle", "space", "ocean"].includes(c.theme)) c.theme = "circus";
  if (c.chroma_mode !== "ai") c.chroma_mode = "green";
  if (!Array.isArray(c.figures)) c.figures = DEFAULT_CONFIG.figures;
  if (!Array.isArray(c.star_templates)) c.star_templates = [];
  if (typeof c.screensaver_tagline !== "string") c.screensaver_tagline = "";
  if (!c.texts || typeof c.texts !== "object" || Array.isArray(c.texts)) c.texts = {};
  const bd = Array.isArray(c.backdrops) ? c.backdrops.filter((b) => b && typeof b.id === "string" && typeof b.src === "string") : [];
  c.backdrops = bd.length ? bd : DEFAULT_BACKDROPS;
  const en = Array.isArray(c.enabled_layouts) ? c.enabled_layouts.filter(isLayout) : [];
  c.enabled_layouts = en.length ? Array.from(new Set(en)) : [isLayout(c.layout_mode) ? c.layout_mode : "collage_2x2"];
  c.layout_templates = c.layout_templates && typeof c.layout_templates === "object" ? c.layout_templates : {};
  c.album_cover = { ...DEFAULT_COVER, ...(c.album_cover ?? {}) };
  if (!BLESSING_FONTS.includes(c.blessing_font)) c.blessing_font = "Gveret Levin";
  if (!BLESSING_FRAMES.some((o) => o.value === c.blessing_frame)) c.blessing_frame = "ticket";
  if (!PHOTO_SHAPES.some((o) => o.value === c.photo_shape)) c.photo_shape = "rect";
  return c;
}

/** Effective config for one design: shared settings + that design's visual overrides. */
export function resolveLayout(cfg: BoothConfig, layout: LayoutMode): BoothConfig {
  const t = cfg.layout_templates?.[layout] ?? {};
  const out: BoothConfig = { ...cfg, layout_mode: layout };
  for (const k of TEMPLATE_KEYS) if (t[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = t[k];
  return out;
}

/** Just the visual fields of a config. */
export function pickTemplate(c: Partial<BoothConfig>): Partial<TemplateFields> {
  const out: Record<string, unknown> = {};
  for (const k of TEMPLATE_KEYS) if (c[k] !== undefined) out[k] = c[k];
  return out as Partial<TemplateFields>;
}

export const layoutLabel = (l: LayoutMode) => LAYOUT_OPTIONS.find((o) => o.value === l)?.label ?? l;
export const presetFor = (l: LayoutMode) => PRESETS.find((p) => p.values.layout_mode === l);

export function siteUrl(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env) return env.replace(/\/$/, "");
  if (typeof window !== "undefined") return window.location.origin;
  return "";
}

const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
/** 8-char URL-safe slug (no look-alike characters). */
export function newSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
}

/** n different prompts for one session, in random order (repeats only if the bank is smaller than n). */
export function pickPrompts(bank: string[], n: number): string[] {
  const pool = bank.length ? [...bank] : [...DEFAULT_PROMPTS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return Array.from({ length: n }, (_, i) => pool[i % pool.length]);
}
