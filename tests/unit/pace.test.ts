import { describe, expect, it } from 'vitest';
import { Pace } from '../../src/render/pace';

/** Runs n frames whose length depends on the resolution; returns how often it changed. */
const run = (p: Pace, dt: (quality: number) => number, n: number): number => {
  let changes = 0;
  for (let i = 0; i < n; i++) if (p.changed(dt(p.quality))) changes++;
  return changes;
};

describe('Pace', () => {
  it('leaves a device that keeps up alone, at 60 or 120 frames a second', () => {
    const p = new Pace();
    expect(run(p, () => 1 / 60, 600) + run(p, () => 1 / 120, 600)).toBe(0);
    expect(p.quality).toBe(1);
  });

  it('lowers the resolution until a slow device keeps up, and no further', () => {
    const p = new Pace();
    // 28 ms a frame at full size, in step with the number of pixels.
    run(p, (q) => 0.028 * q * q, 6000);
    expect(p.quality).toBe(0.8);
  });

  it('stops at half resolution', () => {
    const p = new Pace();
    run(p, (q) => 0.2 * q * q, 6000);
    expect(p.quality).toBe(0.5);
  });

  it('keeps full resolution on a phone that is held to 30 frames a second', () => {
    const p = new Pace();
    run(p, () => 1 / 30, 6000);
    expect(p.quality).toBe(1);
  });

  it('forgives loading, a hiccup and a trip to another app', () => {
    const p = new Pace();
    run(p, () => 0.1, 120);
    for (let k = 0; k < 20; k++) {
      run(p, () => 1 / 20, 5);
      run(p, () => 1 / 60, 55);
      p.changed(8);
    }
    expect(p.quality).toBe(1);
  });
});
