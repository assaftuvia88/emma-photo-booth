"use client";
import { ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

/**
 * Hebrew (RTL) flip-book.
 * pages = [frontCover, ...contentPages, backCover].
 *
 * Spread mode (wide screens): the closed front cover sits LEFT of the spine; turning forward lifts the
 * left-hand leaf and swings it over to the right — exactly like opening a Hebrew book.
 * Single mode (phones in portrait): one page at a time, the page swings away around its right edge.
 */
const PAGE_RATIO = 3 / 4; // width / height
const FLIP_MS = 750;

type Leaf = { front: ReactNode; back: ReactNode; origin: "left" | "right"; x: number; from: number; to: number };
type Flip = { dir: 1 | -1; leaf: Leaf; under: { left?: ReactNode; right?: ReactNode; single?: ReactNode }; target: number };

/** `measured` stays false until the real window size is known, so the SSR default (a wide spread) does not
 *  animate into place on phones — that slide left the cover half off-screen for a moment. */
function useViewport() {
  const [vp, setVp] = useState({ w: 1024, h: 768, measured: false });
  useLayoutEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight, measured: true });
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return vp;
}

const Paper = ({ children, w, h, side }: { children?: ReactNode; w: number; h: number; side?: "left" | "right" | "single" }) => (
  // page content reads RTL again (the surrounding stage is dir="ltr", see Book below); the spine shading uses physical left/right
  <div className="paper relative overflow-hidden" dir="rtl" style={{ width: w, height: h, containerType: "inline-size" }}>
    {children}
    {/* shading toward the spine: a deep gutter, a soft fall-off and a thin crease highlight */}
    {side === "left" && (
      <>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-[14%] bg-gradient-to-l from-black/25 via-black/[.06] to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-[1.5%] w-px bg-white/40" />
      </>
    )}
    {side === "right" && (
      <>
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[14%] bg-gradient-to-r from-black/25 via-black/[.06] to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-[1.5%] w-px bg-white/40" />
      </>
    )}
  </div>
);

/** Stacked page edges (book "thickness") on the outer side of a page, plus the shadow on the table. */
const EDGES_LEFT = "-1px 1px 0 #efe6d4, -2px 2px 0 #fbf6ea, -3px 3px 0 #e7dcc6, -4px 4px 0 #faf4e6, -5px 5px 0 #e2d5bd, 0 30px 60px -22px rgba(0,0,0,.55)";
const EDGES_RIGHT = "1px 1px 0 #efe6d4, 2px 2px 0 #fbf6ea, 3px 3px 0 #e7dcc6, 4px 4px 0 #faf4e6, 5px 5px 0 #e2d5bd, 0 30px 60px -22px rgba(0,0,0,.55)";

