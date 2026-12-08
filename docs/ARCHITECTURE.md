# ARCHITECTURE — Emma's iPad Photo Booth & Event Album

> Owner: **architect** agent. Single source of truth for `frontend-canvas`, `supabase-security` and `verifier`.
> Status: **gap analysis of an existing, working app** (`web/`, `supabase/schema.sql`,
> branch `feature/ecc-agent-harness`). Prefer precise fixes over rewrites. Contracts below describe the code
> **as it is**. Do not rename them unless a gap item says so.

---

## 1. System diagram

```mermaid
flowchart LR
  subgraph iPad["iPad Safari: /booth (kiosk)"]
    CAM["getUserMedia front camera<br/>preview CSS scaleX(-1)<br/>capture un-mirrored"] --> SHOTS["Img[] shots"]
    SHOTS --> RF["renderFinal → drawComposition<br/>(lib/compose.ts + lib/geometry.ts)"]
    SHOTS --> GIF["makeGif (gifenc)"]
    RF --> UP["Storage upload (anon)<br/>sessions/&lt;id&gt;/final.jpg · anim.gif · raw_N.jpg"]
    GIF --> UP
    UP --> INS["INSERT photo_sessions (anon, RLS)"]
    INS --> QR["QR (qrcode.react) → /p/&lt;id&gt;"]
    QR --> BLS["blessing: polaroid → stampPolaroidBlessing<br/>(re-render + upload blessing_&lt;ts&gt;.jpg + UPDATE)<br/>others → UPDATE guest_message"]
  end

  subgraph SB["Supabase"]
    ST[("Storage bucket booth-media (public read)")]
    PS[("photo_sessions")]
    BC[("booth_config id=1")]
    SEC[("booth_secrets id=1 (PIN), no anon access")]
    RT{{"Realtime: postgres_changes + Broadcast"}}
  end

  UP --> ST
  INS --> PS
  BLS --> ST
  BLS --> PS
  PS -- postgres_changes --> RT
  BC -- postgres_changes --> RT
  RT --> ALBUM["/album: flip-book + masonry grid + lightbox"]
  RT --> GUEST["/p/[id]: image · GIF · raws · blessing · download · share"]
  RT --> iPad

  REMOTE["/remote (phone)"] -- "broadcast trigger-shot {layout?}" --> RT
  RT -- "broadcast trigger-shot" --> iPad
  iPad -- "broadcast booth-status (on change + every 10 s)" --> RT
  RT -- "booth-status" --> REMOTE

  ADMIN["/admin (PinGate)<br/>tab 1 עיצוב ותבנית · tab 2 כריכת האלבום · tab 3 ניהול תמונות ואלבום"] -- "fetch + pin" --> API["/api/admin/* (Next.js route handlers)<br/>checkPin → service-role client"]
  API --> BC
  API --> SEC
  API --> PS
  API --> ST
  ADMIN -- "useBoothConfig (anon read + Realtime)" --> RT
```

Key facts:
- The browser only has the **anon** key (`lib/supabase.ts#supabase()`). Every privileged write goes through `/api/admin/*`
  (`lib/supabaseAdmin.ts`, service role, PIN checked server-side).
- **One renderer.** `/admin` live preview, booth design picker thumbnails, booth final output, the polaroid blessing
  re-render (booth and `/p/[id]`) all call `drawComposition` (through `CompositionCanvas` or `renderFinal`).

---

## 2. Database schema

File: **`supabase/schema.sql`** (moved from the old migrations folder in G1). One idempotent file:
`create … if not exists`, `add column if not exists`, `drop policy if exists` + `create policy`, `on conflict do nothing`.

### 2.1 `public.booth_config`: single row, Realtime, public read

| Column | Type | Default | Constraint | Purpose |
|---|---|---|---|---|
| `id` | int PK | `1` | `check (id = 1)` | single active row |
| `event_title` | text not null | `'יום הולדת שמח אמה!'` | (API: ≤120 chars) | banner title on every image, page headers |
| `event_subtitle` | text not null | `''` | (API: ≤160) | optional second banner line |
| `layout_mode` | text not null | `'collage_2x2'` | in `single, polaroid, strip_3, collage_2x2` | default design; API keeps it = `enabled_layouts[0]` |
| `aspect_ratio` | text not null | `'3:2'` | in `3:2, 2:3, 4:5, 1:1, 9:16` | base output size (see §7) |
| `frame_style` | text not null | `'double_gold'` | in `none, clean_border, double_gold, confetti, custom_png` | base frame |
| `custom_overlay_url` | text null | null | (API: https only, see G3) | transparent PNG drawn last when `frame_style = custom_png` |
| `bg_color` | text not null | `'#FDF4F8'` | (API: `^#[0-9a-fA-F]{6}$`) | canvas background |
| `accent_color` | text not null | `'#D4AF37'` | hex | frame lines, confetti, UI accent |
| `banner_bg_color` | text not null | `'#FFFCF5'` | hex | banner/caption strip, empty-slot fill |
| `text_color` | text not null | `'#B98C1E'` | hex | banner text |
| `font_family` | text not null | `'Heebo'` | in `Heebo, Rubik, Varela Round, Secular One` | banner font |
| `font_size` | int not null | `56` | 12–200 | title px (subtitle = 0.55×) |
| `border_width` | int not null | `36` | 0–300 | outer margin px |
| `photo_gap` | int not null | `24` | 0–200 | gap between slots/banner px |
| `corner_radius` | int not null | `16` | 0–300 | slot/banner radius px |
| `prompts` | jsonb not null | 4 Hebrew prompts | `jsonb_typeof = 'array'` (API: ≤4 × ≤120 chars) | text shown before shot N |
| `countdown_seconds` | int not null | `3` | 1–10 | per-shot countdown |
| `auto_reset_seconds` | int not null | `25` | 5–600 | done-screen auto reset (starts only after upload succeeded) |
| `enable_gif` | boolean not null | `true` | none | build `anim.gif` for multi-shot layouts |
| `enabled_layouts` | jsonb not null | `'["collage_2x2"]'` | array, 1–4 items, `<@ '["single","polaroid","strip_3","collage_2x2"]'` | designs guests can pick at the booth (**user feature, keep**) |
| `layout_templates` | jsonb not null | `'{}'` | `jsonb_typeof = 'object'` | per-design overrides of the 12 `TEMPLATE_KEYS` (**keep**) |
| `blessing_font` | text not null | `'Gveret Levin'` | (API: in `BLESSING_FONTS`) | handwriting font for blessings (**keep**) |
| `album_cover` | jsonb not null | `'{}'` | `jsonb_typeof = 'object'` | flip-book cover `{style,title,subtitle,image_url,bg_color,text_color,accent_color,font_family,back_text}` (**keep**) |
| `updated_at` | timestamptz not null | `now()` | trigger `touch_updated_at` | change tracking |

