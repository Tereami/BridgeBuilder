export type Support = 'fixed' | 'roller';
export interface Pt { x: number; y: number }           // metres, y upwards
export interface Rod { a: Pt; b: Pt }
export interface SupportPt extends Pt { type: Support }
export interface Material { E: number; sy: number; rho: number; D: number; t: number } // GPa, MPa, kg/m3, mm, mm
export interface Train { weight: number }                 // whole train, kN

export const PRESETS: Record<string, Pick<Material, 'E' | 'sy' | 'rho'>> = {
  Steel: { E: 200, sy: 250, rho: 7850 },
  Aluminium: { E: 70, sy: 200, rho: 2700 },
  Timber: { E: 11, sy: 30, rho: 500 },
};
export const DEFAULT_MATERIAL: Material = { ...PRESETS.Steel, D: 100, t: 5 };

/** Longest rod that can be built, for every rod including the track. */
export const ROD_MAX = 6;

/** A forbidden rectangle: rock (soil in the test) or open space that must be kept clear. */
export interface Zone { x0: number; x1: number; y0: number; y1: number; rock: boolean }
/** The line the rails follow, left bank to right bank, and the obstacles of a level. */
export interface Terrain { track: Pt[]; zones: Zone[] }
export const flat = (span: number): Terrain => ({ track: [{ x: 0, y: 0 }, { x: span, y: 0 }], zones: [] });

/** Height of the track line at x; level beyond both ends. */
export function trackY(t: Terrain, x: number): number {
  const p = t.track;
  if (x <= p[0].x) return p[0].y;
  for (let i = 1; i < p.length; i++)
    if (x <= p[i].x) return p[i - 1].y + (p[i].y - p[i - 1].y) * (x - p[i - 1].x) / (p[i].x - p[i - 1].x);
  return p[p.length - 1].y;
}

/** A rod carries rails when it lies along one straight stretch of the track line. */
export function isTrack(t: Terrain, r: Rod): boolean {
  const on = (q: Pt) => Math.abs(q.y - trackY(t, q.x)) < 1e-9;
  if (r.a.x === r.b.x || !on(r.a) || !on(r.b)) return false;
  return !t.track.some(p => p.x > Math.min(r.a.x, r.b.x) && p.x < Math.max(r.a.x, r.b.x)
    && Math.abs(r.a.y + (r.b.y - r.a.y) * (p.x - r.a.x) / (r.b.x - r.a.x) - p.y) > 1e-9);
}
export const key = (p: Pt) => `${p.x},${p.y}`;
export const length = (r: Rod) => Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y);
export const totalLength = (rods: Rod[]) => rods.reduce((s, r) => s + length(r), 0);

/** True when two rods lie on one line and share more than a single point. */
export function overlaps(p: Rod, q: Rod): boolean {
  const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y;
  const cross = (v: Pt) => dx * (v.y - p.a.y) - dy * (v.x - p.a.x);
  if (cross(q.a) !== 0 || cross(q.b) !== 0) return false;
  const t = (v: Pt) => ((v.x - p.a.x) * dx + (v.y - p.a.y) * dy) / (dx * dx + dy * dy);
  const [lo, hi] = [t(q.a), t(q.b)].sort((u, v) => u - v);
  return Math.min(hi, 1) - Math.max(lo, 0) > 1e-9;
}
