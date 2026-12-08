/** Tiny Web Audio beeper. Call unlock() from a user gesture once (iOS requirement). */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    // play a silent blip so iOS fully unlocks output
    const o = ctx.createOscillator(), g = ctx.createGain();
    g.gain.value = 0; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.01);
  } catch { /* no audio */ }
}

export function beep(freq = 880, ms = 140, volume = 0.25) {
  if (!ctx) return;
  // iOS reports "interrupted" (not "suspended") after a call, Siri or backgrounding the tab
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  const t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + ms / 1000 + 0.02);
}

/** camera "shutter": quick high double-chirp */
export function shutter() {
  beep(1500, 70, 0.3);
  setTimeout(() => beep(1100, 90, 0.25), 70);
}