**No `admin_pin` column here.** See §9 D1.

`TEMPLATE_KEYS` (`lib/config.ts`): `aspect_ratio, frame_style, custom_overlay_url, bg_color, accent_color, banner_bg_color,
text_color, font_family, font_size, border_width, photo_gap, corner_radius`. Effective design = `resolveLayout(cfg, layout)`
= base config overlaid with `layout_templates[layout]`.

### 2.2 `public.booth_secrets`: single row, **no anon/authenticated privileges**

| Column | Type | Default | Constraint | Purpose |
|---|---|---|---|---|
| `id` | int PK | `1` | `check (id = 1)` | single row |
| `admin_pin` | text not null | `'1234'` | (API: new PIN `^\d{4,12}$`) | admin PIN, read only by `checkPin` (service role) |
| `updated_at` | timestamptz not null | `now()` | trigger | none |

### 2.3 `public.photo_sessions`: Realtime, public read

| Column | Type | Default | Constraint | Purpose |
|---|---|---|---|---|
| `id` | text PK | none | `~ '^[A-Za-z0-9_-]{8}$'` | 8-char slug (`newSessionId()`, no look-alike chars), used in `/p/<id>` and Storage folder |
| `final_image_url` | text not null | none | RLS: must be own `sessions/<id>/final.jpg` | composed image |
| `gif_url` | text null | none | RLS: null or own `anim.gif` | animated GIF (multi-shot + `enable_gif`) |
| `raw_photo_urls` | jsonb not null | `'[]'` | array, ≤4 items (G2: each must be own `raw_[1-4].jpg`) | un-mirrored single shots (long edge ≤2048) |
| `guest_message` | text null | none | ≤280 chars | blessing text (polaroid: ≤140 enforced client-side) |
| `layout_mode` | text null | none | null or one of 4 layouts | design the guest chose |
| `template` | jsonb null | none | (G2: null or object, size-capped) | snapshot `pickTemplate(cfg) + layout_mode + event_title + event_subtitle + blessing_font` so `/p` can re-render the polaroid later |
| `blessing_image_url` | text null | none | RLS: null or own `blessing_<ts>.jpg` | polaroid with blessing written on it; `displayImage()` prefers it |
| `created_at` | timestamptz not null | `now()` | index `photo_sessions_created_idx (created_at desc)` | ordering |

Legacy upgrade statements (drop `print_*`, `status`, `expected_shots`, `print_mode`) stay so older installs upgrade in place.

---

## 3. RLS & privilege matrix

RLS is **enabled** on all three tables. `anon` and `authenticated` are treated identically (no Supabase Auth is used).

| Role | Object | SELECT | INSERT | UPDATE | DELETE | Condition / notes |
|---|---|---|---|---|---|---|
| anon | `booth_config` | ✅ all cols | ❌ | ❌ | ❌ | policy `config readable by everyone`; grants revoked for I/U/D |
| anon | `booth_secrets` | ❌ | ❌ | ❌ | ❌ | `revoke all`; no policy, so invisible |
| anon | `photo_sessions` | ✅ all cols | ✅ cols `id, final_image_url, gif_url, raw_photo_urls, layout_mode, template` | ✅ cols `guest_message, blessing_image_url` only | ❌ | INSERT check: final = own `final.jpg`, gif null/own `anim.gif`, `guest_message is null` (+G2). UPDATE check: `blessing_image_url` null/own `blessing_*.jpg` |
| anon | `storage.objects` bucket `booth-media` | public URL read (bucket `public=true`) | ✅ name `^sessions/[A-Za-z0-9_-]{8}/(final\.jpg\|anim\.gif\|raw_[1-4]\.jpg\|blessing_[0-9]{10,14}\.jpg)$` | ❌ (no overwrite) | ❌ | bucket limits: 25 MiB, `image/jpeg, image/png, image/gif` |
| service_role (only in `/api/admin/*`) | `booth_config` | ✅ | n/a | ✅ whitelisted + validated fields (`sanitize`) | ❌ | after `checkPin` |
| service_role | `booth_secrets` | ✅ (`checkPin`) | n/a | ✅ `admin_pin` (`new_pin`) | ❌ | none |
| service_role | `photo_sessions` | ✅ (admin list) | ❌ | ❌ | ✅ by id | delete also removes `sessions/<id>/*` files |
| service_role | Storage | ✅ list | ✅ `overlays/frame-<ts>.png`, `covers/cover-<ts>.(png\|jpg)` | ❌ | ✅ `sessions/<id>/*` | server-chosen paths, magic-byte check, ≤15 MB |
| anyone with anon key | Realtime Broadcast `booth-remote` | receive | send `trigger-shot` / `booth-status` | none | none | public channel, accepted risk (§9 D4) |

Realtime publication `supabase_realtime` contains `booth_config` and `photo_sessions` (postgres_changes respects the SELECT policies).

---

## 4. Folder structure

