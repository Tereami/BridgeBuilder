// The crossing test. Joints are allowed to move as far as physics takes them, so mechanisms
// (hanging rods, suspension shapes, damaged bridges) are valid as long as the track holds up the train.
import { Material, Pt, Rod, SupportPt, Train, Terrain, flat, isTrack, key, length, trackY } from './model';
import { G, axles, deckRod, limits, section, trainLength } from './solver';

/** The track is lost once one of its joints has moved this far from where it was built, m. */
export const SAG_MAX = 1;
/** How far a rod end can travel on a roller bearing before it falls off, m. */
export const ROLLER_PLAY = 0.1;
const FRICTION = 5e3;          // weak horizontal grip of a roller bearing, N/m
const IMPERFECTION = 0.002;    // small sideways load, so nothing stays balanced on a knife edge

export interface Broken { rod: Rod; mode: 'buckled' | 'torn'; force: number }

export class Crossing {
  alive: Rod[];
  broken: Broken[] = [];
  forces = new Map<Rod, number>();        // N, tension positive
  peak = new Map<Rod, number>();          // highest utilisation so far
  peakTension = new Map<Rod, boolean>();  // was that peak in tension?
  released = new Set<string>();           // rollers that have been slid off
  private moved = new Map<string, Pt>();  // joint displacements, kept from step to step
  front = 0;

  constructor(rods: Rod[], private supports: SupportPt[], private m: Material, readonly span: number, readonly train: Train, readonly terrain: Terrain = flat(span)) {
    this.alive = rods.slice();
  }

  /** Current position of a joint. */
  at(p: Pt): Pt { const d = this.moved.get(key(p)); return d ? { x: p.x + d.x, y: p.y + d.y } : p; }

  /** Height of the rail at x, following the bent track. */
  rail(x: number): number {
    if (x < 0 || x > this.span) return trackY(this.terrain, x);
    const e = deckRod(this.alive, x, this.terrain);
    if (e < 0) return trackY(this.terrain, x);
    const r = this.alive[e], s = (x - r.a.x) / (r.b.x - r.a.x);
    return this.at(r.a).y * (1 - s) + this.at(r.b).y * s;
  }

  get done() { return this.front >= this.span + trainLength(); }

  /** Put the front of the train at `front` and find where the bridge comes to rest. */
  step(front: number): 'ok' | 'fall' {
    this.front = front;
    for (;;) {
      const loaded = axles(this.train).map(a => ({ x: front - a.offset, load: a.load })).filter(a => a.x >= 0 && a.x <= this.span);
      if (loaded.some(a => deckRod(this.alive, a.x, this.terrain) < 0)) return 'fall';
      if (!this.settle(loaded)) return 'fall';

      let slid = false;
      for (const s of this.supports) {
        if (s.type !== 'roller' || this.released.has(key(s))) continue;
        const dx = this.at(s).x - s.x;
        if (Math.abs(dx) > ROLLER_PLAY) { this.released.add(key(s)); slid = true; }
      }
      if (slid) continue;

      let worst: Rod | null = null, worstU = 1;
      for (const r of this.alive) {
        const N = this.forces.get(r)!, lim = limits(this.m, length(r));
        const u = N >= 0 ? N / lim.tension : -N / lim.compression;
        if (u >= (this.peak.get(r) ?? 0)) { this.peak.set(r, u); this.peakTension.set(r, N >= 0); }
        if (u >= worstU) { worst = r; worstU = u; }
      }
      if (!worst) return 'ok';
      // Break the most overloaded rod only, then let the rest of the bridge take up its share.
      const N = this.forces.get(worst)!;
      this.broken.push({ rod: worst, mode: N > 0 ? 'torn' : 'buckled', force: N });
      this.alive = this.alive.filter(r => r !== worst);
    }
  }

