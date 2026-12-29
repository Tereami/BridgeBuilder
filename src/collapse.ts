// Visual collapse: point masses at the joints, rigid rods, hinges. Not used for any pass/fail number.
import { Material, Pt, Rod, SupportPt, Train, Terrain, flat, isTrack, key, length, trackY } from './model';
import { G, axles, section } from './solver';
import { ROLLER_PLAY } from './sim';
import { SOIL_DRAG, inSoil, piers } from './ground';

// f scales how easily a point can be pushed about: 1 in air or water, small when stuck in soil.
interface P { x: number; y: number; px: number; py: number; wx: number; wy: number; f: number }
type Axle = P & { car: number };
interface Link { a: P; b: P; len: number }

/** A coupling breaks when it, or the two cars it joins, are bent more than this. */
export const COUPLING_MAX = 10 * Math.PI / 180;
const TRAIN_LIFT = 1;   // m/s, the fastest a car may move upwards: enough to climb a sloping track
const CAR_DEPTH = 0.7;  // m, height of a car body: how close two cars can get

/** The largest angle between a coupling and the cars on each side of it, or between those cars. */
function bend(h: { front: [Pt, Pt]; rear: [Pt, Pt] }) {
  const dir = (from: Pt, to: Pt) => Math.atan2(to.y - from.y, to.x - from.x);
  const diff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const f = dir(h.front[1], h.front[0]), r = dir(h.rear[1], h.rear[0]), link = dir(h.rear[0], h.front[1]);
  return Math.max(diff(f, r), diff(f, link), diff(r, link));
}

export class Collapse {
  nodes = new Map<string, P>();
  links: (Link & { rod: Rod })[] = [];
  cars: Axle[] = [];                  // the train's axles, front first
  private couplings: Link[] = [];     // keeps each carriage rigid and joins it to the next
  time = 0;
  private piers: Pt[];
  private bearings: { p: P; x: number }[] = [];

  constructor(all: Rod[], public left: Rod[], supports: SupportPt[], m: Material, private span: number, train: Train, front: number,
              speed: number, private floor: number, private water: number, at: (p: Pt) => Pt = p => p,
              private terrain: Terrain = flat(span)) {
    const mass = new Map<string, number>();
    const add = (p: Pt, kg: number) => {
      const q = at(p);                                  // start from the bent shape
      if (!this.nodes.has(key(p))) this.nodes.set(key(p), { x: q.x, y: q.y, px: q.x, py: q.y, wx: 1, wy: 1, f: 1 });
      mass.set(key(p), (mass.get(key(p)) ?? 0) + kg);
    };
    const { A } = section(m);
    for (const r of all) { add(r.a, 0); add(r.b, 0); }
    for (const r of left) { const half = m.rho * A * length(r) / 2; add(r.a, half); add(r.b, half); }
    // Joints are given at least 300 kg so that the animation stays steady under the much heavier train.
    for (const [k, p] of this.nodes) p.wx = p.wy = 1 / Math.max(mass.get(k)!, 300);
    for (const s of supports) {
      const p = this.nodes.get(key(s));
      if (!p) continue;
      if (s.type === 'fixed') p.wx = p.wy = 0;
      else { this.bearings.push({ p, x: s.x }); p.wy = 0; }
    }
    this.piers = piers(supports, terrain, span);
    this.links = left.map(rod => ({ a: this.nodes.get(key(rod.a))!, b: this.nodes.get(key(rod.b))!, len: length(rod), rod }));

    for (const ax of axles(train)) {
      const x = front - ax.offset, w = G / ax.load;
      const y = trackY(terrain, x);
      this.cars.push({ x, y, px: x, py: y, wx: w, wy: w, f: 1, car: ax.car });
    }
    this.speed = speed;
    this.cars.forEach((a, i) => this.cars.forEach((b, j) => {
      if (j > i && a.car === b.car) this.couplings.push({ a, b, len: Math.hypot(a.x - b.x, a.y - b.y) });
    }));
    // One coupling joins the last axle of each car to the first axle of the next.
    this.cars.forEach((a, i) => {
      const b = this.cars[i + 1];
      if (!b || b.car === a.car) return;
      const ofCar = (n: number) => this.cars.filter(c => c.car === n);
      const front = ofCar(a.car), rear = ofCar(b.car);
      this.hitches.push({ a, b, len: Math.hypot(a.x - b.x, a.y - b.y), front: [front[0], a], rear: [b, rear[rear.length - 1]] });
    });
  }
  /** Couplings between cars that still hold. */
  hitches: (Link & { front: [P, P]; rear: [P, P] })[] = [];
  private speed: number;

