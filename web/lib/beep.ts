/**
 * Tiny Web Audio beeper. Call unlockAudio() from a user gesture once (iOS requirement).
 * One AudioContext per page, ever: iOS caps live contexts and a second one plays over the first.
 */
let ctx: AudioContext | null = null;
let resuming: Promise<void> | null = null;

function context(): AudioContext | null {
  if (ctx && ctx.state !== "closed") return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

/** One resume() at a time (iOS reports "interrupted" after a call, Siri, sleep or a backgrounded tab). */
function resume(c: AudioContext) {
  resuming ??= c.resume().catch(() => {}).finally(() => { resuming = null; });
  return resuming;
}

export function unlockAudio() {
  try {
    const c = context();
    if (!c) return;
    if (c.state !== "running") resume(c);
    // play a silent blip so iOS fully unlocks output
    const o = c.createOscillator(), g = c.createGain();
    g.gain.value = 0; o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.01);
  } catch { /* no audio */ }
}

function play(c: AudioContext, freq: number, ms: number, volume: number) {
  const t = c.currentTime + 0.005;
  const o = c.createOscillator(), g = c.createGain();
  o.type = "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + ms / 1000 + 0.02);
  o.onended = () => { o.disconnect(); g.disconnect(); };
}

export function beep(freq = 880, ms = 140, volume = 0.25) {
  const c = ctx;
  if (!c || c.state === "closed") return;
  if (c.state === "running") { try { play(c, freq, ms, volume); } catch { /* no audio */ } return; }
  // Not running: on a suspended/interrupted context currentTime is frozen, so every beep scheduled now
  // would fire together the moment it resumes (the "crazy" burst). Resume, and play only if it is still on time.
  const asked = performance.now();
  resume(c).then(() => {
    if (c.state === "running" && performance.now() - asked < 250) { try { play(c, freq, ms, volume); } catch { /* no audio */ } }
  });
}

/** camera "shutter": quick high double-chirp */
export function shutter() {
  beep(1500, 70, 0.3);
  setTimeout(() => beep(1100, 90, 0.25), 70);
}