```
CLAUDE.md                         binding rules for all agents
README.md                         setup guide → must become Hebrew (G9)
docs/ARCHITECTURE.md              this file
supabase/schema.sql               the single idempotent SQL file (G1 done)
web/
  package.json                    deps: supabase-js, gifenc, jszip, lucide-react, next, qrcode.react, react, react-dom
  tsconfig.json                   strict: true, paths @/* → ./*
  next.config.ts                  reactStrictMode
  postcss.config.mjs              @tailwindcss/postcss
  eslint.config.mjs               ← to add (G5)
  .env.example                    NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SITE_URL, SUPABASE_SERVICE_ROLE_KEY
  types/gifenc.d.ts               ambient types for gifenc
  app/
    layout.tsx                    <html lang="he" dir="rtl">, Google Fonts (event + handwriting + cover fonts), viewport-fit=cover
    globals.css                   Tailwind v4 import, theme vars, .btn/.btn-accent/.btn-ghost, .event-theme, .masonry, animations
    page.tsx                      home: links to /booth /album /admin
    booth/page.tsx                kiosk: setup → design picker → prompt/countdown/beep/flash/capture → render/GIF → upload → QR + blessing → auto-reset; clicker keys; Broadcast trigger + status
    remote/page.tsx               phone remote: per-design trigger buttons, live booth status (Broadcast)
    p/[id]/page.tsx               guest page: final/GIF/raw toggle, blessing editor (polaroid live preview), save-to-gallery, WhatsApp/Web Share, link to /album
    album/page.tsx                live album: flip-book (cover + one page per session + back cover) / masonry grid, lightbox, download
    admin/page.tsx                PinGate + 3 tabs: עיצוב ותבנית · כריכת האלבום · ניהול תמונות ואלבום
    api/admin/verify/route.ts     POST: PIN check
    api/admin/config/route.ts     POST: sanitize + update booth_config, optional PIN change
    api/admin/sessions/route.ts   PUT: list sessions · DELETE: delete row + files
    api/admin/upload/route.ts     POST multipart: overlay PNG / cover JPG|PNG → Storage
  components/
    PinGate.tsx                   PIN form, sessionStorage "booth_admin_pin", render-prop children(pin, logout)
    CompositionCanvas.tsx         full-res <canvas> scaled by CSS; draws via drawComposition (sample photos unless `photos`)
    admin/DesignTab.tsx           enabled designs, presets, per-design visual controls, shared texts/prompts/behaviour, PIN change, sticky live preview
    admin/CoverTab.tsx            album cover designer (style, image upload, texts, palettes, font) with live front/back preview
    admin/GalleryTab.tsx          moderation grid, delete, ZIP export (jszip) incl. optional GIF/raws + ברכות.txt
    admin/ui.tsx                  Section, Field, Chips, Slider, ColorInput, Toggle, input class
    album/Book.tsx                RTL flip-book (spread/single mode, swipe, keys, tap zones)
    album/Covers.tsx              FrontCover / BackCover (classic | photo | minimal)
  lib/
    config.ts                     types, defaults, enums/options, presets, DIMENSIONS, normalizeConfig, resolveLayout, pickTemplate, newSessionId, siteUrl, displayImage
    geometry.ts                   computeGeometry, rnd, lcg, confetti constants
    compose.ts                    drawComposition, renderFinal, loadImage (crossOrigin), ensureFonts, canvasToBlob, makeSamplePhotos, fontWeight
    gif.ts                        makeGif (gifenc)
    blessing.ts                   stampPolaroidBlessing, saveBlessingText, sessionTemplate, loadSessionImages, MAX_BLESSING
    hooks.ts                      useBoothConfig (fetch + Realtime + visibility/online catch-up), useThemeVars
    remote.ts                     Broadcast channel/event names, BoothStatus type
    beep.ts                       unlockAudio, beep, shutter (Web Audio)
    download.ts                   saveToGallery, shareWhatsApp (Web Share with file → link → wa.me)
    supabase.ts                   lazy browser client, BUCKET = "booth-media"
    supabaseAdmin.ts              server-only service client, checkPin, json helper
```

---

## 5. Component & module contracts

### 5.1 Rendering (`lib/geometry.ts`, `lib/compose.ts`, `lib/gif.ts`)

```ts
interface Rect { x: number; y: number; w: number; h: number }
interface Geometry {
  W: number; H: number; B: number; G: number; R: number;
  slots: Rect[];                 // 1 (single/polaroid) | 3 (strip_3, top→bottom) | 4 (collage_2x2, RTL order: TR, TL, BR, BL)
  banner: Rect | null;           // bottom strip; polaroid: ≥24% of H
  pad: number;
  title: { text: string; size: number; cy: number } | null;
  subtitle: { text: string; size: number; cy: number } | null;
}
function computeGeometry(c: BoothConfig): Geometry;          // pure; all rects ≥1px; banner ≤60% of inner height

interface Img { el: CanvasImageSource; w: number; h: number }
interface DrawOptions { blessing?: string | null }           // only used when cfg.layout_mode === "polaroid"
function drawComposition(ctx: CanvasRenderingContext2D, cfg: BoothConfig,
  images: (Img | null)[], overlay: Img | null, opts?: DrawOptions): void;
// order: bg → confetti (seeded LCG) → photos (object-cover, rounded clip) → slot frames → banner + RTL text
//        (or polaroid: handwritten blessing + small title) → double-gold outer lines → custom PNG overlay (last)
function renderFinal(cfg: BoothConfig, shots: Img[], overlay: Img | null, opts?: DrawOptions): Promise<HTMLCanvasElement>; // awaits ensureFonts, canvas = DIMENSIONS
function loadImage(url: string): Promise<Img>;               // crossOrigin="anonymous" (required for Storage images)
function ensureFonts(family: string, extra?: string): Promise<void>; // ≤3 s race
function canvasToBlob(c: HTMLCanvasElement, type?: string, quality?: number): Promise<Blob>; // default image/jpeg 0.92
function makeSamplePhotos(): Img[];                          // 4 procedural 1600×900 portraits for previews
function makeGif(shots: Img[], opts?: { maxEdge?: number /*640*/; delay?: number /*650 ms*/ }): Promise<Blob>; // image/gif, loops, yields per frame
```

### 5.2 Blessings (`lib/blessing.ts`)

