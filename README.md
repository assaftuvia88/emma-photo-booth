# 📸 עמדת צילום ואלבום אירוע — iPad Edition

A Hebrew (RTL) digital photo booth that runs **entirely in iPad Safari**: the iPad's front camera shoots, the browser composes the collage and GIF, uploads them to Supabase, and shows guests a QR code to their personal page. No laptop, no external camera, no Python.

```
/booth      iPad kiosk: guest picks a design → live camera → countdown → capture → compose → upload → QR + blessing
/remote     phone backup remote (Supabase Realtime Broadcast "trigger-shot", one button per design)
/admin      PIN-protected: designs + live preview · album cover designer · gallery moderation / ZIP export
/p/[id]     guest page from the QR: image / GIF / single shots, write a blessing, save to gallery, WhatsApp share
/album      live flip-book album (Hebrew page-turn) with a custom cover, plus a grid view
```

## 1. Supabase (≈5 min)

1. Create a project at supabase.com.
2. **SQL Editor** → paste and run `supabase/migrations/0001_photo_booth.sql`.
   It creates the tables, RLS policies, Realtime publication and the public `booth-media` bucket. It's safe to re-run and also upgrades the earlier Sony/printer schema.
3. **Change the admin PIN** (default `1234`):
   ```sql
   update booth_secrets set admin_pin = '8 digits you choose' where id = 1;
   ```
   (You can also change it later from /admin → ⚙️.)
4. **Project Settings → API**: copy the Project URL, the anon/publishable key and the service_role/secret key.

### Security model
| Who | Can do |
|---|---|
| Browser (anon key) | read config + sessions; **insert** a session whose image URL points at its own `sessions/<id>/` folder; upload only `sessions/<id>/final.jpg · anim.gif · raw_1-4.jpg` (no overwrite, no delete); update **only** `guest_message` |
| `/api/admin/*` (service key, server-side, after PIN check) | update `booth_config`, change PIN, upload PNG overlays, delete sessions + files |

The PIN lives in its own `booth_secrets` table rather than in `booth_config`. Everything in `booth_config` is readable with the public key and broadcast over Realtime, so a PIN there would be visible to any guest.

## 2. Deploy the web app (Vercel)

```bash
cd web
cp .env.example .env.local   # fill in the 3 keys + your domain
npm install
npm run dev                  # http://localhost:3000
```

On Vercel: import the repo, set **Root Directory = `web`**, and add the same env vars:

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key |
| `NEXT_PUBLIC_SITE_URL` | e.g. `https://emma-booth.vercel.app` (used in QR codes) |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only**. Never add the `NEXT_PUBLIC_` prefix |

Camera access requires HTTPS, which Vercel provides.

## 3. iPad setup on the day

1. Open `https://<your-domain>/booth` in Safari → **Share → Add to Home Screen**, then launch it from the icon. It opens full screen without browser bars.
2. Tap **הפעלת העמדה** once. This allows the camera, unlocks the countdown beeps and keeps the screen awake. Allow camera access when asked.
3. Lock the kiosk: **Settings → Accessibility → Guided Access** → on. Then triple-click the side button in the booth.
4. Settings → Display → Auto-Lock → **Never**, and keep the iPad on its charger.
5. Mount it on the tripod at eye level, front camera on top. Good front light (a ring light) makes a huge difference.

### Ways to trigger a session
- **Touch:** the big **התחילו להצטלם 📸** button.
- **Bluetooth presentation clicker / page turner:** pair it in iPad Settings → Bluetooth. Any of `Enter, Space, ←, →, ↑, ↓, PageUp, PageDown` starts a session. Most clickers send PageDown/PageUp or arrows.
- **Phone remote:** open `https://<your-domain>/remote` on any phone. It shows the booth's live status. No login is needed, so share the link only with whoever runs the booth.

A session runs automatically: prompt → countdown with beeps (`countdown_seconds`) → white flash + capture → thumbnail. It repeats for 1/3/4 shots depending on the layout. After that the iPad composes the final image, builds the GIF, uploads, and shows the QR code and a blessing field. The screen auto-resets after `auto_reset_seconds`. That countdown only starts once the upload has succeeded. If Wi-Fi drops, the upload retries 5 times and then shows a **נסו שוב** button, and the booth won't start a new session until the photo is safe.

## 4. Designs, blessings and the album book