export default function Book({ pages, controlsColor = "currentColor", reserveTop = 150 }: {
  pages: ReactNode[]; controlsColor?: string; reserveTop?: number;
}) {
  const vp = useViewport();
  const spread = vp.w >= 700 && vp.w / vp.h > 1.05;

  // ---- geometry ----
  const availW = vp.w * 0.94, availH = Math.max(260, vp.h - reserveTop - 90);
  const pageW = Math.floor(spread ? Math.min(availW / 2, availH * PAGE_RATIO) : Math.min(availW, availH * PAGE_RATIO));
  const pageH = Math.floor(pageW / PAGE_RATIO);

  // ---- page sequence ----
  const cover = pages[0], back = pages[pages.length - 1];
  const content = pages.slice(1, -1);
  const blank = <div className="size-full" />;
  const S = spread ? [cover, ...content, ...(content.length % 2 ? [blank] : []), back] : pages;
  const K = spread ? S.length / 2 : S.length - 1; // last index (spread or page)

  const L = (s: number) => S[2 * s] ?? null;          // left page of spread s
  const R = (s: number) => (s > 0 ? S[2 * s - 1] ?? null : null); // right page of spread s

  const [pos, setPos] = useState(0);
  // the cover-centring slide only animates after the first measured paint
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (!vp.measured) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [vp.measured]);
  const [flip, setFlip] = useState<Flip | null>(null);
  const [run, setRun] = useState(false);
  // mirrors `flip` for the double-turn guard; written only in event handlers / timers (never during render)
  const flipRef = useRef<Flip | null>(null);

  // keep position valid when pages are added live or the mode changes (adjusted while rendering, not in an effect)
  const [prevSpread, setPrevSpread] = useState(spread);
  if (prevSpread !== spread) {
    setPrevSpread(spread);
    setPos((p) => Math.min(K, spread ? Math.ceil(p / 2) : Math.max(0, p * 2 - 1)));
  } else if (pos > K) {
    setPos(K);
  }

  const turn = (dir: 1 | -1) => {
    if (flipRef.current) return;
    const s = pos, t = s + dir;
    if (t < 0 || t > K) return;
    let f: Flip;
    if (spread) {
      f = dir === 1
        ? { dir, target: t, under: { left: L(t), right: R(s) }, leaf: { front: L(s), back: R(t), origin: "right", x: 0, from: 0, to: 180 } }
        : { dir, target: t, under: { left: L(s), right: R(t) }, leaf: { front: R(s), back: L(t), origin: "left", x: pageW, from: 0, to: -180 } };
    } else {
      f = dir === 1
        ? { dir, target: t, under: { single: S[t] }, leaf: { front: S[s], back: blank, origin: "right", x: 0, from: 0, to: 180 } }
        : { dir, target: t, under: { single: S[s] }, leaf: { front: S[t], back: blank, origin: "right", x: 0, from: 180, to: 0 } };
    }
    flipRef.current = f;
    setRun(false);
    setFlip(f);
    requestAnimationFrame(() => requestAnimationFrame(() => setRun(true)));
    setTimeout(() => { flipRef.current = null; setPos(t); setFlip(null); setRun(false); }, FLIP_MS + 30);
  };

  const jump = (t: number) => { if (!flipRef.current) setPos(Math.max(0, Math.min(K, t))); };

  // keyboard (RTL: ← = next page); the effect event always sees the latest pages/position
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "PageDown") turn(1);
    if (e.key === "ArrowRight" || e.key === "PageUp") turn(-1);
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // swipe: drag toward the right = forward (lifting the left page over)
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const t0 = touch.current; touch.current = null;
    if (!t0) return;
    const dx = e.changedTouches[0].clientX - t0.x, dy = e.changedTouches[0].clientY - t0.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) turn(dx > 0 ? 1 : -1);
  };

  // ---- what is visible ----
  const shown = flip ? flip.target : pos;
  const shift = spread ? (shown === 0 ? pageW / 2 : shown === K ? -pageW / 2 : 0) : 0;
  const leftNode = flip ? flip.under.left : L(pos);
  const rightNode = flip ? flip.under.right : R(pos);
  const singleNode = flip ? flip.under.single : S[pos];

  const label = spread
    ? pos === 0 ? "כריכה" : pos === K ? "כריכה אחורית" : `עמודים ${2 * pos - 1}–${Math.min(2 * pos, content.length)} מתוך ${content.length}`
    : pos === 0 ? "כריכה" : pos === K ? "כריכה אחורית" : `עמוד ${pos} מתוך ${content.length}`;

  const leafFace = (node: ReactNode, back = false, side: "left" | "right" | "single" = "single") => (
    <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: back ? "rotateY(180deg)" : undefined }}>
      <Paper w={pageW} h={pageH} side={side}>{node}</Paper>
    </div>
  );

  return (
    // dir="ltr" on purpose (CLAUDE.md rule 3): the stage is laid out with *physical* coordinates — `left`/`right`
    // page positions, translateX centring of the covers, the leaf's left/right `transformOrigin` and rotateY
    // direction, and the tap zones/controls whose order already encodes the Hebrew reading direction
    // (next = ← on the left). Inheriting RTL would mirror flex order and flip the book backwards.
    // Page content is RTL again: <Paper> sets dir="rtl", and so does the page label below.
    <div className="flex flex-col items-center gap-5" dir="ltr">
      <div
        className="relative select-none"
        style={{ width: spread ? pageW * 2 : pageW, height: pageH, perspective: pageW * 4, transform: `translateX(${shift}px)`, transition: animate ? `transform ${FLIP_MS}ms ease` : "none", visibility: vp.measured ? "visible" : "hidden" }}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
      >
        {/* static pages */}
        {spread ? (
          <>
            <div className="absolute left-0 top-0" style={{ visibility: leftNode ? "visible" : "hidden", boxShadow: EDGES_LEFT }}>
              <Paper w={pageW} h={pageH} side="left">{leftNode}</Paper>
            </div>
            <div className="absolute top-0" style={{ left: pageW, visibility: rightNode ? "visible" : "hidden", boxShadow: EDGES_RIGHT }}>
              <Paper w={pageW} h={pageH} side="right">{rightNode}</Paper>
            </div>
          </>
        ) : (
          <div className="absolute inset-0" style={{ boxShadow: EDGES_LEFT }}>
            <Paper w={pageW} h={pageH}>{singleNode}</Paper>
          </div>
        )}

        {/* turning leaf */}
        {flip && (
          <div className="absolute top-0 z-10"
            style={{
              left: flip.leaf.x, width: pageW, height: pageH, transformStyle: "preserve-3d",
              transformOrigin: `${flip.leaf.origin} center`,
              transform: `rotateY(${run ? flip.leaf.to : flip.leaf.from}deg)`,
              transition: run ? `transform ${FLIP_MS}ms cubic-bezier(.45,.05,.35,1)` : "none",
            }}>
            {leafFace(flip.leaf.front, false, spread ? (flip.dir === 1 ? "left" : "right") : "single")}
            {leafFace(flip.leaf.back, true, spread ? (flip.dir === 1 ? "right" : "left") : "single")}
          </div>
        )}

        {/* tap zones (left half = next, right half = previous) */}
        <button aria-label="הבא" onClick={() => turn(1)} className="absolute inset-y-0 left-0 z-20 w-[18%] cursor-pointer" />
        <button aria-label="הקודם" onClick={() => turn(-1)} className="absolute inset-y-0 right-0 z-20 w-[18%] cursor-pointer" />
      </div>

      {/* controls (visual order matches RTL reading) */}
      <div className="on-banner flex items-center gap-1.5 rounded-full p-1.5 shadow-[0_10px_30px_-14px_rgba(0,0,0,.45)]"
        style={{ color: controlsColor, background: "color-mix(in srgb, var(--banner, #fff) 88%, transparent)", border: "1px solid color-mix(in srgb, var(--accent, #999) 30%, transparent)" }}>
        <button onClick={() => jump(K)} disabled={pos === K} className="rounded-full p-3 transition hover:bg-black/5 disabled:opacity-25" title="לסוף — התמונות האחרונות" aria-label="לסוף — התמונות האחרונות"><ChevronsLeft className="size-5" /></button>
        <button onClick={() => turn(1)} disabled={pos === K} className="rounded-full p-3 text-white shadow-md transition active:scale-95 disabled:opacity-30 disabled:shadow-none" style={{ background: "var(--accent, #888)" }} title="הבא" aria-label="הבא"><ChevronLeft className="size-6" /></button>
        <span className="min-w-32 px-1 text-center text-sm font-bold tabular-nums sm:min-w-40 sm:px-2" dir="rtl" aria-live="polite">{label}</span>
        <button onClick={() => turn(-1)} disabled={pos === 0} className="rounded-full p-3 transition hover:bg-black/5 disabled:opacity-25" style={{ boxShadow: "inset 0 0 0 2px color-mix(in srgb, currentColor 25%, transparent)" }} title="הקודם" aria-label="הקודם"><ChevronRight className="size-6" /></button>
        <button onClick={() => jump(0)} disabled={pos === 0} className="rounded-full p-3 transition hover:bg-black/5 disabled:opacity-25" title="לכריכה" aria-label="לכריכה"><ChevronsRight className="size-5" /></button>
      </div>
    </div>
  );
}
