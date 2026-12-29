// The banks lie outside the grid (x < 0 and x > span, below the track). Inside the grid there are
// the level's rocks and keep-clear zones, and a pier under each middle support.
import { Pt, SupportPt, Terrain, trackY } from './model';

export const piers = (supports: SupportPt[], t: Terrain, span: number): Pt[] =>
  supports.filter(s => s.x > 0 && s.x < span && s.y <= trackY(t, s.x));

/** Would a rod from a to b run into or through a pier? Touching its top, where the support is, is fine. */
export function hitsGround(a: Pt, b: Pt, ground: Pt[], t?: Terrain): boolean {
  if (t?.zones.some(z => {                          // does any part lie strictly inside the rectangle?
    const e = 1e-6;
    let lo = 0, hi = 1;
    for (const [from, d, min, max] of [[a.x, b.x - a.x, z.x0 + e, z.x1 - e], [a.y, b.y - a.y, z.y0 + e, z.y1 - e]]) {
      if (!d) { if (from < min || from > max) return false; continue; }
      const u = (min - from) / d, v = (max - from) / d;
      lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    return lo <= hi;
  })) return true;
  return ground.some(s => {
    if (a.x === s.x && a.y < s.y) return true;
    if (b.x === s.x && b.y < s.y) return true;
    if ((a.x - s.x) * (b.x - s.x) >= 0) return false;
    return a.y + (b.y - a.y) * (s.x - a.x) / (b.x - a.x) < s.y - 1e-9;
  });
}

/** Drag inside soil, 1/s (water has 7): whatever falls in all but stops, creeping at about 10 cm/s. */
export const SOIL_DRAG = 100;

/** Is a moving point inside the soil: a bank, a pier as drawn, or below the river bed? */
export function inSoil(x: number, y: number, span: number, bed: number, ground: Pt[], t: Terrain): boolean {
  if (y < bed || (x < 0 && y < trackY(t, 0) - 0.01) || (x > span && y < trackY(t, span) - 0.01)) return true;
  if (t.zones.some(z => z.rock && x > z.x0 && x < z.x1 && y > z.y0 && y < z.y1)) return true;
  return ground.some(s => Math.abs(x - s.x) < 0.25 && y < s.y - 0.45);
}
