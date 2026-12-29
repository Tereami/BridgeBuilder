// What is left of failed rods. A piece never gets longer than it was built:
// torn halves swing from their joints, and a buckled rod pulled straight snaps in two.
import { Pt, Rod, Terrain, flat, length } from './model';
import { G } from './solver';
import { SOIL_DRAG, inSoil } from './ground';

interface Tip { x: number; y: number; px: number; py: number }
export type Shape =
  | { mode: 'buckled'; a: Pt; b: Pt; control: Pt }       // bent in the middle, still in one piece
  | { mode: 'torn'; pieces: [Pt, Pt][] };                // two halves, each [joint, free end]

export class Debris {
  private tips = new Map<Rod, [Tip, Tip]>();

  constructor(private span: number, private floor: number, private terrain: Terrain = flat(span)) {}

  /** Shape of a failed rod whose joints are now at a and b, advanced by dt seconds. */
  shape(rod: Rod, mode: 'buckled' | 'torn', a: Pt, b: Pt, dt: number): Shape {
    const L = length(rod), d = Math.hypot(b.x - a.x, b.y - a.y);
    let tips = this.tips.get(rod);
    if (!tips && mode === 'buckled' && d <= L * 1.02) {
      // The two halves keep their length, so the closer the joints, the sharper the bend.
      const bulge = Math.max(0.3, Math.sqrt(Math.max(0, (L / 2) ** 2 - (d / 2) ** 2)));
      const nx = d ? -(b.y - a.y) / d : 1, ny = d ? (b.x - a.x) / d : 0;
      return { mode: 'buckled', a, b, control: { x: (a.x + b.x) / 2 + nx * bulge * 2, y: (a.y + b.y) / 2 + ny * bulge * 2 } };
    }
    const half = L * 0.48;
    if (!tips) {
      const ux = d ? (b.x - a.x) / d : 1, uy = d ? (b.y - a.y) / d : 0;
      const tip = (j: Pt, s: number): Tip => { const x = j.x + ux * half * s, y = j.y + uy * half * s; return { x, y, px: x, py: y }; };
      tips = [tip(a, 1), tip(b, -1)];
      this.tips.set(rod, tips);
    }
    const joints = [a, b], steps = 4, h = dt / steps;
    for (let k = 0; k < steps && h > 0; k++) tips.forEach((t, i) => {
      const keep = Math.exp(-(inSoil(t.x, t.y, this.span, this.floor, [], this.terrain) ? SOIL_DRAG : 1.5) * h), vx = (t.x - t.px) * keep, vy = (t.y - t.py) * keep;
      t.px = t.x; t.py = t.y; t.x += vx; t.y += vy - G * h * h;
      const j = joints[i], dx = t.x - j.x, dy = t.y - j.y, r = Math.hypot(dx, dy) || 1e-9;
      t.x = j.x + dx / r * half; t.y = j.y + dy / r * half;
    });
    // A joint moves between frames, so fix the length once more even when no time passes.
    return { mode: 'torn', pieces: tips.map((t, i) => {
      const j = joints[i], r = Math.hypot(t.x - j.x, t.y - j.y) || 1e-9;
      return [j, { x: j.x + (t.x - j.x) / r * half, y: j.y + (t.y - j.y) / r * half }] as [Pt, Pt];
    }) };
  }
}
