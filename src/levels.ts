import { Rod, SupportPt, Terrain, Train, Zone, flat } from './model';
import { BASE_WEIGHT } from './stars';

export interface Level {
  name: string; hint: string; span: number; yMin: number; yMax: number;
  budget: number; supports: SupportPt[]; train: Train; sandbox?: boolean;
  track?: [number, number][];            // rail line, if not flat
  zones?: Zone[];
}
export const terrain = (l: Level, span = l.span): Terrain => ({
  track: l.track ? l.track.map(([x, y]) => ({ x, y })) : flat(span).track, zones: l.zones ?? [],
});
const rock = (x0: number, x1: number, y0: number, y1: number): Zone => ({ x0, x1, y0, y1, rock: true });
const clear = (x0: number, x1: number, y0: number, y1: number): Zone => ({ x0, x1, y0, y1, rock: false });
const pin = (x: number, y = 0): SupportPt => ({ x, y, type: 'fixed' });
const roller = (x: number, y = 0): SupportPt => ({ x, y, type: 'roller' });

/** Every scene starts with the same train. Players can then raise it level by level to earn stars. */
export const TRAIN: Train = { weight: BASE_WEIGHT };

export const LEVELS: Level[] = [
  { name: '1. The creek', span: 8, yMin: -4, yMax: 4, budget: 30, supports: [pin(0), roller(8)], train: TRAIN,
    hint: 'Lay the track first (any rod can be up to 6 m), then make triangles. A square with hinged corners folds.' },
  { name: '2. The river', span: 16, yMin: -5, yMax: 5, budget: 75, supports: [pin(0), roller(16)], train: TRAIN,
    hint: 'Deeper trusses carry less force in their chords, but their rods are longer.' },
  { name: '3. The long reach', span: 24, yMin: -6, yMax: 6, budget: 125, supports: [pin(0), roller(24)], train: TRAIN,
    hint: 'Compressed rods buckle. Keep them short and let long rods work in tension.' },
  { name: '4. The gorge', span: 24, yMin: -8, yMax: 4, budget: 120, supports: [pin(0), pin(24), pin(0, -6), pin(24, -6)], train: TRAIN,
    hint: 'The rock walls give you lower supports. An arch or struts can use them. Broken rods are fine if the train still gets across.' },
  { name: '5. Two spans', span: 32, yMin: -6, yMax: 6, budget: 140, supports: [pin(0), roller(16), roller(32)], train: TRAIN,
    hint: 'A middle pier halves the span. Watch which rods swap between tension and compression.' },
  { name: '6. The climb', span: 24, yMin: -6, yMax: 10, budget: 110, track: [[0, 0], [24, 6]],
    supports: [pin(0), pin(24, 6), pin(24, 0)], train: TRAIN,
    hint: 'The right bank is 6 m higher. The track must follow the slope, and the wall below gives one more support.' },
  { name: '7. The stack', span: 32, yMin: -8, yMax: 6, budget: 135, zones: [rock(9, 11, -50, -4)],
    supports: [pin(0), pin(10, -4), roller(32)], train: TRAIN,
    hint: 'A lone rock stands off centre. Use it, but the long side still needs most of your material.' },
  { name: '8. Shipping lane', span: 24, yMin: -6, yMax: 8, budget: 125, zones: [clear(4, 20, -50, 0)],
    supports: [pin(0), roller(24), pin(0, -4), pin(24, -4)], train: TRAIN,
    hint: 'Ships pass under the middle: nothing may hang below the track between the markers.' },
  { name: '9. The overhang', span: 28, yMin: -10, yMax: 6, budget: 135, track: [[0, 0], [12, 0], [28, -4]],
    zones: [rock(8, 20, 2, 50)], supports: [pin(0), pin(28, -4), pin(0, -6), pin(28, -10)], train: TRAIN,
    hint: 'A rock shelf hangs overhead and the track drops towards the right bank.' },
  { name: '10. The balcony', span: 16, yMin: -8, yMax: 6, budget: 70,
    supports: [pin(0), pin(0, -6)], train: TRAIN,
    hint: 'The right cliff is crumbling and holds nothing. Reach it from the left wall alone, without sagging more than 1 m.' },
  { name: 'Sandbox', span: 24, yMin: -8, yMax: 8, budget: 1000, supports: [pin(0), roller(24)], train: TRAIN, sandbox: true,
    hint: 'Set the span, place your own supports and try anything.' },
];

