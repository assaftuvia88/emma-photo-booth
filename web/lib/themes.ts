/**
 * Event concepts ("themes"): one tap in /admin dresses the whole event — colours, fonts, frames,
 * photo cut, blessing frame, green-screen backdrops, the tablet screensaver and the album stickers.
 * Texts and prompts are left as they are.
 */
import type { AlbumCover, Backdrop, BlessingFont, BlessingFrame, BoothConfig, FontFamily, FrameStyle, LayoutMode, PhotoShape, ScreensaverStyle, TemplateFields } from "./config";

export type ThemeId = "circus" | "princess" | "jungle" | "space" | "ocean";
export const THEME_IDS: ThemeId[] = ["circus", "princess", "jungle", "space", "ocean"];

interface Palette {
  /** frame colour of the framed designs (collage / single / strip) */
  frame: string;
  /** paper colour of the polaroid and of the guest pages */
  paper: string;
  accent: string;
  gold: string;
  text: string;
}

export interface Theme {
  id: ThemeId;
  name: string;
  emoji: string;
  description: string;
  palette: Palette;
  font: FontFamily;
  blessingFont: BlessingFont;
  frame: FrameStyle;
  polaroidFrame: FrameStyle;
  shape: PhotoShape;
  blessingFrame: BlessingFrame;
  screensaver: ScreensaverStyle;
  tagline: string;
  backdrops: Backdrop[];
  stickers: string[];
  /** the 8 pictures of the proximity check (phone ↔ tablet) */
  pics: string[];
  cover: Pick<AlbumCover, "bg_color" | "text_color" | "accent_color" | "font_family">;
}

export const THEMES: Record<ThemeId, Theme> = {
  circus: {
    id: "circus", name: "קרקס", emoji: "🎪", description: "אדום-זהב, נורות, אוהל וזרקורים",
    palette: { frame: "#7A0A1C", paper: "#FFF4E0", accent: "#E8B53A", gold: "#E8B53A", text: "#7A0A1C" },
    font: "Secular One", blessingFont: "Gveret Levin", frame: "marquee", polaroidFrame: "clean_border", shape: "rect", blessingFrame: "ticket",
    screensaver: "circus", tagline: "✦ ברוכים הבאים לקרקס ✦",
    backdrops: [
      { id: "bigtop", name: "בתוך האוהל הגדול", src: "builtin:bigtop" },
      { id: "curtain", name: "הבמה עם הווילון", src: "builtin:curtain" },
      { id: "nightfair", name: "יריד בלילה", src: "builtin:nightfair" },
      { id: "spotlight", name: "זרקורים בזירה", src: "builtin:spotlight" },
      { id: "poster", name: "פוסטר קרקס וינטג׳", src: "builtin:poster" },
    ],
    stickers: ["🎈", "⭐", "🎪", "✨", "🎉", "🍿", "🤡", "🎠"],
    pics: ["🦁", "🐘", "🎈", "🤡", "🎪", "🍿", "⭐", "🐵"],
    cover: { bg_color: "#5B2A3C", text_color: "#F6E7C1", accent_color: "#D4AF37", font_family: "Secular One" },
  },
  princess: {
    id: "princess", name: "נסיכות וקסם", emoji: "👑", description: "ורוד וזהב, כתרים, נצנצים וטירה",
    palette: { frame: "#C2185B", paper: "#FFF0F6", accent: "#E0B84F", gold: "#E0B84F", text: "#8E1E5A" },
    font: "Suez One", blessingFont: "Gveret Levin", frame: "sparkles", polaroidFrame: "sparkles", shape: "arch", blessingFrame: "hearts",
    screensaver: "princess", tagline: "✨ ברוכים הבאים לממלכה ✨",
    backdrops: [
      { id: "castle", name: "טירת הנסיכה", src: "builtin:castle" },
      { id: "ballroom", name: "אולם הנשף", src: "builtin:ballroom" },
    ],
    stickers: ["👑", "🦄", "✨", "🏰", "💖", "🧚", "🌸", "💎"],
    pics: ["👑", "🦄", "🏰", "💖", "🧚", "🌸", "💎", "🎀"],
    cover: { bg_color: "#7A1F4F", text_color: "#FFE9F3", accent_color: "#E0B84F", font_family: "Suez One" },
  },
  jungle: {
    id: "jungle", name: "ג׳ונגל וספארי", emoji: "🦁", description: "ירוקים וצהוב, עלים, חיות ושקיעה",
    palette: { frame: "#1F5A2A", paper: "#FBF6E4", accent: "#F2B630", gold: "#F2B630", text: "#1B4D20" },
    font: "Karantina", blessingFont: "Gveret Levin", frame: "leaves", polaroidFrame: "leaves", shape: "scallop", blessingFrame: "ribbon",
    screensaver: "jungle", tagline: "🌿 ברוכים הבאים לג׳ונגל 🌿",
    backdrops: [
      { id: "jungle", name: "עמוק בג׳ונגל", src: "builtin:jungle" },
      { id: "savanna", name: "שקיעה בסוואנה", src: "builtin:savanna" },
    ],
    stickers: ["🦁", "🐒", "🦒", "🐘", "🌴", "🦜", "🐯", "🍌"],
    pics: ["🦁", "🐒", "🦒", "🐘", "🌴", "🦜", "🐯", "🍌"],
    cover: { bg_color: "#24502A", text_color: "#FFF4D0", accent_color: "#F2B630", font_family: "Karantina" },
  },
  space: {
    id: "space", name: "חלל", emoji: "🚀", description: "כחול לילה וסגול, כוכבים, כוכבי לכת וירח",
    palette: { frame: "#0B1026", paper: "#EEF0FF", accent: "#7C5CFF", gold: "#FFD166", text: "#1E1B4B" },
    font: "Rubik", blessingFont: "Playpen Sans Hebrew", frame: "planets", polaroidFrame: "stars", shape: "oval", blessingFrame: "stars",
    screensaver: "space", tagline: "🚀 ברוכים הבאים לחלל 🚀",
    backdrops: [
      { id: "galaxy", name: "גלקסיה", src: "builtin:galaxy" },
      { id: "moon", name: "על הירח", src: "builtin:moon" },
    ],
    stickers: ["🚀", "🪐", "👩‍🚀", "⭐", "🌙", "☄️", "👽", "🛸"],
    pics: ["🚀", "🪐", "👩‍🚀", "⭐", "🌙", "☄️", "👽", "🛸"],
    cover: { bg_color: "#141238", text_color: "#EDE9FF", accent_color: "#FFD166", font_family: "Rubik" },
  },
  ocean: {
    id: "ocean", name: "ים ובת ים", emoji: "🧜‍♀️", description: "טורקיז ותכלת, בועות, צדפים ומתחת למים",
    palette: { frame: "#0077A8", paper: "#EAF8FB", accent: "#FFB703", gold: "#FFB703", text: "#03506F" },
    font: "Varela Round", blessingFont: "Gveret Levin", frame: "bubbles", polaroidFrame: "bubbles", shape: "scallop", blessingFrame: "scallop",
    screensaver: "ocean", tagline: "🫧 ברוכים הבאים מתחת לים 🫧",
    backdrops: [
      { id: "underwater", name: "מתחת למים", src: "builtin:underwater" },
      { id: "beach", name: "חוף הים", src: "builtin:beach" },
    ],
    stickers: ["🧜‍♀️", "🐠", "🐚", "🐙", "🌊", "🐳", "⭐", "🫧"],
    pics: ["🧜‍♀️", "🐠", "🐚", "🐙", "🐳", "🦀", "🐬", "🐢"],
    cover: { bg_color: "#035A7A", text_color: "#E9FBFF", accent_color: "#FFB703", font_family: "Varela Round" },
  },
};