**Guests choose the design.** In /admin → עיצוב ותבנית, tick every design guests may use (single, polaroid, 3-photo strip, 2×2 collage). Each ticked design has its **own look**: aspect ratio, frame, colours, spacing and title font. Click ✏️ on a design (or a chip above the preview) to edit it. Title, prompts, countdown and the blessing handwriting font are shared by all designs. With 2+ designs the booth opens on a picker:
- **Touch:** tap a design and the session starts.
- **Clicker:** ⬆️ / PageUp / ← changes the selection; ⬇️ / PageDown / Enter / Space starts. After a session, any key goes back to the picker for the next guest.
- **Phone remote:** one button per design.

**Blessings**
- **Polaroid:** the blessing is *written on the polaroid* in handwriting (Gveret Levin, Amatic SC, Playpen Sans Hebrew or Solitreo), with the event title in small type underneath. Guests can do this at the booth right after the shot, or later from the QR page on their phone. Either way they see a live preview as they type. The browser re-renders the polaroid from the original shot and the design snapshot saved with the session, then uploads it as `blessing_<time>.jpg`. The original stays untouched.
- **Every other design:** the blessing is saved as text and shown *beside the photo* in the album book (and under it in the grid).

**Album book (/album).** It reads like a Hebrew book: the cover sits left of the spine, and pages turn from left to right. On wide screens (iPad/desktop landscape) you get two-page spreads; on phones, one page at a time. Swipe, tap the page edges, use the arrows, or ← → on a keyboard. ⏮/⏭ jump to the cover or to the newest photos. New photos appear in real time. Polaroids are "taped" onto the page, and other photos get their blessing written beside them.

**Cover (/admin → כריכת האלבום).** Three styles: classic gold frame with an optional arched photo, full-bleed photo, or minimal. You set the title and subtitle (they default to the event's), back-cover text, colours (5 ready palettes) and font. Live previews show the front and back covers.

## 5. Designing (/admin)

- **עיצוב ותבנית:** enabled designs with live thumbnails, 4 one-click presets (each applies to its own design), aspect ratio with exact pixels, frames (none / clean / double gold / confetti / custom transparent PNG uploaded to Storage), colours, spacing, font, title, subtitle, per-shot prompts, countdown, auto-reset and GIF toggle. The **live preview uses the exact same canvas renderer as the booth** (`web/lib/compose.ts` + `geometry.ts`), so what you see is pixel-for-pixel what guests get. Press **שמור והחל על העמדה** and the iPad updates instantly via Realtime.
- **ניהול תמונות ואלבום:** delete sessions (row and files), open guest pages, and download a ZIP of the whole event (optionally with GIFs and single shots, plus a `ברכות.txt` of all blessings).

**Custom PNG frames:** make them at the exact pixel size shown in the admin (e.g. 1800×1200 for 3:2), with transparent holes where the photos should show.

## Output sizes
| Aspect | Pixels |
|---|---|
| 3:2 | 1800×1200 (10×15 cm @300dpi, landscape) |
| 2:3 | 1200×1800 |
| 4:5 | 1200×1500 |
| 1:1 | 1500×1500 |
| 9:16 | 1080×1920 (story) |

## Notes
- **Mirroring:** the live preview is mirrored (`scaleX(-1)`) so guests see a natural mirror. Captured photos are saved un-mirrored, so writing on shirts and balloons reads correctly. Browsers already deliver front-camera frames un-mirrored, so the capture draws the frame as-is. If a particular device ever delivers pre-mirrored frames, flip `FLIP_ON_CAPTURE` in `web/app/booth/page.tsx`.
- Emoji in the event title render on the iPad canvas (Apple Color Emoji) but may look different on other devices' previews.
- Storage: roughly 1.5 MB per 4-shot session (final + GIF + raws), so the free tier's 1 GB holds about 600 sessions.

## Project layout
```
supabase/migrations/0001_photo_booth.sql
web/
  app/booth        camera kiosk          app/remote     phone remote
  app/admin        dashboard             app/p/[id]     guest page
  app/album        live album            app/api/admin  PIN-checked server routes
  lib/geometry.ts  layout math           lib/compose.ts canvas renderer (shared)
  lib/gif.ts       gifenc GIF builder    lib/beep.ts    Web Audio countdown
  components/      PinGate, CompositionCanvas, admin tabs
```
