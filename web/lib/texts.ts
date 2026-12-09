import { THEMES, type ThemeId } from "./themes";
/**
 * Every guest-facing text, editable in /admin → "טקסטים". booth_config.texts holds only overrides;
 * an empty override falls back to the default. Placeholders: {name} = the celebrant, plus the
 * per-text ones listed in `vars` (e.g. {guest}, {seconds}).
 */
export type TextGroup = "phone" | "booth" | "result" | "poster";

export interface TextDef { key: string; group: TextGroup; label: string; def: string; vars?: string }

export const TEXT_GROUPS: { id: TextGroup; title: string }[] = [
  { id: "booth", title: "📺 מסך האייפד" },
  { id: "phone", title: "📱 הטלפון של האורחים (תור)" },
  { id: "result", title: "🖼️ דף התמונה בטלפון" },
  { id: "poster", title: "🖨️ השלט המודפס" },
];

export const TEXT_DEFS: TextDef[] = [
  // tablet
  { key: "ss_greeting", group: "booth", label: "ברכה בשומר המסך", def: "יום הולדת שמח {name}!" },
  { key: "b_hint_queue", group: "booth", label: "הזמנה להצטלם (עם תור)", def: "📸 רוצים להצטלם? סרקו את הקוד שבשלט" },
  { key: "b_hint_noqueue", group: "booth", label: "הזמנה להצטלם (בלי תור)", def: "📸 גשו להצטלם!" },
  { key: "b_on_stage", group: "booth", label: "כותרת מעל שם המצטלמים", def: "עכשיו בזירה 🎪" },
  { key: "b_press_phone", group: "booth", label: "הנחיה ללחוץ בטלפון", def: "לחצו \"צלמו!\" בטלפון כשאתם מוכנים 📲" },
  { key: "b_pick", group: "booth", label: "חובת נוכחות: מעל 2 הציורים", def: "{guest}, לחצו על הציור שמופיע לכם בטלפון:", vars: "{guest} = שם האורח" },
  { key: "b_pick_wrong", group: "booth", label: "חובת נוכחות: ציור לא נכון", def: "לא זה 🙂 הסתכלו בטלפון, הציור התחלף" },
  { key: "b_checked", group: "booth", label: "חובת נוכחות: אחרי האישור", def: "✓ מעולה! עכשיו לחצו \"צלמו!\" בטלפון 📲" },
  { key: "b_starting", group: "booth", label: "רגע לפני הצילום", def: "מתחילים! 📸" },
  { key: "b_preparing", group: "booth", label: "מתחת להנחיה", def: "מתכוננים… 🎪" },
  { key: "b_processing", group: "booth", label: "בזמן עיבוד התמונה", def: "מכינים את התמונה שלכם… ✨" },
  { key: "b_ready", group: "booth", label: "כותרת כשהתמונה מוכנה", def: "התמונה מוכנה! 🎉" },
  { key: "b_in_phone", group: "booth", label: "התמונה נשלחה לטלפון", def: "התמונה כבר בטלפון שלכם! 📲" },
  { key: "b_scan_too", group: "booth", label: "הזמנה לסרוק גם", def: "רוצים גם? סרקו את הקוד" },
  { key: "b_scan_take", group: "booth", label: "סרקו (בלי תור)", def: "סרקו וקחו את התמונה 📲" },

  // phone queue
  { key: "q_title", group: "phone", label: "כותרת ההרשמה", def: "נרשמים לצילום 🎪" },
  { key: "q_sub", group: "phone", label: "שורת הסבר בהרשמה", def: "שם, סוג תמונה ורקע, ואתם בתור" },
  { key: "q_name_ph", group: "phone", label: "שדה השם", def: "השם שלכם" },
  { key: "q_name_err", group: "phone", label: "כששוכחים שם", def: "כתבו שם כדי שיראו מי בתור" },
  { key: "q_continue", group: "phone", label: "כפתור המשך", def: "המשך" },
  { key: "q_design_title", group: "phone", label: "בחירת סוג תמונה", def: "איזה סוג תמונה?" },
  { key: "q_backdrop_title", group: "phone", label: "בחירת רקע", def: "בחרו רקע קרקסי 🎪" },
  { key: "q_join", group: "phone", label: "כפתור כניסה לתור", def: "נכנסים לתור ✨" },
  { key: "q_closed", group: "phone", label: "כשהתור סגור", def: "התור סגור כרגע" },
  { key: "q_skipped", group: "phone", label: "כשהתור עבר", def: "התור שלכם עבר 😕 אפשר להירשם שוב" },
  { key: "q_hello", group: "phone", label: "שלום בהמתנה", def: "היי {guest} 👋", vars: "{guest} = שם האורח" },
  { key: "q_next", group: "phone", label: "כשאתם הבאים", def: "אתם הבאים! 🎉" },
  { key: "q_ahead", group: "phone", label: "מעל מספר הממתינים", def: "לפניכם" },
  { key: "q_now", group: "phone", label: "מי מצטלם עכשיו", def: "עכשיו בזירה:" },
  { key: "q_blessing_title", group: "phone", label: "הזמנה לכתוב ברכה בהמתנה", def: "כתבו ברכה ל{name} בינתיים" },
  { key: "q_blessing_ph_polaroid", group: "phone", label: "רמז בשדה הברכה (פולארויד)", def: "היא תיכתב על הפולארויד ✍️" },
  { key: "q_blessing_ph", group: "phone", label: "רמז בשדה הברכה (אחר)", def: "היא תופיע ליד התמונה באלבום 💌" },
  { key: "q_leave", group: "phone", label: "יציאה מהתור", def: "יציאה מהתור" },
  { key: "q_leave_confirm", group: "phone", label: "אישור יציאה מהתור", def: "לצאת מהתור? המקום שלכם יימחק" },
  { key: "q_line_btn", group: "phone", label: "כפתור מי בתור", def: "מי בתור" },
  { key: "q_turn_title", group: "phone", label: "כשמגיע התור", def: "התור שלכם! 🎉" },
  { key: "q_turn_sub", group: "phone", label: "הנחיה מעל הכפתור", def: "עמדו מול המצלמה ולחצו כשאתם מוכנים" },
  { key: "q_shutter", group: "phone", label: "הכפתור העגול", def: "צלמו!" },
  { key: "q_pick_title", group: "phone", label: "חובת נוכחות: מעל הציור", def: "גשו לעמדה ולחצו במסך הגדול על הציור הזה:" },
  { key: "q_checked", group: "phone", label: "חובת נוכחות: אחרי האישור", def: "✓ אושר! עכשיו לחצו:" },
  { key: "q_turn_left", group: "phone", label: "זמן שנשאר ללחוץ", def: "התור שמור לכם עוד {seconds} שניות", vars: "{seconds} = שניות" },
  { key: "q_get_ready", group: "phone", label: "לפני הספירה", def: "היכונו…" },
  { key: "q_look", group: "phone", label: "בזמן הספירה", def: "הסתכלו על המצלמה! 👀" },
  { key: "q_starting", group: "phone", label: "התחלת הצילום", def: "מתחילים! 🎪" },
  { key: "q_processing", group: "phone", label: "בזמן עיבוד", def: "מכינים את התמונה…" },
  { key: "q_opens_here", group: "phone", label: "התמונה תיפתח בטלפון", def: "התמונה תיפתח כאן לבד ✨" },
  { key: "q_album_link", group: "phone", label: "קישור לאלבום", def: "לאלבום של האירוע 📸" },

  // result page
  { key: "p_title", group: "result", label: "כותרת", def: "התמונה שלכם מוכנה ✨" },
  { key: "p_save", group: "result", label: "כפתור שמירה", def: "שמירה בגלריה" },
  { key: "p_share", group: "result", label: "כפתור שיתוף", def: "שיתוף" },
  { key: "p_blessing_card", group: "result", label: "הזמנה לכתוב ברכה", def: "💌 השאירו ברכה לחוגגת" },
  { key: "p_album", group: "result", label: "כפתור לאלבום", def: "לכל האלבום 📸" },
  { key: "p_again", group: "result", label: "כפתור להצטלם שוב", def: "📸 להצטלם שוב" },

  // poster
  { key: "poster_tagline", group: "poster", label: "שורה מתחת ללוגו", def: "✦ עמדת הצילום ✦" },
  { key: "poster_headline", group: "poster", label: "כותרת מעל הקוד", def: "📸 סרקו והיכנסו לתור!" },
  { key: "poster_step1", group: "poster", label: "שלב 1", def: "מכוונים את מצלמת הטלפון לקוד 📱" },
  { key: "poster_step2", group: "poster", label: "שלב 2", def: "כותבים שם, בוחרים תמונה ורקע קרקסי 🎪" },
  { key: "poster_step3", group: "poster", label: "שלב 3", def: "מחכים בתור (ואפשר לכתוב ברכה ל{name})" },
  { key: "poster_step4", group: "poster", label: "שלב 4", def: "כשמגיע התור, לוחצים \"צלמו!\" בטלפון" },
  { key: "poster_step5", group: "poster", label: "שלב 5", def: "התמונה נפתחת אצלכם בטלפון ✨" },
];

const DEFS = new Map(TEXT_DEFS.map((d) => [d.key, d]));
export const isTextKey = (k: string) => DEFS.has(k);

export type T = (key: string, vars?: Record<string, string | number>) => string;

/** Text lookup for a config: override (if non-empty) → default, then {placeholders}. */
export function makeT(cfg: { texts?: Record<string, string> | null; celebrant_name?: string; theme?: ThemeId } | null | undefined): T {
  const emoji = cfg?.theme && cfg.theme !== "circus" ? THEMES[cfg.theme]?.emoji : null;
  return (key, vars) => {
    const own = cfg?.texts?.[key]?.trim();
    // built-in texts carry the circus tent; other concepts swap in their own emoji
    const raw = own || (emoji ? (DEFS.get(key)?.def ?? key).replaceAll("רקע קרקסי", "רקע").replaceAll("🎪", emoji) : DEFS.get(key)?.def || key);
    const all: Record<string, string | number> = { name: cfg?.celebrant_name || "אמה", ...vars };
    return raw.replace(/\{(\w+)\}/g, (m, v: string) => (v in all ? String(all[v]) : m));
  };
}
