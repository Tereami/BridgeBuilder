import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL as m, Rod, flat } from '../src/model';
import { hitsGround, piers } from '../src/ground';
import { LEVELS, pratt } from '../src/levels';
import { Collapse } from '../src/collapse';

const pier = [{ x: 16, y: 0 }];
const hit = (ax: number, ay: number, bx: number, by: number) => hitsGround({ x: ax, y: ay }, { x: bx, y: by }, pier);

describe('ground', () => {
  it('forbids joints inside the pier and rods through it', () => {
    expect(hit(12, -3, 16, -3)).toBe(true);
    expect(hit(14, -1, 18, -1)).toBe(true);
    expect(hit(16, 0, 16, -3)).toBe(true);
  });
  it('allows rods that end on the support or pass above it', () => {
    expect(hit(12, -3, 16, 0)).toBe(false);
    expect(hit(16, 0, 16, 3)).toBe(false);
    expect(hit(14, 0, 18, 0)).toBe(false);
    expect(hit(14, 1, 18, -1)).toBe(false);
  });
  it('leaves the two-span reference design legal', () => {
    const ground = piers(LEVELS[4].supports, flat(32), 32);
    for (const r of [...pratt(0, 16, 4, -3), ...pratt(16, 32, 4, -3)]) expect(hitsGround(r.a, r.b, ground)).toBe(false);
  });
  it('is no support: a falling part sinks in and all but stops', () => {
    // A loose rod dropped just above the river bed.
    const rods: Rod[] = [{ a: { x: 4, y: -6 }, b: { x: 8, y: -6 } }];
    const sim = new Collapse(rods, rods, [], m, 16, { weight: 0.001 }, 0, 0, -7, -5.6);
    const y = () => sim.nodes.get('4,-6')!.y;
    for (let i = 0; i < 300; i++) sim.step(1 / 60);
    const before = y();
    for (let i = 0; i < 120; i++) sim.step(1 / 60);
    expect(before).toBeLessThan(-7);                 // went in, not stopped at the surface
    expect(before - y()).toBeGreaterThan(0.05);      // still creeping
    expect(before - y()).toBeLessThan(0.5);          // but stuck
  });
});
