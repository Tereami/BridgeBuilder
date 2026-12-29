import { describe, expect, it } from 'vitest';
import { award, noProgress, totalStars, unlocked, weightAt } from '../src/stars';

describe('stars', () => {
  it('starts at 10 t and grows by a quarter each step', () => {
    expect(weightAt(0) / 9.81).toBeCloseTo(10);
    expect(weightAt(2) / 9.81).toBeCloseTo(15.625);
  });
  it('opens a scene only after the one before it has been passed', () => {
    const p = noProgress();
    expect([0, 1, 2].map(i => unlocked(p, i))).toEqual([true, false, false]);
    award(p, 0);
    expect([0, 1, 2].map(i => unlocked(p, i))).toEqual([true, true, false]);
  });
  it('gives one star for each new mass on each level, only once', () => {
    const p = noProgress();
    expect(award(p, 0)).toBe(true);
    expect(award(p, 0)).toBe(false);
    p.steps[0] = 1;
    expect(award(p, 0)).toBe(true);
    expect(award(p, 3)).toBe(true);
    expect(totalStars(p)).toBe(3);
  });
});