  step(dt: number) {
    const SUB = 20, h = dt / SUB;
    const air = Math.exp(-0.9 * h), water = Math.exp(-7 * h), soil = Math.exp(-SOIL_DRAG * h);  // share of speed kept
    const axial = 1 - Math.exp(-40 * h), joint = 1 - Math.exp(-2.5 * h); // viscosity inside rods and hinges
    if (this.time === 0) for (const c of this.cars) c.px = c.x - this.speed * h;   // the train is already moving
    const track = this.links.filter(l => isTrack(this.terrain, l.rod));
    for (let sub = 0; sub < SUB; sub++) {
      for (const b of this.bearings) {                  // slid off its roller: nothing holds it up any more
        if (Math.abs(b.p.x - b.x) > ROLLER_PLAY) b.p.wy = b.p.wx;
      }
      for (const p of this.nodes.values()) if (p.wx || p.wy) this.move(p, p.y < this.water ? water : air, h, soil);
      for (const c of this.cars) this.move(c, c.y < this.water ? water : 1, h, soil);  // the train keeps its momentum
      for (let it = 0; it < 10; it++) {
        for (const l of this.links) this.keepLength(l);
        for (const l of this.couplings) this.keepLength(l);
        for (const l of this.hitches) this.keepLength(l);
        for (const c of this.cars) { for (const l of track) this.ride(c, l); this.onRails(c); }
        this.bump();
      }
      this.hitches = this.hitches.filter(h => bend(h) <= COUPLING_MAX);
      // Steel and draw gear swallow the energy of an impact: a car is never thrown back up,
      // and the two cars on a coupling quickly stop moving against each other.
      for (const c of this.cars) if (c.y - c.py > TRAIN_LIFT * h) c.py = c.y - TRAIN_LIFT * h;
      for (const l of [...this.couplings, ...this.hitches]) {
        const rx = (l.b.x - l.b.px) - (l.a.x - l.a.px), ry = (l.b.y - l.b.py) - (l.a.y - l.a.py);
        const k = axial / 2;
        l.a.px -= rx * k; l.b.px += rx * k; l.a.py -= ry * k; l.b.py += ry * k;
      }
      // Damp the relative motion of the two ends of every rod; momentum is kept.
      for (const l of this.links) {
        const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1e-9, ux = dx / d, uy = dy / d;
        const rx = (l.b.x - l.b.px) - (l.a.x - l.a.px), ry = (l.b.y - l.b.py) - (l.a.y - l.a.py);
        const along = rx * ux + ry * uy;
        const cx = along * ux * axial + (rx - along * ux) * joint, cy = along * uy * axial + (ry - along * uy) * joint;
        const ax = l.a.wx * l.a.f, bx = l.b.wx * l.b.f, ay = l.a.wy * l.a.f, by = l.b.wy * l.b.f;
        if (ax + bx) { l.a.px -= cx * ax / (ax + bx); l.b.px += cx * bx / (ax + bx); }
        if (ay + by) { l.a.py -= cy * ay / (ay + by); l.b.py += cy * by / (ay + by); }
      }
    }
    this.time += dt;
  }

  private move(p: P, keep: number, h: number, soil: number) {
    const stuck = inSoil(p.x, p.y, this.span, this.floor, this.piers, this.terrain);
    p.f = stuck ? 0.02 : 1;                          // soil grips: neighbours can hardly drag it along
    const k = stuck ? soil : keep;
    let vx = (p.x - p.px) * k, vy = (p.y - p.py) * k;
    const fast = Math.hypot(vx, vy) / (20 * h);      // nothing here can really exceed about 20 m/s
    if (fast > 1) { vx /= fast; vy /= fast; }
    p.px = p.x; p.py = p.y;
    if (p.wx) p.x += vx;
    if (p.wy) p.y += vy - G * h * h;
  }

