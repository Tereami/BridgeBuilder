import { Material, Rod, Train, Terrain, isTrack, length } from './model';

export const G = 9.81;

export function section(m: Material) {
  const D = m.D / 1000, d = Math.max(0, D - 2 * m.t / 1000);
  const A = Math.PI / 4 * (D * D - d * d);
  const I = Math.PI / 64 * (D ** 4 - d ** 4);
  return { A, I, i: Math.sqrt(I / A) };
}

/** Limit forces (N) of a hinged rod of length L (m). Euler above the transition slenderness, Johnson below. */
export function limits(m: Material, L: number) {
  const { A, I, i } = section(m);
  const E = m.E * 1e9, sy = m.sy * 1e6;
  const slenderness = L / i;
  const transition = Math.PI * Math.sqrt(2 * E / sy);
  const buckling = slenderness >= transition;
  const compression = buckling
    ? Math.PI ** 2 * E * I / (L * L)
    : A * sy * (1 - sy * slenderness ** 2 / (4 * Math.PI ** 2 * E));
  return { tension: A * sy, compression, slenderness, transition, euler: buckling };
}

// ---------- loads ----------

// A locomotive and three carriages of equal mass, four axles each.
export const CARS = 4, CAR_PITCH = 4, AXLES = [0, 0.75, 2.25, 3];
/** Train speed during the test, m/s. */
export const SPEED = 3;

/** Axles of the train: distance behind the front axle (m) and load (N). */
export function axles(train: Train): { offset: number; load: number; car: number }[] {
  const load = train.weight * 1000 / (CARS * AXLES.length);
  return Array.from({ length: CARS }, (_, car) => AXLES.map(o => ({ offset: car * CAR_PITCH + o, load, car }))).flat();
}

export const trainLength = () => (CARS - 1) * CAR_PITCH + AXLES[AXLES.length - 1];

/** Index of the deck rod (horizontal, at y = 0) under position x, or -1. */
export function deckRod(rods: Rod[], x: number, t: Terrain): number {
  return rods.findIndex(r => isTrack(t, r) && x >= Math.min(r.a.x, r.b.x) && x <= Math.max(r.a.x, r.b.x));
}

/** Force divided by the matching limit; 1 or more means failure. */
export function utilisation(m: Material, r: Rod, force: number): number {
  const lim = limits(m, length(r));
  return force >= 0 ? force / lim.tension : -force / lim.compression;
}

/** First gap in the track between 0 and span, or null when the deck is complete. */
export function deckGap(rods: Rod[], span: number, t: Terrain): number | null {
  for (let x = 0.5; x < span; x++) if (deckRod(rods, x, t) < 0) return x - 0.5;
  return null;
}
