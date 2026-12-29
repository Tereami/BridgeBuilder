import { Pt, ROD_MAX, length } from './model';

export interface Area { span: number; yMin: number; yMax: number }

/** Is a rod from a to b within the maximum length and the length still unused? */
export function fits(a: Pt, b: Pt, left: number): boolean {
  const L = length({ a, b });
  return L > 0 && L <= Math.min(ROD_MAX, left) + 1e-9;
}

/** Where a new rod from a ends when the pointer is at (x, y): it never goes beyond the allowed length. */
export function rodEnd(a: Pt, x: number, y: number, left: number, area: Area): Pt | null {
  const cx = Math.max(0, Math.min(area.span, x)), cy = Math.max(area.yMin, Math.min(area.yMax, y));
  const want: Pt = { x: Math.round(cx), y: Math.round(cy) };
  if (want.x === a.x && want.y === a.y) return null;
  if (fits(a, want, left)) return want;
  // Too long: shorten towards the pointer and take the closest grid point that fits.
  const L = length({ a, b: want }), k = Math.min(1, Math.min(ROD_MAX, left) / L);
  const tx = a.x + (want.x - a.x) * k, ty = a.y + (want.y - a.y) * k;
  let best: Pt | null = null, dist = Infinity;
  for (let gx = 0; gx <= area.span; gx++) for (let gy = area.yMin; gy <= area.yMax; gy++) {
    const p = { x: gx, y: gy }, d = Math.hypot(gx - tx, gy - ty);
    if (d < dist && fits(a, p, left)) { best = p; dist = d; }
  }
  return best;
}
