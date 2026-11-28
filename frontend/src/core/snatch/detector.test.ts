import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AFTER_A, CALM_A, JOLT, SPIN, SnatchDetector } from './detector';

/** Synthetic sensor feed: a clock the detector reads through performance.now(), 50 ms per sample. */
let now = 0;
const DT = 50;

function sample(d: SnatchDetector, a: number, r: number, ms = DT): void {
  const end = now + ms;
  while (now < end) {
    now += DT;
    d.onOrientation({ beta: 40, gamma: 0 } as DeviceOrientationEvent);
    d.onMotion({ acceleration: { x: a, y: 0, z: 0 }, rotationRate: { alpha: r, beta: 0, gamma: 0 } } as unknown as DeviceMotionEvent);
  }
}

/** begin, learn the grip (3 s), then lie still long enough to be armed and past the put-down grace */
function armed(): { d: SnatchDetector; snatches: number[] } {
  const d = new SnatchDetector();
  const snatches: number[] = [];
  d.on('snatch', ({ pa }) => snatches.push(pa));
  d.begin();
  sample(d, 0.2, 5, 3100);
  expect(d.phase).toBe('armed');
  sample(d, 0.2, 5, 2500);
  return { d, snatches };
}

beforeEach(() => { now = 0; vi.spyOn(performance, 'now').mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

describe('SnatchDetector', () => {
  it('learns for 3 s, then arms', () => {
    const d = new SnatchDetector();
    d.begin();
    expect(d.phase).toBe('learn');
    sample(d, 0.2, 5, 2900);
    expect(d.phase).toBe('learn');
    sample(d, 0.2, 5, 200);
    expect(d.phase).toBe('armed');
  });

  it('reports a snatch: calm, then a jolt + spin, then the movement carries on', () => {
    const { d, snatches } = armed();
    sample(d, JOLT + 4, SPIN + 100, DT);
    sample(d, AFTER_A + 1.5, 150, 800);   // carried away (below the step threshold, so no "walking")
    expect(snatches).toHaveLength(1);
    expect(d.phase).toBe('stolen');
  });

  it('ignores a bump: a jolt with no movement afterwards', () => {
    const { d, snatches } = armed();
    sample(d, JOLT + 4, SPIN + 100, DT);
    sample(d, 0.1, 2, 800);
    expect(snatches).toHaveLength(0);
    expect(d.phase).toBe('armed');
    expect(d.ignored?.why).toMatch(/bump/);
  });

  it('needs both the jolt and the spin to pass their thresholds', () => {
    const a = armed();
    sample(a.d, JOLT - 1, SPIN + 100, DT);
    sample(a.d, AFTER_A + 1.5, 150, 800);
    expect(a.snatches).toHaveLength(0);

    now = 0;
    const b = armed();
    sample(b.d, JOLT + 4, SPIN - 10, DT);
    sample(b.d, AFTER_A + 1.5, 150, 800);
    expect(b.snatches).toHaveLength(0);
  });

  it('ignores a jolt when the phone was not calm before', () => {
    const { d, snatches } = armed();
    sample(d, CALM_A + 0.5, 20, 1200);   // moving, but under the step threshold
    sample(d, JOLT + 4, SPIN + 100, DT);
    sample(d, AFTER_A + 1.5, 150, 800);
    expect(snatches).toHaveLength(0);
    expect(d.ignored?.why).toMatch(/already moving/);
  });

  it('does not fire in the first 2 s after arming (time to put the phone down)', () => {
    const d = new SnatchDetector();
    const snatches: number[] = [];
    d.on('snatch', ({ pa }) => snatches.push(pa));
    d.begin();
    sample(d, 0.2, 5, 3100);
    sample(d, 0.2, 5, 1000);
    sample(d, JOLT + 4, SPIN + 100, DT);
    sample(d, AFTER_A + 1.5, 150, 800);
    expect(snatches).toHaveLength(0);
  });

  it('fakeSnatch only works while armed', () => {
    const d = new SnatchDetector();
    let n = 0;
    d.on('snatch', () => { n++; });
    d.fakeSnatch();
    expect(n).toBe(0);
    d.rearm();
    d.fakeSnatch();
    expect(n).toBe(1);
    expect(d.phase).toBe('stolen');
  });
});
