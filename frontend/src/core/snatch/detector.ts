/**
 * SnatchDetector: real phone sensors → "snatched", "moving away", "held differently".
 *
 *   learn   3 s after protection is switched on: the owner's usual tilt (deviceorientation β/γ)
 *   armed   a snatch = (1) the phone was CALM for the second before (lying down or held still),
 *           (2) no walking rhythm, (3) a jolt + spin together, and (4) the movement CARRIES ON
 *           afterwards (checked 700 ms later). So an arm swinging while walking (never calm, step
 *           rhythm) or a bump / drop on the table (no motion afterwards) doesn't trigger it.
 *   stolen  step rhythm right after the grab (walking / running), and the new holder's tilt vs the
 *           learnt one once the phone is held fairly still.
 * Thresholds are tuned on an iPhone; see the constants below.
 */
import { Emitter } from '../emitter';

export const JOLT = 14, SPIN = 200;          // m/s² · °/s (a gentle put-down is ~3-6 m/s² and ~100 °/s)
export const CALM_A = 3, CALM_R = 90;        // calm before: max m/s² · °/s
export const AFTER_A = 1.2, AFTER_R = 120;   // still moving after: mean m/s² or max °/s
const WALKING_CADENCE = 1.2;                 // steps per second that count as walking
const GRIP_OFF_DEG = 22;                     // tilt difference that counts as "held differently"

export type Phase = 'off' | 'learn' | 'armed' | 'stolen';
interface Sample { t: number; a: number; r: number }

interface DetectorEvents extends Record<string, unknown> {
  snatch: { pa: number; pr: number };
  moving: { cadence: number };
  grip: { b: number; g: number; d: number; learnB: number; learnG: number };
}

export class SnatchDetector extends Emitter<DetectorEvents> {
  phase: Phase = 'off';
  /** live values for the laptop's sensor strip */
  a = 0; r = 0; b: number | null = null; g: number | null = null;
  peakA = 0; peakR = 0;
  gotData = false;
  /** the last reason a jolt was ignored (shown on the laptop) */
  ignored: { t: number; why: string } | null = null;

  private grav: { x: number; y: number; z: number } | null = null;
  private recent: Sample[] = [];                                   // last ~2.5 s
  private steps: number[] = [];                                    // step times, last 3 s
  private lastStep = 0;
  private aboveStep = false;
  private tilt: Array<{ t: number; b: number; g: number; a: number }> = [];   // last 1.5 s
  private learn = { t0: 0, samples: [] as Array<{ b: number; g: number }>, b: 0, g: 0, ok: false };
  private armedAt = 0;
  private pending: { t: number; pa: number; pr: number } | null = null;
  private stolenAt = 0;
  private gripSince = 0;
  private movingSent = false;
  private gripSent = false;

  /** steps per second over the last 3 s */
  cadence(): number { return this.steps.length / 3; }
  walking(): boolean { return this.cadence() >= WALKING_CADENCE; }

  /** (re)start: learn the owner's grip, then watch for a grab */
  begin(): void {
    this.phase = 'learn';
    this.learn = { t0: performance.now(), samples: [], b: 0, g: 0, ok: false };
    this.pending = null; this.movingSent = false; this.gripSent = false; this.steps.length = 0;
  }

  /** back to watching (after the owner unlocked the phone) */
  rearm(): void { this.phase = 'armed'; this.armedAt = performance.now(); this.pending = null; }

  /** a simulated grab (hidden fallback when the sensors don't react) */
  fakeSnatch(): void { if (this.phase === 'armed') this.snatched(0, 0); }

  // ------------------------------------------------------------------ sensor input
  onMotion(e: DeviceMotionEvent): void {
    let a = 0;
    const la = e.acceleration;
    if (la && la.x != null) a = Math.hypot(la.x, la.y ?? 0, la.z ?? 0);
    else if (e.accelerationIncludingGravity?.x != null) {   // no linear acceleration: high-pass the gravity one
      const g = e.accelerationIncludingGravity as { x: number; y: number; z: number };
      if (!this.grav) this.grav = { x: g.x, y: g.y, z: g.z };
      this.grav.x = 0.9 * this.grav.x + 0.1 * g.x; this.grav.y = 0.9 * this.grav.y + 0.1 * g.y; this.grav.z = 0.9 * this.grav.z + 0.1 * g.z;
      a = Math.hypot(g.x - this.grav.x, g.y - this.grav.y, g.z - this.grav.z);
    }
    const rr = e.rotationRate;
    const r = rr ? Math.hypot(rr.alpha || 0, rr.beta || 0, rr.gamma || 0) : 0;
    this.a = a; this.r = r; this.gotData = true;
    this.peakA = Math.max(this.peakA, a); this.peakR = Math.max(this.peakR, r);
    this.tick(a, r, performance.now());
  }

