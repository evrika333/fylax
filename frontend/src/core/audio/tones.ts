/** Ringtone and beeps, synthesised (no audio files). The context is unlocked by the first tap on the page. */
let fx: AudioContext | null = null;

/** create / resume the audio context; call from a tap (browsers block audio until then) */
export function unlockTones(): void {
  try {
    if (!fx) fx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    else fx.resume();
  } catch { /* no audio */ }
}

function tone(ctx: AudioContext, f: number, at: number, dur: number, vol: number): void {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.start(at); o.stop(at + dur + 0.02);
}

let ringTimer = 0;
/** start/stop the ringtone */
export function ringer(on: boolean): void {
  clearInterval(ringTimer); ringTimer = 0;
  if (!on || !fx) return;
  const ctx = fx;
  const ring = () => {
    if (ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.02;
    [[659, 0], [988, 0.17], [784, 0.34], [988, 0.51]].forEach(([f, d]) => tone(ctx, f, t + d, 0.15, 0.09));
  };
  ring();
  ringTimer = window.setInterval(ring, 2200);
}

/** the double beep that announces the recording notice */
export function consentBeep(): void {
  if (!fx) return;
  const ctx = fx;
  [0, 0.32].forEach((d) => tone(ctx, 880, ctx.currentTime + d, 0.22, 0.22));
}
