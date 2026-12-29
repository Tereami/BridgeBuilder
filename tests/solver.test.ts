import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL as m, Rod, SupportPt, overlaps, totalLength, flat } from '../src/model';
import { deckGap, limits, trainLength } from '../src/solver';
import { Crossing } from '../src/sim';
import { LEVELS, SOLUTIONS, pratt, terrain } from '../src/levels';
import { hitsGround, piers } from '../src/ground';

const rod = (ax: number, ay: number, bx: number, by: number): Rod => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
const supports: SupportPt[] = [{ x: 0, y: 0, type: 'fixed' }, { x: 8, y: 0, type: 'roller' }];

describe('rod limits, 100x5 steel tube', () => {
  it('matches the hand calculation', () => {
    expect(limits(m, 2).tension / 1000).toBeCloseTo(373, 0);
    expect(limits(m, 2).compression / 1000).toBeCloseTo(331, -1);
    expect(limits(m, 4).compression / 1000).toBeCloseTo(206, -1);
    expect(limits(m, 6).compression / 1000).toBeCloseTo(92.5, 0);
    expect(limits(m, 6).euler).toBe(true);
  });
});

const run = (rods: Rod[], sup: SupportPt[], span: number, weight: number, mat = m) => {
  const sim = new Crossing(rods, sup, mat, span, { weight });
  for (let front = 0; ; front += 0.1) {
    if (sim.step(front) === 'fall') return { ok: false, sim };
    if (sim.done) return { ok: true, sim };
  }
};
const pin = (x: number, y = 0): SupportPt => ({ x, y, type: 'fixed' });

describe('crossing', () => {
  it('gives the textbook forces in a stable triangle', () => {
    const rods = [rod(0, 0, 4, 0), rod(4, 0, 8, 0), rod(0, 0, 4, 3), rod(4, 3, 8, 0), rod(4, 0, 4, 3)];
    const sim = new Crossing(rods, supports, { ...m, rho: 0 }, 8, { weight: 160 });
    expect(sim.step(4)).toBe('ok');                 // axles of 10 kN at 4, 3.25, 1.75, 1 m: 25 kN on the middle joint
    expect(sim.forces.get(rods[4])! / 1000).toBeCloseTo(25, 0);
    expect(sim.forces.get(rods[2])! / 1000).toBeCloseTo(-20.8, 0);
  });
  it('drops a hinged track that only rollers could hold', () => {
    expect(run([rod(0, 0, 4, 0), rod(4, 0, 8, 0)], supports, 8, 100).ok).toBe(false);
  });
  it('lets a mechanism stay if it does not hurt the track', () => {
    const rods = [...pratt(0, 8, 4, 3), rod(4, 3, 7, 3)];      // a loose arm that swings down
    const res = run(rods, supports, 8, 200);
    expect(res.ok).toBe(true);
    expect(res.sim.at({ x: 7, y: 3 }).y).toBeLessThan(1);
  });
  it('allows a slack suspension between fixed walls', () => {
    const rods = [rod(0, 0, 4, 0), rod(4, 0, 8, 0)];
    expect(run(rods, [pin(0), pin(8)], 8, 20).ok).toBe(true);
  });
  it('wins with a broken rod when the train still gets across', () => {
    const gorge = LEVELS[3];                       // the extra wall strut buckles, the truss carries on
    const res = run([...pratt(0, 24, 4, -3), rod(0, -6, 4, -3)], gorge.supports, 24, 186);
    expect(res.sim.broken.map(b => b.mode)).toEqual(['buckled']);
    expect(res.ok).toBe(true);
  });
  it('knows when the whole train is over', () => expect(trainLength()).toBe(15));
  it('finds track gaps and overlapping rods', () => {
    expect(deckGap([rod(0, 0, 4, 0)], 8, flat(8))).toBe(4);
    expect(overlaps(rod(0, 0, 4, 0), rod(2, 0, 6, 0))).toBe(true);
    expect(overlaps(rod(0, 0, 4, 0), rod(4, 0, 6, 0))).toBe(false);
  });
});

describe('every level can be won', () => {
  const designs: Rod[][] = [
    pratt(0, 8, 4, 3), pratt(0, 16, 4, -3), pratt(0, 24, 2, -3), pratt(0, 24, 4, -3),
    [...pratt(0, 16, 4, -3), ...pratt(16, 32, 4, -3)], pratt(0, 24, 2, -3),
  ];
  LEVELS.filter((_, i) => i < 5 || i === LEVELS.length - 1).forEach((level, i) => it(level.name, () => {
    const res = run(designs[i], level.supports, level.span, level.train.weight);
    console.log(level.name, totalLength(designs[i]).toFixed(1), '/', level.budget, 'ok', res.ok, 'broken', res.sim.broken.length,
      'peak', Math.max(...res.sim.peak.values()).toFixed(2));
    expect(totalLength(designs[i])).toBeLessThanOrEqual(level.budget);
    expect(res.ok).toBe(true);
    expect(res.sim.broken.length).toBe(0);
  }));
});

describe('the levels with slopes and obstacles can be won', () => {
  for (const [i, rods] of Object.entries(SOLUTIONS)) {
    const level = LEVELS[+i];
    it(level.name, () => {
      const t = terrain(level);
      expect(totalLength(rods)).toBeLessThanOrEqual(level.budget);
      for (const r of rods) expect(hitsGround(r.a, r.b, piers(level.supports, t, level.span), t)).toBe(false);
      const sim = new Crossing(rods, level.supports, m, level.span, level.train, t);
      for (let front = 0; !sim.done; front += 0.1) expect(sim.step(front)).toBe('ok');
      expect(sim.broken).toHaveLength(0);
    });
  }
});