```ts
const MAX_BLESSING = 140;                                     // polaroid; other designs 280 (DB limit)
function sessionTemplate(s: Pick<PhotoSession,"template"|"layout_mode">, live: BoothConfig|null): BoothConfig|null;
function loadSessionImages(urls: string[]): Promise<Img[]>;
function stampPolaroidBlessing(opts: { id: string; template: BoothConfig; text: string; shots?: Img[]; rawUrls?: string[] }): Promise<string>;
// renderFinal(template, shots, overlay, {blessing:text}) → upload sessions/<id>/blessing_<Date.now()>.jpg (upsert:false)
// → UPDATE photo_sessions set guest_message, blessing_image_url → returns public URL
function saveBlessingText(id: string, text: string): Promise<void>; // UPDATE guest_message only
```

### 5.3 Hooks & components

```ts
function useBoothConfig(): { config: BoothConfig | null; error: string | null };
// select * where id=1 → normalizeConfig; channel `booth-config-<random>` postgres_changes(*) on booth_config;
// re-fetch on SUBSCRIBED, visibilitychange(visible), online; removeChannel on cleanup.
function useThemeVars(config: BoothConfig | null): void;     // --bg --accent --banner --text --font on <body>

<CompositionCanvas config: BoothConfig; photos?: Img[] | null; blessing?: string; className?: string />
// canvas at DIMENSIONS[config.aspect_ratio], CSS-scaled; loads overlay (custom_png) and fonts; redraws on any change.

<Book pages: ReactNode[] /* [front, ...content, back] */; controlsColor?: string; reserveTop?: number /*150*/ />
// spread mode when vw ≥ 700 and landscape; single mode otherwise. RTL: ← / PageDown / swipe-right = next.
<FrontCover cover: AlbumCover; title: string; subtitle: string />   <BackCover cover: AlbumCover; title: string />

<PinGate children: (pin: string, logout: () => void) => ReactNode />
// POST /api/admin/verify; stores pin in sessionStorage "booth_admin_pin"; digits only, 4–12.

<DesignTab pin: string; saved: BoothConfig />   <CoverTab pin: string; saved: BoothConfig />   <GalleryTab pin: string />
```

Other helpers: `saveToGallery(url, filename)`, `shareWhatsApp({ url, imageUrl?, text, filename? })` (`lib/download.ts`);
`unlockAudio()`, `beep(freq=880, ms=140, volume=0.25)`, `shutter()` (`lib/beep.ts`);
`normalizeConfig`, `resolveLayout(cfg, layout)`, `pickTemplate`, `shotCount(layout)`, `newSessionId()`, `siteUrl()`,
`displayImage(s)` (`lib/config.ts`).

### 5.4 `/api/admin/*` routes

All: `export const dynamic = "force-dynamic"`; JSON responses via `json(data, status)`; a wrong PIN waits 600 ms, then returns
**401 `{ error: "קוד שגוי" }`**; an unexpected exception returns **500 `{ error }`**.

| Route | Method | Request | 200 response | Errors |
|---|---|---|---|---|
| `/api/admin/verify` | POST | `{ pin: string }` | `{ ok: true }` | 401 `{ ok:false, error }`, 500 |
| `/api/admin/config` | POST | `{ pin, config: Partial<BoothConfig>, new_pin?: string /* ^\d{4,12}$ */ }` | `{ ok: true, config: BoothConfig }` (updated row) | 400 `{ error }` (DB/constraint, missing config, invalid new_pin after G4), 401, 500 |
| `/api/admin/sessions` | PUT (list; PUT because it carries a JSON body with the PIN) | `{ pin }` | `{ sessions: PhotoSession[] }` (≤2000, newest first) | 400, 401, 500 |
| `/api/admin/sessions` | DELETE | `{ pin, id }` | `{ ok: true }` | 400 bad id / storage / DB, 401, 500 |
| `/api/admin/upload` | POST multipart | `pin`, `file`, `kind: "overlay" \| "cover"` | `{ ok: true, url }` | 400 (no file, >15 MB, overlay not PNG, cover not PNG/JPG), 401, 500 |

`sanitize()` in the config route is the whitelist: unknown keys are dropped; enums via `oneOf`, ints clamped, colours `^#hex6$`,
`enabled_layouts` deduped and `layout_mode := enabled_layouts[0]`, `layout_templates` keys must be layouts and values pass
`sanitizeTemplate`, `album_cover` passes `sanitizeCover`, `prompts` ≤4 × ≤120.

---

## 6. Realtime contracts

| Channel | Used by | Kind | Event / filter | Payload | Catch-up |
|---|---|---|---|---|---|
| `booth-config-<random>` | `useBoothConfig` (booth, remote, p, album, admin) | postgres_changes | `*` on `public.booth_config` | `payload.new: BoothConfig` → `normalizeConfig` | ✅ SUBSCRIBED + visibilitychange + online |
| `album` | `/album` | postgres_changes | `*` on `public.photo_sessions` | INSERT/UPDATE `new: PhotoSession`; DELETE `old: { id }` | SUBSCRIBED only (G6) |
| `p-<id>` | `/p/[id]` | postgres_changes | `*`, filter `id=eq.<id>` | `new: PhotoSession` | none (G6) |
| `admin-sessions` | `GalleryTab` | postgres_changes | `*` on `photo_sessions` | ignored, triggers `PUT /api/admin/sessions` reload | none (G6) |
| `booth-remote` (`REMOTE_CHANNEL`) | `/booth` ⇄ `/remote` | broadcast, `self: false` | `trigger-shot` (`EV_TRIGGER`) remote→booth | `{ at: number; layout?: LayoutMode }`; booth validates with `isLayout`, ignored unless phase is `ready`/`done` with no pending upload | none |
| `booth-remote` | `/booth` → `/remote` | broadcast | `booth-status` (`EV_STATUS`), on change + every 10 s | `BoothStatus { phase: "setup"\|"ready"\|"shooting"\|"processing"\|"done"; shot?; total?; sessionId?; layouts?: {value,label}[]; selected? }` | remote marks status stale after 60 s |

Rule (CLAUDE.md): one channel per concern, `removeChannel` in cleanup, re-fetch on `SUBSCRIBED` **and** `visibilitychange`.

---

## 7. Output dimensions