export const themeOf = (c: Pick<BoothConfig, "theme"> | null | undefined): Theme => THEMES[c?.theme ?? "circus"] ?? THEMES.circus;

const ASPECT: Record<LayoutMode, TemplateFields["aspect_ratio"]> = { polaroid: "4:5", collage_2x2: "3:2", single: "2:3", strip_3: "9:16", star: "3:2" };

/** The visual design of one layout in a theme. */
function templateFor(t: Theme, layout: LayoutMode): Partial<TemplateFields> {
  const p = t.palette;
  if (layout === "polaroid") {
    return {
      aspect_ratio: ASPECT.polaroid, frame_style: t.polaroidFrame, photo_shape: t.shape, bg_color: p.paper, accent_color: t.id === "circus" ? "#C8102E" : p.accent,
      banner_bg_color: p.paper, text_color: p.text, font_family: t.font, font_size: 44, border_width: 60, photo_gap: 4, corner_radius: 24,
      custom_overlay_url: null, bg_image_url: null,
    };
  }
  return {
    aspect_ratio: ASPECT[layout], frame_style: t.frame, photo_shape: layout === "collage_2x2" ? "rect" : t.shape, bg_color: p.frame, accent_color: p.gold,
    banner_bg_color: p.paper, text_color: p.text, font_family: t.font, font_size: 60, border_width: 56, photo_gap: 20, corner_radius: 12,
    custom_overlay_url: null, bg_image_url: null,
  };
}

/** Everything a theme changes, as a config patch (texts, prompts, logo and event details are kept). */
export function themePatch(t: Theme, cfg: BoothConfig): Partial<BoothConfig> {
  const layouts: LayoutMode[] = ["polaroid", "collage_2x2", "single", "strip_3", "star"];
  const templates = Object.fromEntries(layouts.map((l) => [l, templateFor(t, l)])) as BoothConfig["layout_templates"];
  const base = templateFor(t, cfg.layout_mode);
  return {
    theme: t.id,
    ...base,
    layout_templates: templates,
    blessing_frame: t.blessingFrame,
    blessing_font: t.blessingFont,
    backdrops: t.backdrops,
    screensaver_style: t.screensaver,
    screensaver_tagline: t.tagline,
    album_cover: { ...cfg.album_cover, ...t.cover },
  };
}
