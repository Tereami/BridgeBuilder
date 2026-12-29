import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL as m } from '../src/model';
import { Collapse } from '../src/collapse';
import { pratt } from '../src/levels';

describe('crashing train', () => {
  for (const [name, front, span, weight] of [['at the bank', 3.7, 16, 240], ['mid-span', 10, 16, 240], ['long span', 18, 24, 186]] as const) {
    it(`lands without bouncing and breaks its couplings: ${name}`, () => {
      const rods = pratt(0, span, 4, 3).filter(r => !(r.a.x === 0 && r.a.y === 0 && r.b.y === 3));
      const sim = new Collapse(rods, rods, [{ x: 0, y: 0, type: 'fixed' }, { x: span, y: 0, type: 'roller' }],
        { ...m, D: 70 }, span, { weight }, front, 3, -7, -5.6);
      expect(sim.hitches.length).toBe(3);
      let highest = -Infinity;
      for (let i = 0; i < 60 * 20; i++) {
        sim.step(1 / 60);
        if (i > 180) highest = Math.max(highest, ...sim.cars.filter(c => c.car === 0).map(c => c.y));
      }
      expect(sim.hitches.length).toBeLessThan(3);
      expect(highest).toBeLessThan(0);             // the locomotive is never thrown back up to deck level
      expect(sim.cars.every(c => Number.isFinite(c.x) && Number.isFinite(c.y))).toBe(true);
    });
  }
});