| `aspect_ratio` | Output px (W×H) | Use |
|---|---|---|
| `3:2` | 1800×1200 | 10×15 cm landscape @300 dpi |
| `2:3` | 1200×1800 | 10×15 cm portrait |
| `4:5` | 1200×1500 | Instagram portrait / polaroid preset |
| `1:1` | 1500×1500 | square |
| `9:16` | 1080×1920 | story / strip preset |

Source: `DIMENSIONS` in `lib/config.ts` (verified). Shots per layout: single 1 · polaroid 1 · strip_3 3 · collage_2x2 4.
Raw shots: JPEG 0.88, long edge ≤2048. Final: JPEG 0.92. GIF: long edge 640, 650 ms/frame, only when >1 shot and `enable_gif`.

---

## 8. Gap list / work plan

### 8.1 Spec compliance matrix (verified by reading the code)

| Spec item | Status | Evidence |
|---|---|---|
| `booth_config` fields + Realtime | ✅ none needed (except file location G1, `admin_pin` → D1) | migration §1, §4 |
| `photo_sessions` + Realtime, 8-char id | ✅ none needed (hardening G2) | migration §2; `newSessionId()` |
| Public bucket `booth-media` + RLS, admin writes server-side | ✅ none needed (hardening G2/G3/G4) | migration §5; `api/admin/*` |
| `/booth`: front camera, `scaleX(-1)` preview, un-mirrored capture | ✅ none needed | `booth/page.tsx` `startCamera`, `capture`, `FLIP_ON_CAPTURE=false` |
| `/booth`: triggers touch + 8 clicker keys + Broadcast | ✅ none needed | `TRIGGER_KEYS`, input-focus guard, `EV_TRIGGER` listener |
| `/booth`: visual + Web Audio countdown, white flash | ✅ none needed | `beep`, `.animate-count`, `.animate-flash` |
| Shared canvas renderer, exact sizes, RTL Hebrew, PNG overlay | ✅ none needed | `compose.ts`, `geometry.ts` |
| gifenc GIF, direct upload, qrcode.react QR, blessing input | ✅ none needed | `gif.ts`, `upload()`, `QRCodeSVG`, `DoneScreen` |
| `/p/[id]`: image, GIF/raw toggle, gallery download, WhatsApp/Web Share, album link | ✅ none needed (catch-up G6) | `p/[id]/page.tsx` |
| `/album`: live gallery, blessings, lightbox, one-click download | ✅ none needed (catch-up G6). Masonry = CSS columns `.masonry`; lightbox with ←/→/Esc; download per card + in lightbox + per book page | `album/page.tsx` |
| `/admin` tab 1 designer: presets, PNG upload, colours/spacing/text, sticky live preview with same renderer | ✅ none needed | `DesignTab.tsx` (`lg:sticky`, `CompositionCanvas`) |
| `/admin` tab 2 moderation: delete, bulk ZIP (jszip) | ✅ none needed | `GalleryTab.tsx` |
| `/admin` tab "כריכת האלבום" (user feature) | ✅ keep | `CoverTab.tsx` |
| Multi-design picking at booth/clicker/remote (user feature) | ✅ keep | `enabled_layouts`, `SELECT_NEXT/PREV`, remote buttons |
| Polaroid blessing written on the image, at booth or from `/p` (user feature) | ✅ keep | `stampPolaroidBlessing` |
| `/remote` Broadcast backup trigger | ✅ none needed | `remote/page.tsx` |
| Unused dependencies | ✅ none needed: all 8 runtime deps are imported (supabase-js: `lib/supabase*.ts`, booth, remote; gifenc: `lib/gif.ts`; jszip: `GalleryTab`; lucide-react: 11 files; qrcode.react: booth; next/react/react-dom: framework). Dev deps are build tools | grep |
| Dead exports | ✅ none needed: every export with no external importer (`DEFAULT_CONFIG`, `SHOTS_BY_LAYOUT`, `fontWeight`, `Geometry`, …) is used inside its own module. Un-exporting is optional, not required | grep |
| SQL at `supabase/schema.sql` | ❌ G1 | |
| `npm run lint` = real ESLint, zero warnings | ❌ G5 | `"lint": "tsc --noEmit"`, 18 `eslint-disable` comments, no config, no eslint deps |
| Hebrew setup guide | ❌ G9 | `README.md` is English |

### 8.2 Work items

Order: **G1 → G2 → G3 → G4** (supabase-security) ∥ **G6 → G7 → G8** (frontend-canvas) → **G5** (verifier sets up ESLint; owners fix
findings in their files) → **G9** → **G10** (verifier, last).

---

**G1 · `supabase-security` · Move the SQL to `supabase/schema.sql`**
- Files: the old migration file → `git mv` to `supabase/schema.sql` (delete the old migrations dir);
  update the header comment; update references in `README.md` (also rewritten in G9) and any code comments.
- Acceptance: `ls supabase` → only `schema.sql`; grep for the old file name / migrations folder → no hits
  outside git history; file applies **twice** to a scratch Postgres with stub `anon`/`authenticated` roles, stub `storage` schema and
  `supabase_realtime` publication (`psql` is available at `/usr/bin/psql`), with no errors.

**G2 · `supabase-security` · Harden `photo_sessions` RLS + legacy `admin_pin` cleanup** (in `supabase/schema.sql`)
1. Replace the `LIKE` URL checks (note: `_` in `raw_`/`blessing_` is a LIKE wildcard, and the leading `%` accepts any scheme or host) with
   anchored regexes through one helper, e.g.
   `create or replace function public.is_own_media(url text, sid text, file_re text) returns boolean language sql immutable as $$
    select url ~ ('^https://[^/]+/storage/v1/object/public/booth-media/sessions/' || sid || '/' || file_re || '$') $$;`
   File patterns: `final\.jpg`, `anim\.gif`, `raw_[1-4]\.jpg`, `blessing_[0-9]{10,14}\.jpg`.