  onOrientation(e: DeviceOrientationEvent): void {
    if (e.beta != null) { this.b = e.beta; this.g = e.gamma; }
  }

  /** read and reset the peaks since the last call (for the ~12/s relay) */
  takePeaks(): { a: number; r: number } {
    const p = { a: this.peakA, r: this.peakR };
    this.peakA = 0; this.peakR = 0;
    return p;
  }

  private tick(a: number, r: number, t: number): void {
    this.recent.push({ t, a, r });
    while (this.recent.length && t - this.recent[0].t > 2500) this.recent.shift();
    // steps (any phase): upward crossings of 3 m/s², at least 280 ms apart. Used to ignore swings while walking.
    if (!this.aboveStep && a > 3 && t - this.lastStep > 280) { this.aboveStep = true; this.lastStep = t; this.steps.push(t); }
    if (a < 1.8) this.aboveStep = false;
    while (this.steps.length && t - this.steps[0] > 3000) this.steps.shift();
    if (this.b != null) {
      this.tilt.push({ t, b: this.b, g: this.g ?? 0, a });
      while (this.tilt.length && t - this.tilt[0].t > 1500) this.tilt.shift();
    }
    if (this.phase === 'learn') this.learnSample(t);
    else if (this.phase === 'armed') this.armedSample(t);
    else if (this.phase === 'stolen') this.stolenSample(t);
  }

  // ------------------------------------------------------------------ phases
  private learnSample(now: number): void {
    const t = now - this.learn.t0;
    if (this.b != null) this.learn.samples.push({ b: this.b, g: this.g ?? 0 });
    if (t < 3000) return;
    const s = this.learn.samples, n = s.length || 1;
    this.learn.b = s.reduce((x, v) => x + v.b, 0) / n;
    this.learn.g = s.reduce((x, v) => x + v.g, 0) / n;
    this.learn.ok = s.length > 5;
    this.phase = 'armed'; this.armedAt = now;
  }

  private armedSample(t: number): void {
    if (t - this.armedAt < 2000) return;   // time to put it down
    if (this.pending) {
      if (t - this.pending.t < 700) return;
      const after = this.recent.filter((x) => x.t > this.pending!.t + 150);
      const meanA = after.reduce((s, x) => s + x.a, 0) / (after.length || 1), maxR = Math.max(0, ...after.map((x) => x.r));
      const p = this.pending; this.pending = null;
      if (meanA >= AFTER_A || maxR >= AFTER_R) this.snatched(p.pa, p.pr);
      else this.ignored = { t, why: 'a bump: no movement after' };
      return;
    }
    const w = this.recent.filter((x) => t - x.t < 300);
    const pa = Math.max(0, ...w.map((x) => x.a)), pr = Math.max(0, ...w.map((x) => x.r));
    if (pa < JOLT || pr < SPIN) return;
    const before = this.recent.filter((x) => x.t < t - 300 && x.t > t - 1300);
    const calm = before.length > 10 && before.every((x) => x.a < CALM_A && x.r < CALM_R);
    if (calm && !this.walking()) this.pending = { t, pa, pr };
    else this.ignored = { t, why: this.walking() ? 'walking: swing ignored' : 'already moving: ignored' };
  }

  private snatched(pa: number, pr: number): void {
    this.phase = 'stolen'; this.stolenAt = performance.now(); this.steps.length = 0; this.pending = null;
    this.emit('snatch', { pa, pr });
  }

  private stolenSample(t: number): void {
    const cadence = this.cadence();
    if (!this.movingSent && t - this.stolenAt < 12000 && this.steps.length >= 5 && cadence >= 1.5) {
      this.movingSent = true;
      this.emit('moving', { cadence });
    }
    // grip: once the phone is held fairly still, compare its tilt with the learnt one
    if (!this.learn.ok || this.gripSent || t - this.stolenAt < 1500) return;
    const calm = this.tilt.length > 10 && this.tilt.every((x) => x.a < 1.6);
    if (!calm) { this.gripSince = 0; return; }
    const b = this.tilt.reduce((s, x) => s + x.b, 0) / this.tilt.length, g = this.tilt.reduce((s, x) => s + x.g, 0) / this.tilt.length;
    const d = Math.hypot(b - this.learn.b, g - this.learn.g);
    if (d > GRIP_OFF_DEG) {
      this.gripSince ||= t;
      if (t - this.gripSince > 1000) { this.gripSent = true; this.emit('grip', { b, g, d, learnB: this.learn.b, learnG: this.learn.g }); }
    } else this.gripSince = 0;
  }

  /** the "moving away" step was already reported (by the sensors or the scripted fallback) */
  markMoving(): void { this.movingSent = true; }
}
