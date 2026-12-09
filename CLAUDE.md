# CLAUDE.md — Emma's Photo Booth & Event Album

Browser-only iPad photo booth + live event album for "יום הולדת שמח אמה!".
The iPad's front camera shoots in Safari, the browser composes the image/GIF, uploads to Supabase,
and guests get a QR code to their personal page. There is no backend besides Next.js API routes + Supabase.

## Repository layout
```
CLAUDE.md                     ← this file (rules for every agent)
.claude/agents/*.md           ← specialist sub-agents (architect → frontend-canvas → ux-ui → supabase-security → verifier)
docs/ARCHITECTURE.md          ← contracts owned by the architect agent
supabase/schema.sql           ← the single, idempotent SQL file (tables, RLS, Realtime, Storage)
web/                          ← the Next.js app (all npm commands run here)
  app/                        ← routes: /e/[slug]/{booth,queue,queue/poster,album,remote} (one set per event), /p/[id], /admin + /api/admin/*
                                (old /booth /queue /album /remote redirect to the first event, slug "emma")
  components/                 ← PinGate, CompositionCanvas, admin/*, album/*
  lib/                        ← config, geometry, compose (canvas renderer), gif, blessing, supabase clients
```

## Non-negotiable architecture rules
1. **Next.js App Router + TypeScript strict mode.** `"strict": true` stays on. No `any` (use `unknown` + narrowing), no `@ts-ignore`/`@ts-expect-error`.
2. **Tailwind CSS v4** (`@import "tailwindcss"` in `app/globals.css`). Custom component classes (`.btn`, …) live inside `@layer components` so utilities can override them.
3. **Hebrew RTL everywhere.** `<html lang="he" dir="rtl">`. Every user-facing string is Hebrew. Use logical thinking about direction:
   "next" in a Hebrew UI points ← (left). Only switch a subtree to `dir="ltr"` when physical positioning requires it
   (e.g. the flip-book stage) and comment why.
4. **iPad / iOS Safari first.**
   - Camera: `getUserMedia({ video: { facingMode: "user", width: {ideal:1920}, height: {ideal:1080} }, audio: false })`,
     `<video playsInline muted autoPlay>`.
   - Live preview is mirrored with CSS `scaleX(-1)`; captured frames are drawn **as delivered** (raw frames are not mirrored),
     so text on shirts reads correctly. `FLIP_ON_CAPTURE` in `app/booth/page.tsx` exists only for devices that pre-mirror.
   - Web Audio must be unlocked from a user gesture (`lib/beep.ts#unlockAudio`).
   - Use `dvh`, `env(safe-area-inset-*)`, `touch-action: manipulation`; no hover-only interactions.
   - Wake Lock + visibilitychange handling for camera/Realtime recovery.
5. **One renderer.** `lib/geometry.ts` + `lib/compose.ts` are the only place layouts are drawn. The `/admin` live preview and the
   `/booth` final output must call the same `drawComposition`, so preview == output pixel-for-pixel.
6. **Security model.** The browser only has the anon key. Anything privileged (config writes, PIN changes, deletes, overlay/cover uploads)
   goes through `app/api/admin/*` which verifies the PIN server-side with the service-role key. The PIN lives in `booth_secrets`
   (never in `booth_config`, which is public + broadcast over Realtime). Never expose `SUPABASE_SERVICE_ROLE_KEY` to client code.
7. **Zero unused dependencies.** Every package in `web/package.json` must be imported somewhere (or be a build tool). Remove what isn't.
8. **No secrets in git.** `.env*` stays ignored; only `.env.example` is committed.

## Definition of done (mandatory before finishing ANY task)
Run from `web/` and make sure all pass with **zero errors and zero warnings**:
```bash
npm install
npx tsc --noEmit
npm run lint
npm run build
```
If you changed `supabase/schema.sql`, also apply it twice to a scratch Postgres (idempotency) when one is available.
Report what you ran and the result. Never claim success without running these.

## Conventions
- Components: function components, named props interfaces inline. Client components start with `"use client"`.
- Supabase browser client: `lib/supabase.ts#supabase()` (lazy). Server client: `lib/supabaseAdmin.ts` — import **only** from `app/api/**`.
- Realtime: one channel per concern, always `removeChannel` in effect cleanup; re-fetch on `SUBSCRIBED` and on `visibilitychange`.
- Images from Storage drawn on canvas must be loaded with `crossOrigin="anonymous"` (`lib/compose.ts#loadImage`).
- Commits: small, imperative subject lines; one agent phase per commit.