2. INSERT check also validates **every element of `raw_photo_urls`** (today unvalidated: any URL is accepted), e.g.
   `not exists (select 1 from jsonb_array_elements_text(raw_photo_urls) u where not public.is_own_media(u, id, 'raw_[1-4]\.jpg'))`
   (also covers non-string elements failing), plus `blessing_image_url is null`.
3. `template` constraint: `template is null or (jsonb_typeof(template) = 'object' and pg_column_size(template) < 16384)`.
4. Upgrade safety: if an older install has `booth_config.admin_pin`, copy it into `booth_secrets` (only when `booth_secrets.admin_pin`
   is still `'1234'`) inside a `DO` block, then `alter table booth_config drop column if exists admin_pin`.
- Acceptance: as `set role anon`: insert with `http://` URL, a foreign `raw_photo_urls` element, a `template` that is an array, or a
  pre-set `blessing_image_url` → **rejected**; the exact payload the booth sends (`upload()` in `booth/page.tsx`) → **accepted**;
  UPDATE of `guest_message` → accepted; UPDATE of `final_image_url` → permission denied; `select * from booth_secrets` → permission
  denied. SQL still idempotent (G1 test). Add the results table to the agent report.

**G3 · `supabase-security` · Restrict admin-supplied image URLs to the project's own bucket**
- Why: `custom_overlay_url`, `layout_templates.*.custom_overlay_url` and `album_cover.image_url` accept **any** `https://` URL. A
  non-CORS host taints the booth canvas, so `toBlob` throws and every session fails.
- Files: `web/app/api/admin/config/route.ts` (`url()` helper).
- Change: accept only `null` or URLs starting with
  `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/booth-media/(overlays|covers)/` (overlay → `overlays/`, cover → `covers/`),
  ≤500 chars. Anything else is dropped (field left unchanged) as today for invalid values.
- Acceptance: POST config with `custom_overlay_url: "https://example.com/x.png"` → stored value unchanged; with a URL returned by
  `/api/admin/upload` → stored. `tsc`/lint clean.

**G4 · `supabase-security` · Admin API robustness**
- Files: `web/lib/supabaseAdmin.ts`, `web/app/api/admin/config/route.ts`, `web/app/api/admin/sessions/route.ts`.
- Changes:
  1. `checkPin`: constant-time comparison (`crypto.timingSafeEqual` over SHA-256 digests of both strings, so lengths are equal);
     keep the 600 ms delay on failure.
  2. `config` POST: if `new_pin` is present but not `^\d{4,12}$` → **400 `{ error: "קוד PIN חייב להכיל 4–12 ספרות" }`** (today it is
     silently ignored while the UI says "saved").
  3. Hebrew error strings: `"missing config"` → `"חסרות הגדרות לשמירה"`, `"bad id"` → `"מזהה תמונה לא תקין"`.
  4. `sessions` DELETE: list `sessions/<id>/` with `limit: 1000` (blessing re-stamps add a file each time; 100 can orphan files).
- Acceptance: wrong PIN → 401 after ≥600 ms; invalid `new_pin` → 400 and PIN unchanged; deleting a session with >100 files leaves
  `sessions/<id>/` empty; no English strings returned by `/api/admin/*` except raw Supabase error messages.

**G5 · `verifier` (setup) + owners (fixes) · Real ESLint with zero warnings**
- Files: `web/package.json`, `web/package-lock.json`, new `web/eslint.config.mjs`; then any file with findings.
- Changes:
  1. devDependencies: `eslint@^9` (**not 10**: `eslint-plugin-react`, `-import`, `-jsx-a11y` peer ranges stop at ^9) and
     `eslint-config-next@16.5.0` (matches `next`).
  2. **TypeScript version conflict:** `typescript-eslint` / `eslint-config-next@16.5.0` require `typescript >=4.8.4 <6.1.0`, but the repo
     pins `typescript ^7.0.2`. Pin `"typescript": "~6.0.3"` (latest 6.0.x) so `npm install` resolves without `--legacy-peer-deps`.
     Do **not** use `overrides`/`legacy-peer-deps` to force TS 7. Re-run `tsc` after the downgrade.
  3. `eslint.config.mjs` (flat): `...nextCoreWebVitals`, `...nextTypescript` (from `eslint-config-next/core-web-vitals` and
     `eslint-config-next/typescript`), `globalIgnores([".next/**","node_modules/**","next-env.d.ts"])`,
     `linterOptions: { reportUnusedDisableDirectives: "error" }`.
  4. Scripts: `"lint": "eslint . --max-warnings 0"`, add `"typecheck": "tsc --noEmit"`.
  5. Run lint. Each owner fixes findings in their files at the root cause: `frontend-canvas` for `app/(booth|remote|p|album|admin)`,
     `components/**`, `lib/{compose,geometry,gif,blessing,hooks,download,beep}.ts`; `supabase-security` for `app/api/**`,
     `lib/supabase*.ts`. Expected hot spots: render-time ref writes (`choiceRef.current = choice`, `configRef.current = …`,
     `runRef.current = …` in `booth/page.tsx`) and setState-in-effect patterns (`PinGate`, `DesignTab`, `CoverTab`) if the React
     Compiler rules of `eslint-plugin-react-hooks@7` are enabled. Move ref syncing into `useEffect`/`useLayoutEffect` or use event
     callbacks. Remove `eslint-disable` comments that become unused (e.g. `@next/next/no-page-custom-font` in `app/layout.tsx` if
     the rule does not fire in the App Router). Keep `@next/next/no-img-element` disables: `<img>` is intentional (Storage URLs,
     blob/data URLs, no `next/image` optimisation wanted).
  6. Disabling a rule globally is allowed only with a one-line justification comment in `eslint.config.mjs`.
- Acceptance: `npm install` without ERESOLVE; `npm run lint` exit 0 with **0 errors, 0 warnings**; `npx tsc --noEmit` and
  `npm run build` still green; `grep -rn "eslint-disable" web/app web/components web/lib` lists only justified, still-needed directives.