  /** Minimise the potential energy (damped Newton). False when the track drops away. */
  private settle(loaded: { x: number; load: number }[]): boolean {
    const index = new Map<string, number>(), nodes: Pt[] = [];
    const node = (p: Pt) => {
      let n = index.get(key(p));
      if (n === undefined) { n = nodes.length; index.set(key(p), n); nodes.push(p); }
      return n;
    };
    const { A } = section(this.m);
    const bars = this.alive.map(r => ({ r, i: node(r.a), j: node(r.b), L: length(r), k: this.m.E * 1e9 * A / length(r), track: isTrack(this.terrain, r) }));
    const N = 2 * nodes.length;
    const f = new Float64Array(N), grip = new Float64Array(N), fixed = new Uint8Array(N);
    for (const b of bars) {
      const w = this.m.rho * A * b.L * G / 2;
      f[2 * b.i + 1] -= w; f[2 * b.j + 1] -= w;
    }
    for (const a of loaded) {
      const r = this.alive[deckRod(this.alive, a.x, this.terrain)], s = (a.x - r.a.x) / (r.b.x - r.a.x);
      f[2 * node(r.a) + 1] -= a.load * (1 - s); f[2 * node(r.b) + 1] -= a.load * s;
    }
    for (let n = 0; n < nodes.length; n++) f[2 * n] += IMPERFECTION * Math.abs(f[2 * n + 1]);
    for (const s of this.supports) {
      const n = index.get(key(s));
      if (n === undefined || this.released.has(key(s))) continue;
      fixed[2 * n + 1] = 1;
      if (s.type === 'fixed') fixed[2 * n] = 1; else grip[2 * n] = FRICTION;
    }
    const free: number[] = [];
    for (let d = 0; d < N; d++) if (!fixed[d]) free.push(d);
    const col = new Int32Array(N).fill(-1);
    free.forEach((d, k) => (col[d] = k));

    let u = new Float64Array(N);
    nodes.forEach((p, n) => { const d = this.moved.get(key(p)); if (d) { u[2 * n] = d.x; u[2 * n + 1] = d.y; } });
    for (let d = 0; d < N; d++) if (fixed[d]) u[d] = 0;

    /** Energy and out-of-balance force at displacements v. */
    const evaluate = (v: Float64Array) => {
      let energy = 0;
      const grad = new Float64Array(N);
      for (let d = 0; d < N; d++) { energy += grip[d] * v[d] * v[d] / 2 - f[d] * v[d]; grad[d] = grip[d] * v[d] - f[d]; }
      const state = bars.map(b => {
        const dx = b.r.b.x + v[2 * b.j] - b.r.a.x - v[2 * b.i], dy = b.r.b.y + v[2 * b.j + 1] - b.r.a.y - v[2 * b.i + 1];
        const l = Math.hypot(dx, dy) || 1e-9, c = dx / l, s = dy / l, T = b.k * (l - b.L);
        energy += T * (l - b.L) / 2;
        grad[2 * b.i] -= T * c; grad[2 * b.i + 1] -= T * s; grad[2 * b.j] += T * c; grad[2 * b.j + 1] += T * s;
        return { c, s, l, T };
      });
      let residual = 0;
      for (const d of free) residual = Math.max(residual, Math.abs(grad[d]));
      return { energy, grad, state, residual };
    };
    const dropped = () => bars.some(b => b.track && [b.i, b.j].some(n => Math.hypot(u[2 * n], u[2 * n + 1]) > SAG_MAX));
    const save = () => nodes.forEach((p, n) => this.moved.set(key(p), { x: u[2 * n], y: u[2 * n + 1] }));

    let now = evaluate(u), mu = 10;
    const n = free.length;
    for (let it = 0; it < 600 && now.residual > 20; it++) {
      const K = new Float64Array(n * n);
      bars.forEach((b, e) => {
        const { c, s, l, T } = now.state[e], t = Math.max(T, 0) / l;     // tension stiffens, like a taut cable
        const block = [[b.k * c * c + t * s * s, (b.k - t) * c * s], [(b.k - t) * c * s, b.k * s * s + t * c * c]];
        const dofs = [2 * b.i, 2 * b.i + 1, 2 * b.j, 2 * b.j + 1];
        for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) {
          const P = col[dofs[p]], Q = col[dofs[q]];
          if (P >= 0 && Q >= 0) K[P * n + Q] += ((p < 2) === (q < 2) ? 1 : -1) * block[p % 2][q % 2];
        }
      });
      free.forEach((d, k) => (K[k * n + k] += grip[d] + mu));
      const dx = cholesky(K, free.map(d => -now.grad[d]));
      let biggest = 0;
      if (dx) for (const v of dx) biggest = Math.max(biggest, Math.abs(v));
      const scale = Math.min(1, 0.25 / (biggest || 1));                   // no wild jumps
      const trial = u.slice();
      if (dx) free.forEach((d, k) => (trial[d] += dx[k] * scale));
      const next = dx ? evaluate(trial) : null;
      if (next && next.energy <= now.energy + 1e-7) { u = trial; now = next; mu = Math.max(mu / 6, 1e-2); }
      else mu = Math.min(mu * 8, 1e12);
      if (dropped()) { save(); return false; }
    }
    save();
    bars.forEach((b, e) => this.forces.set(b.r, now.state[e].T));
    return now.residual < 2000;
  }
}

/** Solve A x = b for a symmetric positive definite A (overwritten). Null if it is not. */
function cholesky(A: Float64Array, b: number[]): number[] | null {
  const n = b.length;
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    if (!(d > 0)) return null;
    const root = Math.sqrt(d);
    A[j * n + j] = root;
    for (let i = j + 1; i < n; i++) {
      let v = A[i * n + j];
      for (let k = 0; k < j; k++) v -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = v / root;
    }
  }
  const x = b.slice();
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= A[i * n + k] * x[k]; x[i] /= A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= A[k * n + i] * x[k]; x[i] /= A[i * n + i]; }
  return x;
}
