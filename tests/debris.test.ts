import { describe, expect, it } from 'vitest';
import { Rod } from '../src/model';
import { Debris } from '../src/debris';

const rod: Rod = { a: { x: 0, y: 0 }, b: { x: 6, y: 0 } };
const len = ([a, b]: [{ x: number; y: number }, { x: number; y: number }]) => Math.hypot(b.x - a.x, b.y - a.y);

describe('failed rods', () => {
  it('torn halves keep their length and hang down as the joints part', () => {
    const debris = new Debris(24, -10);
    let shape = debris.shape(rod, 'torn', { x: 4, y: 0 }, { x: 10, y: 0 }, 0);
    for (let i = 1; i <= 600; i++) shape = debris.shape(rod, 'torn', { x: 4, y: 0 }, { x: 10 + i / 100, y: 0 }, 1 / 60);
    if (shape.mode !== 'torn') throw new Error('not torn');
    for (const piece of shape.pieces) {
      expect(len(piece)).toBeCloseTo(2.88, 6);
      expect(piece[1].y).toBeLessThan(-2.5);
    }
  });
  it('a buckled rod snaps instead of stretching', () => {
    const debris = new Debris(24, -10);
    expect(debris.shape(rod, 'buckled', { x: 4, y: 0 }, { x: 9, y: 0 }, 0).mode).toBe('buckled');
    expect(debris.shape(rod, 'buckled', { x: 4, y: 0 }, { x: 12, y: 0 }, 0).mode).toBe('torn');
    expect(debris.shape(rod, 'buckled', { x: 4, y: 0 }, { x: 9, y: 0 }, 0).mode).toBe('torn');   // stays broken
  });
});