  private keepLength(l: Link) {
    const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1e-9, c = (d - l.len) / d;
    const ax = l.a.wx * l.a.f, bx = l.b.wx * l.b.f, ay = l.a.wy * l.a.f, by = l.b.wy * l.b.f;
    if (ax + bx) { l.a.x += dx * c * ax / (ax + bx); l.b.x -= dx * c * bx / (ax + bx); }
    if (ay + by) { l.a.y += dy * c * ay / (ay + by); l.b.y -= dy * c * by / (ay + by); }
  }

  /** Cars cannot pass through each other. They meet dead: nothing springs back. */
  private bump() {
    const cars = new Map<number, P[]>();
    for (const c of this.cars) { if (!cars.has(c.car)) cars.set(c.car, []); cars.get(c.car)!.push(c); }
    for (const [i, one] of cars) for (const [j, other] of cars) {
      if (i === j) continue;
      const a = other[0], b = other[other.length - 1];
      const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1e-9;
      for (const p of one) {
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
        const ox = p.x - a.x - dx * t, oy = p.y - a.y - dy * t, d = Math.hypot(ox, oy);
        if (d >= CAR_DEPTH || d < 1e-9) continue;
        const nx = ox / d, ny = oy / d;
        const parts = [[p, 1], [a, t - 1], [b, -t]] as const;          // who moves, and which way
        const give = parts.reduce((sum, [q, k]) => sum + k * k * (q.wx * q.f * nx * nx + q.wy * q.f * ny * ny), 0);
        if (!give) continue;
        let closing = 0;                                               // speed towards each other, per substep
        for (const [q, k] of parts) closing += k * ((q.x - q.px) * nx + (q.y - q.py) * ny);
        const push = (CAR_DEPTH - d) / give, stop = Math.max(0, -closing) / give;
        for (const [q, k] of parts) {
          const sx = k * q.wx * q.f * nx, sy = k * q.wy * q.f * ny;
          q.x += sx * push; q.y += sy * push;
          q.px += sx * (push - stop); q.py += sy * (push - stop);      // move apart without gaining speed
        }
      }
    }
  }

  /** An axle rests on a track rod and presses it down. Only the height is corrected, so it rolls freely. */
  private ride(c: P, l: Link) {
    const dx = l.b.x - l.a.x;
    if (Math.abs(dx) < 1e-6) return;
    const s = (c.x - l.a.x) / dx;
    if (s < 0 || s > 1) return;
    const depth = l.a.y + (l.b.y - l.a.y) * s - c.y;
    if (depth <= 0 || depth > 0.5) return;          // above the rail, or already well below it
    if (l.a.py + (l.b.py - l.a.py) * s - c.py > 0.05) return;    // came from underneath: not riding on it
    const wc = c.wy * c.f, wa = l.a.wy * l.a.f, wb = l.b.wy * l.b.f;
    const lambda = depth / (wc + (1 - s) ** 2 * wa + s ** 2 * wb);
    // The car lands dead on the rail: the speed into the rail is lost and the speed along it is kept,
    // so gravity still pulls it down a slope, and lifting it back out gives it nothing.
    const slope = (l.b.y - l.a.y) / dx;
    const railVy = (1 - s) * (l.a.y - l.a.py) + s * (l.b.y - l.b.py);
    const into = Math.min(0, (c.y - c.py) - slope * (c.x - c.px) - railVy) / (1 + slope * slope);
    c.y += wc * lambda; c.px -= slope * into; c.py += wc * lambda + into;
    l.a.y -= (1 - s) * wa * lambda; l.b.y -= s * wb * lambda;
  }

  /** Only the train is carried by the approach track on the banks; the structure gets nothing from the ground. */
  private onRails(c: P) {
    const bank = trackY(this.terrain, c.x);
    if ((c.x < 0 || c.x > this.span) && c.y < bank && c.y > bank - 0.5) c.y = c.py = bank;
  }
}