**G6 · `frontend-canvas` · Realtime catch-up on reconnect / iPad wake** (CLAUDE.md convention)
- Files: `web/app/album/page.tsx`, `web/app/p/[id]/page.tsx`, `web/components/admin/GalleryTab.tsx`.
- Change: same pattern as `useBoothConfig`: `load()` on `SUBSCRIBED`, on `visibilitychange` → visible, and on `online`; remove the
  listeners in cleanup. In `/p/[id]`, the `load` must not flip `missing` to true while a row is already shown (only on the first load).
  Optional: extract a tiny `useRealtimeRefetch(load)` helper in `lib/hooks.ts`. If you do, document it in §5.3.
- Acceptance: code review shows all three subscribe callbacks re-fetch on `SUBSCRIBED`, and a `visibilitychange` listener exists and is
  removed on unmount; `removeChannel` still called.

**G7 · `frontend-canvas` · Hebrew-only user-facing text + accessibility nits**
- Files: `web/components/admin/DesignTab.tsx` (`"shot"/"shots"` → `צילום`/`צילומים`), `web/app/booth/page.tsx`
  (`"camera not ready"` → `"המצלמה עוד לא מוכנה"`), `web/lib/blessing.ts` (`"missing photos"` → `"התמונות המקוריות חסרות"`),
  `web/lib/compose.ts` (`"toBlob failed"` → `"יצירת התמונה נכשלה"`), `web/app/layout.tsx` (`description` → Hebrew,
  `appleWebApp.title` → e.g. `"עמדת צילום"`; it shows under the iPad home-screen icon).
  Add Hebrew `aria-label` to icon-only buttons: admin logout (`app/admin/page.tsx`), lightbox close/prev/next (`app/album/page.tsx`),
  GalleryTab refresh + delete, booth `CamError` retry, `FullscreenButton`.
  Add `/remote` (`שלט רחוק`) to the home page link list (`app/page.tsx`).
- Acceptance: `grep -rnE '"(shot|shots|camera not ready|missing photos|toBlob failed)"' web/app web/components web/lib` → none;
  every `<button>` whose only child is an icon has `aria-label`.

**G8 · `frontend-canvas` · CSS layering + RTL comment** (CLAUDE.md rules 2–3)
- Files: `web/app/globals.css`: move `.event-theme` and `.masonry` (+ `.masonry > *`) into `@layer components`, and `html, body` into
  `@layer base`. Unlayered rules currently beat Tailwind utilities (e.g. a `bg-*` utility can't override `.event-theme`'s background).
  `web/components/album/Book.tsx`: add an inline comment on `dir="ltr"` (physical left/right page positioning and 3D flip origin).
- Acceptance: no unlayered selector rules in `globals.css` except `@keyframes`, `:root` vars and `input[type="range"]`, or those
  moved too. Visual check of `/`, `/album` grid, `/remote` unchanged (build + screenshot if Playwright is available).

**G9 · `supabase-security` · Hebrew setup guide**
- Files: `README.md` (rewrite in Hebrew; wrap the body in `<div dir="rtl">` so GitHub renders RTL; code blocks stay LTR).
- Must cover, in this order: what the app is (routes table); **Supabase**: create project → SQL Editor → paste & run
  `supabase/schema.sql` (safe to re-run) → change the PIN (`update booth_secrets set admin_pin = '…' where id = 1;`, recommend
  ≥6 digits) → where to copy URL / anon (publishable) key / service_role (secret) key; **Vercel**: import repo, Root Directory = `web`,
  env-var table with all 4 variables from `web/.env.example` (mark `SUPABASE_SERVICE_ROLE_KEY` server-only, never `NEXT_PUBLIC_`),
  redeploy after changing env vars, HTTPS needed for camera; local dev commands; iPad day-of checklist (Add to Home Screen, tap
  "הפעלת העמדה", Guided Access, Auto-Lock never, light); triggers (touch / clicker keys / `/remote`); designs & blessings & album cover;
  output sizes table; security model summary incl. the PIN-in-`booth_secrets` decision; troubleshooting (camera permission, upload
  retry, Realtime not updating → check publication).
- Acceptance: README prose is Hebrew (English only in code, env names, file paths); every env var in `.env.example` appears; it refers
  to `supabase/schema.sql` (not the old path); commands match `web/package.json` scripts.

**G10 · `verifier` · Final verification (definition of done)**
- Run in `web/`: `npm install`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, all with 0 errors / 0 warnings. Build must pass
  **without** env vars (lazy clients).
- Re-check: dependency usage table (§8.1) still true after G5 (eslint deps are build tools); no new runtime deps added.
- Apply `supabase/schema.sql` twice to scratch Postgres (stubs as in G1) and run the G2 positive/negative role tests.
- Edge-case review per `verifier.md` (camera denied, upload retry gating, clicker while typing, unknown `/p/[id]`, wrong PIN 401,
  `computeGeometry` for every layout × aspect with `border_width=0`, `photo_gap=0`, empty title/subtitle → no NaN, all rects ≥1px).
- Acceptance: report table command → result; list of fixes; anything not verifiable in a real iPad is stated explicitly.

### 8.3 Explicitly out of scope (accepted, see §9)
Rewriting routes, moving to Supabase Auth, private Realtime channels, renaming `PUT /api/admin/sessions`, server-side rate limiting
store, image hosting CDN changes.

---

## 9. Decisions & deviations

