"use client";
import { RefObject, useEffect, useState } from "react";

/**
 * Android only: when a Bluetooth keyboard / selfie-shutter remote (they pair as a keyboard) is connected,
 * Android hides the on-screen keyboard and types with the hardware layout — English letters and digits only.
 * We can't change that from a web page, so if focusing the field doesn't bring the keyboard up, say why.
 */
export default function KeyboardHint({ target }: { target: RefObject<HTMLElement | null> }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = target.current;
    const vv = window.visualViewport;
    if (!el || !vv || !/Android/i.test(navigator.userAgent)) return;
    let base = vv.height;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keyboardUp = () => vv.height < base - 120 || vv.height < window.innerHeight - 120;
    const onFocus = () => {
      base = Math.max(base, vv.height);
      clearTimeout(timer);
      timer = setTimeout(() => { if (document.activeElement === el && !keyboardUp()) setShow(true); }, 1500);
    };
    const onResize = () => { if (keyboardUp()) setShow(false); };
    el.addEventListener("focus", onFocus);
    vv.addEventListener("resize", onResize);
    if (document.activeElement === el) onFocus(); // autoFocus fired before this effect ran
    return () => { clearTimeout(timer); el.removeEventListener("focus", onFocus); vv.removeEventListener("resize", onResize); };
  }, [target]);

  if (!show) return null;
  return (
    <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold leading-snug text-amber-900">
      המקלדת לא נפתחת או כותבת רק באנגלית? כנראה מחובר לטלפון שלט או מקלדת בבלוטות׳ — כבו את הבלוטות׳ לרגע ולחצו שוב על השדה.
    </p>
  );
}