/** A plain Pratt truss above the deck: used by the tests to prove that levels can be won. */
export function pratt(from: number, to: number, panel: number, h: number): Rod[] {
  const rods: Rod[] = [];
  const add = (ax: number, ay: number, bx: number, by: number) => rods.push({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
  const n = Math.round((to - from) / panel), X = (k: number) => from + k * panel;
  for (let k = 0; k < n; k++) add(X(k), 0, X(k + 1), 0);
  for (let k = 1; k < n - 1; k++) add(X(k), h, X(k + 1), h);
  for (let k = 1; k < n; k++) add(X(k), 0, X(k), h);
  add(X(0), 0, X(1), h);
  add(X(n - 1), h, X(n), 0);
  for (let k = 1; k < n - 1; k++)
    if (k < n / 2) add(X(k), h, X(k + 1), 0); else add(X(k), 0, X(k + 1), h);
  return rods;
}

const join = (...p: [number, number][]): Rod[] => p.slice(1).map(([x, y], i) => ({ a: { x: p[i][0], y: p[i][1] }, b: { x, y } }));
const many = (...r: [number, number, number, number][]): Rod[] =>
  r.map(([ax, ay, bx, by]) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } }));
const one = (ax: number, ay: number, bx: number, by: number): Rod => join([ax, ay], [bx, by])[0];
/** Raise or lower every joint by dy(x): turns a flat truss into one that follows a sloping track. */
const shear = (rods: Rod[], dy: (x: number) => number): Rod[] =>
  rods.map(r => ({ a: { x: r.a.x, y: r.a.y + dy(r.a.x) }, b: { x: r.b.x, y: r.b.y + dy(r.b.x) } }));

/** One winning design for each of the levels 6 to 10, used by the tests. */
export const SOLUTIONS: Record<number, Rod[]> = {
  5: [...shear(pratt(0, 24, 4, -3), x => x / 4), one(20, 2, 24, 0)],
  6: [...join([0, 0], [5, 0], [10, 0], [14, 0], [18, 0], [23, 0], [28, 0], [32, 0]),
      ...join([0, 0], [5, -3], [10, 0]), one(5, 0, 5, -3), one(10, -4, 10, 0),
      ...join([10, 0], [14, -3], [18, -3], [23, -3], [28, -3], [32, 0]),
      one(14, 0, 14, -3), one(18, 0, 18, -3), one(23, 0, 23, -3), one(28, 0, 28, -3),
      one(10, -4, 14, -3), one(14, 0, 18, -3), one(18, -3, 23, 0), one(23, -3, 28, 0), one(18, 0, 23, -3)],
  7: [...pratt(0, 24, 4, 4), one(0, -4, 4, 0), one(20, 0, 24, -4)],
  8: many(
      [0, 0, 4, 0], [12, 0, 16, -1], [16, -1, 20, -2], [20, -2, 24, -3], [24, -3, 28, -4],
      [8, -4, 12, 0], [8, -4, 11, -4], [4, 0, 10, 0], [10, 0, 12, 0], [10, 0, 8, -4],
      [16, -1, 16, -5], [11, -4, 16, -5], [16, -5, 19, -6], [23, -6, 28, -4], [23, -6, 19, -6],
      [28, -10, 28, -4], [23, -3, 24, -3], [19, -6, 23, -3], [24, -3, 26, -7], [26, -7, 28, -4],
      [26, -7, 28, -10], [26, -7, 23, -6], [23, -6, 20, -2], [5, -2, 0, 0], [4, 0, 5, -2],
      [5, -2, 8, -4]),
  9: many(
      [10, 0, 16, 0], [11, -2, 16, 0], [10, 0, 11, -2], [10, 0, 6, -4], [6, -4, 11, -2],
      [0, -6, 3, -5], [3, -5, 6, -4], [0, 0, 4, 0], [4, 0, 10, 0], [0, 0, 3, -2],
      [3, -5, 3, -2], [6, -4, 3, -2], [0, -6, 3, -2], [4, 0, 3, -2]),
};