| # | Decision | Deviation from the request | Reason |
|---|---|---|---|
| D1 | **Admin PIN lives in `booth_secrets.admin_pin`**, not `booth_config.admin_pin`. | Spec lists `admin_pin` as a `booth_config` column. | `booth_config` must be anon-readable (booth, album, guest pages read it with the public key) and is in the Realtime publication, so every guest could read the PIN. `booth_secrets` has all privileges revoked from anon/authenticated; only `checkPin` (service role, server) reads it. G2 removes any legacy `booth_config.admin_pin`. |
| D2 | Extra columns `enabled_layouts`, `layout_templates`, `blessing_font`, `album_cover` (config) and `layout_mode`, `template`, `blessing_image_url` (sessions). | Not in the original spec. | User-requested features (multi-design picker, per-design templates, polaroid blessing written on the image, flip-book cover). The template snapshot lets `/p/[id]` re-render a polaroid with the original design even after the admin changes it. |
| D3 | `/album` has two views: Hebrew **flip-book** (default) and **masonry grid** with lightbox. | Spec asked for a gallery with lightbox. | User request. Grid view satisfies the original spec. |
| D4 | `/remote` and Broadcast channel `booth-remote` are unauthenticated. | Not specified. | Anyone with the public anon key could send `trigger-shot`. The worst case is an extra photo session. The booth ignores triggers while busy or while an upload is pending. Share the `/remote` link only with the operator. Private Realtime channels need Supabase Auth: out of scope. |
| D5 | Guests are anonymous, so anyone who knows a session id may (re)write its blessing, and the anon key can post sessions into the album. | n/a | Inherent to a login-free booth. Mitigations: 8-char random ids, column-level grants (only `guest_message`/`blessing_image_url` updatable), own-folder URL checks (G2), admin moderation/delete in tab 3. URL host is not pinned to the project (SQL cannot know it), which is accepted risk after G2 anchoring. |
| D6 | Admin list endpoint is `PUT /api/admin/sessions`. | REST purists would use GET/POST. | It carries the PIN in a JSON body. GET with a body is not portable, and it is a working API, so it is not renamed. |
| D7 | PIN brute-force protection = 600 ms delay + constant-time compare (G4) + guide recommends ≥6 digits. | No lockout. | Serverless instances share no memory. A DB-backed lockout would let anyone lock the host out during the party. Accepted risk for a one-evening event. |
| D8 | Front-camera frames are drawn **as delivered** (not flipped); `FLIP_ON_CAPTURE` exists for odd devices. | Spec says "un-mirrored capture". | Equivalent: `getUserMedia` frames are not mirrored; only the CSS preview is. |
| D9 | GIF is produced only for multi-shot designs (strip_3, collage_2x2). | Spec: "gifenc GIF". | A 1-frame GIF is pointless; `single`/`polaroid` have one shot. |
| D10 | TypeScript pinned to 6.0.x (G5). | Repo had TS 7. | Required by the `eslint-config-next`/`typescript-eslint` peer range (`<6.1.0`) so `npm run lint` can be a real ESLint run as CLAUDE.md demands. |


## 10. Camera queue (added after the harness run)

- **Tables:** `booth_queue` (public read: id, name, status `waiting|active|shooting|done|skipped|left`, layout_mode, session_id, timestamps; in `supabase_realtime`) and `booth_queue_tokens` (entry_id → secret token; no anon access).
- **Config:** `booth_config.queue_enabled`, `queue_turn_seconds` (15–300).
- **SECURITY DEFINER RPCs (anon-executable):** `queue_tick()` advances the line (expired turns → skipped; shoots older than 3 min → skipped; next guest only after a grace of `min(auto_reset_seconds,20)` s after the last done turn); `queue_join(name)` → `{entry_id, token}`; `queue_status(token)`; `queue_leave(token)`; `queue_claim(token, layout)` (only the active turn's holder; flips it to `shooting`); `queue_finish(entry, session)` (only if the session exists and was created after the shoot started).
- **Flow:** phone `/queue` polls `queue_status` every 2.5 s and on Realtime changes → on `active` the phone becomes the shutter → `queue_claim` → the booth sees the row switch to `shooting` (Realtime + 4 s heartbeat `queue_tick`) and runs `runSession(layout, entryId)` → after the insert the booth calls `queue_finish` → the phone navigates to `/p/<session_id>`.
- **Booth UI:** while someone holds or waits for a turn, the iPad start button/picker is replaced by the turn card + join QR; with an empty line, walk-ups can tap as usual. Clicker and `/remote` remain operator overrides.
- **Admin:** settings in the design tab; `QueuePanel` (live list) + `POST /api/admin/queue {pin, action: skip|clear}` (service role).

## 11. Circus edition: green screen, backdrops, phone-led flow

- **Schema §8**:
  - `booth_config` gains:
    - `logo_text`
    - `chroma_enabled`, `chroma_key_color`, `chroma_similarity`, `chroma_smoothness`, `chroma_spill`
    - `realism`
    - `backdrops` (jsonb `[{id,name,src}]`, `src` = `builtin:<key>` or a `booth-media/backdrops/` URL)
  - `frame_style` adds `marquee`.
  - `booth_queue` gains `backdrop_id` and `pending_message`.
- **Queue RPCs**:
  - `queue_join(name, layout, backdrop)` and `queue_update(token, layout?, backdrop?, message?)` (waiting/active only).
  - `queue_status` returns the choices.
  - `queue_claim` keeps the stored layout.
  - `queue_finish` copies `pending_message` into `photo_sessions.guest_message`.
- **`lib/chroma.ts` `ChromaKeyer`**:
  - WebGL1 YCbCr keyer with matte choke and spill suppression.
  - Realism pass: backdrop defocus, foreground colour match to the backdrop average, light wrap, S‑curve, vignette, grain.
  - The same class renders the live preview and the full‑resolution capture.
  - `mirrorVideo` mirrors only the camera, so the preview behaves like a mirror while backdrop text stays readable. The capture is never mirrored.
- **`lib/backdrops.ts`**: procedural 1920×1080 painters for the built‑ins, cached per `src`+logo. Uploaded backdrops load with CORS.
- **UI**:
  - `components/circus/*`: logo and the tablet screensaver.
  - `/queue`: wizard → waiting (changeable choices and blessing) → big round shutter → synced instruction/countdown → redirect to `/p/[id]`.
  - `/booth`: the per-shot instruction stage, then the countdown stage. The QR for joining the queue is printed only (`/queue/poster`).
- **Theme legibility**: `useThemeVars` sets `--page-text` / `--ink-base`. These are the readable colours on `bg_color`, chosen by WCAG contrast. Banner‑coloured surfaces (`.glass`, `.btn-ghost`, `.on-banner`) switch back to `text_color`.
- **Admin**:
  - The "מסך ירוק ורקעים" tab saves only the chroma and backdrop fields. The design tab never overwrites them.
  - `/api/admin/upload kind=backdrop` writes to `backdrops/`.
  - `/api/admin/config` validates all new fields.
