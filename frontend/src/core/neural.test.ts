import { describe, expect, it } from 'vitest';
import { LEVEL_THRESHOLD, PATTERNS } from '@/data/levels';
import { buildNet, forward, layoutNet, LEVEL_COUNT, outIndex, outputs, rng, route } from './neural';

describe('the Lemon network picture', () => {
  const net = buildNet(PATTERNS);

  it('has one input per behaviour pattern, level 7 on top', () => {
    expect(net.inputs).toHaveLength(PATTERNS.length);
    expect(net.inputs[0].level).toBe(7);
    expect(net.inputs.at(-1)!.level).toBe(1);
  });

  it('wires the same way every time (seeded from the pattern ids)', () => {
    const again = buildNet(PATTERNS);
    expect(again.e1).toEqual(net.e1);
    expect(again.e2).toEqual(net.e2);
    expect(again.e3).toEqual(net.e3);
  });

  it('keeps the wiring sparse and reaches every level output', () => {
    expect(net.e1).toHaveLength(PATTERNS.length * 3);
    const reached = new Set(net.e3.map((e) => e.to));
    expect(reached.size).toBe(LEVEL_COUNT);
  });

  it('is idle with no behaviour, and safe answers push the hidden layers negative', () => {
    const zero = forward(net, new Float32Array(net.inputs.length));
    expect([...zero.h1, ...zero.h2].every((v) => v === 0)).toBe(true);
    const safe = net.inputs.findIndex((p) => p.safe);
    const x = new Float32Array(net.inputs.length);
    x[safe] = net.inputs[safe].w;
    const { h1, lv1 } = forward(net, x);
    expect(Math.min(...h1)).toBeLessThan(0);
    expect(Math.max(...h1)).toBe(0);
    // the hidden nodes it reaches carry its level
    const lit = [...lv1].filter((v) => v > 0);
    expect(lit.length).toBeGreaterThan(0);
    expect(lit.every((v) => Math.abs(v - net.inputs[safe].level) < 1e-5)).toBe(true);
  });

  it('outputs the real rule: evidence / threshold, capped', () => {
    const a = outputs({ 4: LEVEL_THRESHOLD[4], 6: 99 }, LEVEL_THRESHOLD, 6);
    expect(a[outIndex(4)]).toBeCloseTo(1);
    expect(a[outIndex(6)]).toBeCloseTo(1.3);
    expect(a[outIndex(2)]).toBe(0);
  });

  it('routes every pulse along real edges to the level it lands on', () => {
    const r = rng(1);
    for (let i = 0; i < net.inputs.length; i++) {
      const [inp, j, k, o] = route(net, i, net.inputs[i].level, r);
      expect(inp).toBe(i);
      expect(net.out1[i].some((e) => e.to === j)).toBe(true);
      expect(net.out2[j].some((e) => e.to === k)).toBe(true);
      expect(o).toBe(outIndex(net.inputs[i].level));
    }
  });

  it('lays every node out inside the canvas', () => {
    const L = layoutNet(net, 900, 420);
    const xs = [...L.ix, ...L.h1x, ...L.h2x, ...L.ox], ys = [...L.iy, ...L.h1y, ...L.h2y, ...L.oy];
    expect(xs.every((x) => x > 0 && x < 900)).toBe(true);
    expect(ys.every((y) => y > 0 && y < 420)).toBe(true);
  });
});
