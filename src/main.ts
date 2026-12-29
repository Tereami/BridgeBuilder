import { DEFAULT_MATERIAL, Material, PRESETS, Pt, Rod, SupportPt, ROD_MAX, isTrack, key, length, overlaps, totalLength, trackY } from './model';
import { LEVELS, Level, terrain } from './levels';
import { G, SPEED, axles, deckGap, limits, utilisation } from './solver';
import { fits, rodEnd } from './reach';
import { Collapse } from './collapse';
import { Debris } from './debris';
import { Progress, STEP, award, noProgress, totalStars, unlocked, weightAt } from './stars';
import { hitsGround, piers } from './ground';
import { Broken, Crossing } from './sim';

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('view'), g = canvas.getContext('2d')!;

// Storage can be unavailable (private windows, some file:// setups), so every access is guarded.
const load = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem('bb.' + k) ?? 'null'); } catch { return null; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem('bb.' + k, JSON.stringify(v)); } catch { /* ignore */ } };

interface Design { rods: Rod[]; supports: SupportPt[]; span: number; weight: number }
let levelIndex = 0, level: Level = LEVELS[0];
let design: Design;
// Levels always use the standard steel tube; only the Sandbox has a material of its own.
let sandboxMaterial: Material = { ...DEFAULT_MATERIAL, ...load<Material>('material') };
let material: Material = DEFAULT_MATERIAL;
let tool: 'rod' | 'del' | 'sup' = 'rod';
let undoStack: string[] = [], redoStack: string[] = [];
let start: Pt | null = null, hover: Pt | null = null, end: Pt | null = null, mouse = { x: 0, y: 0 }, hoverRod = -1, pickedRod: Rod | null = null;
let note = '';
let showInfo = load<boolean>('info') !== false;    // data written on every rod; on until switched off
let dragging = false;                 // the current press started a new chain and may end as a drag

type Run =
  | { kind: 'train'; sim: Crossing }
  | { kind: 'fall'; sim: Collapse; broken: Broken[]; forces: Map<Rod, number> }   // forces just before the collapse
  | { kind: 'done'; sim: Crossing };
let run: Run | null = null;
let debris = new Debris(0, 0), frameTime = 0;     // pieces of failed rods, and seconds since the last frame

const fresh = (l: Level): Design => ({ rods: [], supports: l.supports.map(s => ({ ...s })), span: l.span, ...l.train });
// A level's train is set by the player's progress, never by the design, so undo or import cannot lighten it.
const progress: Progress = { ...noProgress(), ...load<Progress>('progress') };
const train = () => ({ weight: level.sandbox ? design.weight : weightAt(progress.steps[levelIndex] ?? 0) });
const tonnes = (weight: number) => `${(weight / G).toFixed(1)} t`;

/** Total in the panel title; in the level list, each level's stars and a lock on those not yet open. */
function showStars() {
  $<HTMLElement>('stars').textContent = `★ ${totalStars(progress)}`;
  [...$<HTMLSelectElement>('level').options].forEach((o, i) => {
    const n = progress.stars[i] ?? 0;
    o.disabled = !unlocked(progress, i);
    o.textContent = (o.disabled ? '🔒 ' : '') + LEVELS[i].name + (n ? ` ★${n}` : '');
  });
}

/** Is this rod (or, with a === b, this joint) in the ground? */
const land = () => terrain(level, design.span);
const buried = (a: Pt, b: Pt = a) => hitsGround(a, b, piers(design.supports, land(), design.span), land());
// Saved designs: the Sandbox and the later levels have their own keys, so older saves are not mixed up.
const storeKey = (i: number) => (LEVELS[i].sandbox ? 'sandbox' : i < 5 ? 'level' + i : 'stage' + i);

function setStatus(text: string, cls = '') { const s = $<HTMLDivElement>('status'); s.textContent = text; s.className = cls; }

function openLevel(i: number) {
  levelIndex = i; level = LEVELS[i];
  design = load<Design>(storeKey(i)) ?? (level.sandbox ? load<Design>('level5') : null) ?? fresh(level);
  if (!Number.isFinite(design.weight)) design.weight = level.train.weight;
  undoStack = []; redoStack = []; pickedRod = null; save('current', i);
  material = level.sandbox ? sandboxMaterial : DEFAULT_MATERIAL;
  stop(); syncInputs();
  $<HTMLParagraphElement>('hint').textContent = level.hint;
  setTool('rod');
}

function syncInputs() {
  for (const k of ['E', 'sy', 'rho', 'D', 't'] as const) $(k).value = String(material[k]);
  $('span').value = String(design.span);
  $('mass').value = (train().weight / G).toFixed(1);
  for (const id of ['preset', 'E', 'sy', 'rho', 'D', 't', 'mass', 'span']) $(id).disabled = !level.sandbox;
  const preset = Object.entries(PRESETS).find(([, p]) => p.E === material.E && p.sy === material.sy && p.rho === material.rho);
  $<HTMLSelectElement>('preset').value = preset?.[0] ?? 'Custom';
  $<HTMLButtonElement>('t-sup').disabled = !level.sandbox;
}

function setTool(t: typeof tool) {
  tool = t; start = null; end = null;
  for (const n of ['rod', 'del', 'sup']) $('t-' + n).classList.toggle('on', n === t);
}

function change(mutate: () => void) {
  stop();
  const before = JSON.stringify(design);
  mutate();
  if (JSON.stringify(design) === before) return;
  undoStack.push(before); redoStack = [];
  save(storeKey(levelIndex), design);
}

function travel(from: string[], to: string[]) {
  const s = from.pop();
  if (!s) return;
  endChain(); stop(); to.push(JSON.stringify(design)); design = JSON.parse(s);
  save(storeKey(levelIndex), design); syncInputs();
}

// ---------- view ----------
let scale = 30, ox = 0, oy = 0;
function fit() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  scale = Math.min(w / (design.span + 6), h / (level.yMax - level.yMin + 3));
  ox = (w - design.span * scale) / 2;
  oy = h / 2 + (level.yMax + level.yMin) / 2 * scale;
}
const sx = (x: number) => ox + x * scale, sy = (y: number) => oy - y * scale;

function line(x1: number, y1: number, x2: number, y2: number, color: string, width: number) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round';
  g.beginPath(); g.moveTo(sx(x1), sy(y1)); g.lineTo(sx(x2), sy(y2)); g.stroke();
}
function dot(x: number, y: number, r: number, color: string) { g.fillStyle = color; g.beginPath(); g.arc(sx(x), sy(y), r, 0, 7); g.fill(); }

function drawBroken(x: Broken, a: Pt, b: Pt) {
  const s = debris.shape(x.rod, x.mode, a, b, frameTime);
  if (s.mode === 'buckled') {
    g.strokeStyle = '#d71e1e'; g.lineWidth = 4; g.beginPath(); g.moveTo(sx(s.a.x), sy(s.a.y));
    g.quadraticCurveTo(sx(s.control.x), sy(s.control.y), sx(s.b.x), sy(s.b.y)); g.stroke();
  } else
    for (const [joint, tip] of s.pieces) line(joint.x, joint.y, tip.x, tip.y, x.mode === 'torn' ? '#0a50dc' : '#d71e1e', 4);
  return s;
}

// ---------- rod labels ----------
interface Label { a: Pt; b: Pt; lines: string[]; color: string }   // centred between a and b, written along them
let labels: Label[] = [];

/** Utilisation as text. A rod just under its limit must not be rounded up to 100%. */
const percent = (u: number) => (u >= 0.995 && u < 1 ? (Math.floor(u * 1000) / 10).toFixed(1) : (u * 100).toFixed(0)) + '%';

/** Percent of the limit in use: blue for tension, red for compression, grey up to a half. */
function useLabel(a: Pt, b: Pt, u: number, tension: boolean) {
  const color = Math.round(u * 100) <= 50 ? '#6b7280' : tension ? '#0a50dc' : '#c81414';
  labels.push({ a, b, lines: [percent(u)], color });
}

/** A buckled rod is labelled at the middle of its curve, a torn one on the half next to one end. */
function brokenLabel(x: Broken, s: ReturnType<typeof drawBroken>) {
  const lim = limits(material, length(x.rod)), tension = x.force >= 0;
  const u = Math.abs(x.force) / (tension ? lim.tension : lim.compression);
  if (s.mode === 'torn') { const [joint, tip] = s.pieces[0]; return useLabel(joint, tip, u, tension); }
  const mid = { x: (s.a.x + 2 * s.control.x + s.b.x) / 4, y: (s.a.y + 2 * s.control.y + s.b.y) / 4 };
  const half = { x: (s.b.x - s.a.x) / 2, y: (s.b.y - s.a.y) / 2 };
  useLabel({ x: mid.x - half.x, y: mid.y - half.y }, { x: mid.x + half.x, y: mid.y + half.y }, u, tension);
}

function limitsLabel(r: Rod) {
  const L = length(r), lim = limits(material, L), kN = (v: number) => (v / 1000).toFixed(v < 10000 ? 1 : 0);
  labels.push({ a: r.a, b: r.b, lines: [`L=${L.toFixed(2)} m`, `t.l.=${kN(lim.tension)} kN`, `c.l.=${kN(lim.compression)} kN`], color: '#1d2733' });
}

function drawLabels() {
  if (!showInfo) return;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (const { a, b, lines, color } of labels) {
    const dx = sx(b.x) - sx(a.x), dy = sy(b.y) - sy(a.y), room = Math.hypot(dx, dy);
    let angle = Math.atan2(dy, dx);
    if (angle > Math.PI / 2 - 0.01) angle -= Math.PI; else if (angle < -Math.PI / 2 - 0.01) angle += Math.PI;   // never upside down
    g.save(); g.translate((sx(a.x) + sx(b.x)) / 2, (sy(a.y) + sy(b.y)) / 2); g.rotate(angle);
    g.font = '11px system-ui';
    // Percentages sit on the rod. Longer texts go beside it, so the rod does not strike them through:
    // one line above if the rod is long enough, otherwise the length above and the limits below.
    let text = [lines.join(', ')];
    if (g.measureText(text[0]).width > room - 16) text = lines;
    const widest = Math.max(...text.map(t => g.measureText(t).width));
    const size = Math.max(8, Math.min(11, 11 * (room - 10) / widest));
    g.font = `${size}px system-ui`; g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 3; g.fillStyle = color;
    const beside = lines.length > 1;
    text.forEach((t, i) => {
      const y = !beside ? 0 : i === 0 ? -(size / 2 + 4) : (i - 0.5) * (size + 1) + 4;
      g.strokeText(t, 0, y); g.fillText(t, 0, y);
    });
    g.restore();
  }
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
}

/** Grey when idle, blue in tension, red in compression; stronger colour means closer to the limit. */
function loadColor(force: number, u: number) {
  const k = Math.min(1, u), mix = (to: number[]) => `rgb(${[150, 160, 172].map((c, i) => Math.round(c + (to[i] - c) * k)).join(',')})`;
  return force >= 0 ? mix([10, 80, 220]) : mix([215, 30, 30]);
}

function drawScene() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  g.fillStyle = '#dcecf7'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#7fb3d5'; g.fillRect(0, sy(level.yMin - 0.6), w, h);
  const t = land(), left = trackY(t, 0), right = trackY(t, design.span);
  g.fillStyle = '#8b7a62';
  g.fillRect(0, sy(left), sx(0), h); g.fillRect(sx(design.span), sy(right), w, h);
  for (const s of piers(design.supports, t, design.span))
    g.fillRect(sx(s.x) - 0.25 * scale, sy(s.y) + 0.45 * scale, 0.5 * scale, h);
  for (const z of t.zones) {
    const x = sx(z.x0), y = sy(Math.min(z.y1, level.yMax + 20)), wide = (z.x1 - z.x0) * scale, high = sy(Math.max(z.y0, level.yMin - 20)) - y;
    if (z.rock) { g.fillStyle = '#75654f'; g.fillRect(x, y, wide, high); continue; }
    g.fillStyle = 'rgba(230,126,34,.12)'; g.fillRect(x, y, wide, high);
    g.strokeStyle = '#d97706'; g.lineWidth = 1.5; g.setLineDash([8, 6]); g.strokeRect(x, y, wide, high); g.setLineDash([]);
    g.fillStyle = '#b45309'; g.font = '13px system-ui'; g.fillText('Keep clear', x + 6, y + 18);
  }
  line(-10, left, 0, left, '#333', 3); line(design.span, right, design.span + 10, right, '#333', 3);
  if (!run) {                                              // where the rails have to go
    g.setLineDash([3, 6]);
    for (let k = 1; k < t.track.length; k++) line(t.track[k - 1].x, t.track[k - 1].y, t.track[k].x, t.track[k].y, '#777', 1.5);
    g.setLineDash([]);
  }
}

function drawSupports() {
  for (const s of design.supports) {
    const x = sx(s.x), y = sy(s.y), r = Math.max(7, 0.35 * scale);
    g.fillStyle = '#1d2733'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - r, y + r); g.lineTo(x + r, y + r); g.fill();
    if (s.type === 'roller') for (const dx of [-0.55, 0.55]) { g.beginPath(); g.arc(x + dx * r, y + r * 1.3, r * 0.28, 0, 7); g.fill(); }
  }
}

function drawTrain(list: { x: number; y: number; car: number }[]) {
  const cars = new Map<number, { x: number; y: number }[]>();
  for (const a of list) { if (!cars.has(a.car)) cars.set(a.car, []); cars.get(a.car)!.push(a); }
  // Couplings: all of them during the crossing, only the unbroken ones once the train is falling.
  const joined = run?.kind === 'fall' ? run.sim.hitches
    : list.slice(1).flatMap((b, i) => list[i].car === b.car ? [] : [{ a: list[i], b }]);
  for (const { a, b } of joined) line(a.x, a.y + 0.55, b.x, b.y + 0.55, '#222', 3);
  for (const [car, ax] of cars) {
    const a = ax[0], b = ax[ax.length - 1], len = 3.5 * scale;
    g.save(); g.translate(sx((a.x + b.x) / 2), sy((a.y + b.y) / 2)); g.rotate(Math.atan2(b.y - a.y, a.x - b.x));
    g.fillStyle = car ? 'rgba(70,90,110,.85)' : 'rgba(160,45,35,.9)';
    g.fillRect(-len / 2, -0.95 * scale, len, 0.7 * scale);
    if (!car) g.fillRect(len / 2 - scale, -1.25 * scale, scale, 0.35 * scale);
    for (const offset of [1.5, 0.75, -0.75, -1.5]) { g.fillStyle = '#222'; g.beginPath(); g.arc(offset * scale, -0.18 * scale, 0.18 * scale, 0, 7); g.fill(); }
    g.restore();
  }
}

function draw() {
  fit(); drawScene(); labels = [];
  if (run?.kind === 'fall') {
    const { sim, broken } = run;
    const pos = (p: Pt) => sim.nodes.get(key(p))!;
    for (const b of broken) brokenLabel(b, drawBroken(b, pos(b.rod.a), pos(b.rod.b)));
    for (const l of sim.links) line(l.a.x, l.a.y, l.b.x, l.b.y, '#5b6673', 4);
    for (const p of sim.nodes.values()) dot(p.x, p.y, 4, '#1d2733');
    drawSupports(); drawTrain(sim.cars);
    for (const l of sim.links) { const N = run.forces.get(l.rod) ?? 0; useLabel(l.a, l.b, utilisation(material, l.rod, N), N >= 0); }
    drawLabels();
    return;
  }

  for (let x = 0; x <= design.span; x++) for (let y = level.yMin; y <= level.yMax; y++) if (!buried({ x, y })) dot(x, y, 1.6, '#8ba0b3');
  const crossing = run?.kind === 'train' || run?.kind === 'done' ? run.sim : null;
  const at = (p: Pt) => (crossing ? crossing.at(p) : p);          // bent shape during the test
  design.rods.forEach((r, i) => {
    const a = at(r.a), b = at(r.b);
    const failed = crossing?.broken.find(x => x.rod === r);
    if (failed) return brokenLabel(failed, drawBroken(failed, a, b));
    let color = !run && buried(r.a, r.b) ? '#d71e1e' : '#3d4a5a';
    if (run?.kind === 'train') { const N = crossing!.forces.get(r) ?? 0; color = loadColor(N, utilisation(material, r, N)); }
    if (run?.kind === 'done') color = `hsl(${120 * Math.max(0, 1 - (crossing!.peak.get(r) ?? 0))},75%,38%)`;
    if (i === hoverRod && tool === 'del') color = '#e67e22';
    if (r === pickedRod) line(a.x, a.y, b.x, b.y, '#ffd54a', 10);
    line(a.x, a.y, b.x, b.y, color, isTrack(land(), r) ? 5 : 4);
    if (!run) limitsLabel(r);
    else if (run.kind === 'train') { const N = crossing!.forces.get(r) ?? 0; useLabel(a, b, utilisation(material, r, N), N >= 0); }
    else useLabel(a, b, crossing!.peak.get(r) ?? 0, crossing!.peakTension.get(r) ?? true);
  });
  for (const r of design.rods) for (const p of [r.a, r.b]) dot(at(p).x, at(p).y, 4, '#1d2733');
  drawSupports();
  if (run?.kind === 'train') {
    const { sim } = run;
    drawTrain(axles(train()).map(a => ({ x: sim.front - a.offset, y: sim.rail(sim.front - a.offset), car: a.car })));
  }
  drawLabels();

  if (tool === 'rod' && start && !run) {
    const left = level.budget - totalLength(design.rods);
    // every grid point that a rod from here can reach
    for (let x = 0; x <= design.span; x++) for (let y = level.yMin; y <= level.yMax; y++)
      if (fits(start, { x, y }, left) && !buried(start, { x, y })) dot(x, y, 2.8, 'rgba(230,126,34,.75)');
    dot(start.x, start.y, 7, '#e67e22');
    if (end) {
      const r = { a: start, b: end }, L = length(r), lim = limits(material, L);
      const taken = design.rods.some(q => overlaps(q, r)), dirt = buried(start, end), color = taken || dirt ? '#d71e1e' : '#e67e22';
      g.setLineDash([6, 5]); line(start.x, start.y, end.x, end.y, color, 3); g.setLineDash([]);
      dot(end.x, end.y, 6, color);
      // Length the pointer asks for, which can be more than the rod is allowed to be.
      const asked = hover ? length({ a: start, b: hover }) : Math.hypot(mouse.x - start.x, mouse.y - start.y);
      const tooLong = asked > ROD_MAX + 1e-9, noBudget = !tooLong && asked > left + 1e-9;
      const text = tooLong ? `L=${asked.toFixed(1)} m – limit exceeded (max ${ROD_MAX} m)`
        : noBudget ? `L=${asked.toFixed(1)} m – only ${left.toFixed(1)} m of rod left`
        : dirt ? 'That would go into the ground'
        : taken ? 'A rod is already there'
        : `L=${L.toFixed(2)} m · tension ${(lim.tension / 1000).toFixed(0)} kN · compression ${(lim.compression / 1000).toFixed(0)} kN`;
      g.font = '13px system-ui'; const width = g.measureText(text).width;
      const x = Math.max(8, Math.min(sx(mouse.x) + 14, canvas.clientWidth - width - 8)), y = Math.max(20, sy(mouse.y) - 14);
      g.fillStyle = '#fff'; g.fillRect(x - 4, y - 14, width + 8, 20);
      g.fillStyle = tooLong || noBudget || taken || dirt ? '#d71e1e' : '#1d2733'; g.fillText(text, x, y);
    }
  }
  if (hover && !run && !start) dot(hover.x, hover.y, 5, 'rgba(230,126,34,.7)');
}

// ---------- simulation ----------
function stop() {
  run = null; note = '';
  $<HTMLDivElement>('win').hidden = true;
  $<HTMLButtonElement>('test').textContent = 'Run the train';
  if (design) setStatus(level.sandbox ? 'Sandbox: no length limit that matters. Build and test.' : 'Click to start a rod, then click again to add the next one. Right-click ends the chain. Right-click a joint to remove it.');
}

function runTest() {
  endChain(); pickedRod = null;
  $<HTMLButtonElement>('test').textContent = 'Stop';
  debris = new Debris(design.span, level.yMin - 2, land());
  const sim = new Crossing(design.rods, design.supports, material, design.span, train(), land());
  run = { kind: 'train', sim };
  setStatus('The train is crossing. Blue rods are in tension, red in compression.');
  if (sim.step(0) === 'fall') fall(sim, SPEED);
}

const describe = (b: Broken) =>
  `${b.mode === 'torn' ? 'A rod yielded in tension' : 'A rod buckled in compression'}: ${length(b.rod).toFixed(2)} m long, ${Math.abs(b.force / 1000).toFixed(0)} kN.`;

function fall(crossing: Crossing, speed: number) {
  const { alive, broken } = crossing;
  const sim = new Collapse(design.rods, alive, design.supports, material, design.span, train(), crossing.front, speed,
    level.yMin - 2, level.yMin - 0.6, p => crossing.at(p), crossing.terrain);
  run = { kind: 'fall', sim, broken, forces: crossing.forces };
  const gap = deckGap(design.rods, design.span, land());
  note = gap !== null ? `No track at ${gap} m. Down it goes!`
    : broken.length
    ? describe(broken[0]) + (broken.length > 1 ? ` ${broken.length - 1} more failed after it.` : '') + ' The track gave way.'
    : 'The track sagged too far to carry the train. Stiffen it with triangles, or hang it from fixed supports.';
  setStatus(note, 'fail');
}

/** Advance the train in small steps so that no failure position is skipped. */
function advance(dist: number) {
  if (run?.kind !== 'train') return;
  const { sim } = run;
  for (let todo = dist; todo > 1e-9; todo -= 0.1) {
    const before = sim.broken.length;
    if (sim.step(sim.front + Math.min(0.1, todo)) === 'fall') return fall(sim, SPEED);
    if (sim.broken.length > before) setStatus(`${describe(sim.broken[sim.broken.length - 1])} The bridge is still holding.`, 'fail');
    if (sim.done) {
      const lost = sim.broken.length;
      const worst = Math.max(0, ...sim.alive.map(r => sim.peak.get(r) ?? 0));
      run = { kind: 'done', sim };
      $<HTMLButtonElement>('test').textContent = 'Back to building';
      const damage = lost ? ` ${lost} rod${lost > 1 ? 's' : ''} failed on the way, but the train got across.` : '';
      setStatus(`The train is across!${damage} ${totalLength(design.rods).toFixed(1)} m of rod used. Colours show each surviving rod's peak (green is lightly loaded).`, 'win');
      // Any bridge may be tried, but only one within the level's rules passes it.
      const cheat = totalLength(design.rods) > level.budget + 1e-9 ? 'it uses more material than allowed'
        : design.rods.some(r => length(r) > ROD_MAX + 1e-9) ? `it has a rod longer than ${ROD_MAX} m`
        : design.rods.some(r => buried(r.a, r.b)) ? 'some rods go through the ground' : null;
      if (cheat) setStatus(`The train is across, but this does not pass the level: ${cheat}.`, 'fail');
      else congratulate(worst, damage);
      return;
    }
  }
}

function congratulate(worst: number, damage: string) {
  const next = LEVELS[levelIndex + 1];
  // The Sandbox lets the train be set freely, so it gives no stars.
  const earned = !level.sandbox && award(progress, levelIndex);
  if (earned) { save('progress', progress); showStars(); }
  const reward = level.sandbox ? ''
    : earned ? `You earned 1 star! Total stars: ${totalStars(progress)}.\n`
    : `You already have the star for this mass. Total stars: ${totalStars(progress)}.\n`;
  const heavier = $<HTMLButtonElement>('heavier');
  heavier.hidden = !!level.sandbox;
  heavier.textContent = `Increase mass to ${tonnes(train().weight * STEP)}`;
  $<HTMLElement>('win-text').textContent = reward + `${level.sandbox ? 'Your bridge' : level.name} carried the ${tonnes(train().weight)} train.${damage} `
    + `Rod used: ${totalLength(design.rods).toFixed(1)} m. Highest utilisation of the surviving rods: ${percent(worst)}.`
    + (next ? '' : ' Change the span or the train and try again.');
  const button = $<HTMLButtonElement>('next');
  button.hidden = !next;
  button.textContent = next?.sandbox ? 'Open the Sandbox' : 'Next level';
  $<HTMLDivElement>('win').hidden = false;
}

function inspector() {
  const r = hoverRod >= 0 ? design.rods[hoverRod] : pickedRod;
  const el = $<HTMLDivElement>('inspect');
  const i = r ? design.rods.indexOf(r) : -1;
  if (!r || i < 0) { el.textContent = 'Point at a rod to see its length, limits and force.'; return; }
  const L = length(r), lim = limits(material, L), kN = (v: number) => (v / 1000).toFixed(v < 10000 ? 1 : 0) + ' kN';
  let text = `Length ${L.toFixed(2)} m, slenderness ${lim.slenderness.toFixed(0)}\nTension limit ${kN(lim.tension)}\nCompression limit ${kN(lim.compression)}\n(${lim.euler ? 'elastic buckling, Euler' : 'inelastic buckling, Johnson'})`;
  if (run?.kind === 'train' && run.sim.alive.includes(r)) { const N = run.sim.forces.get(r) ?? 0; text += `\nForce now ${kN(Math.abs(N))} ${N >= 0 ? 'tension' : 'compression'}, ${percent(utilisation(material, r, N))}`; }
  if (run?.kind === 'done') text += run.sim.alive.includes(r) ? `\nPeak utilisation ${percent(run.sim.peak.get(r) ?? 0)}` : '\nThis rod failed';
  el.textContent = text;
}

// ---------- input ----------
function pointer(e: PointerEvent) {
  const box = canvas.getBoundingClientRect();
  const x = (e.clientX - box.left - ox) / scale, y = (oy - (e.clientY - box.top)) / scale;
  mouse = { x, y };
  const gx = Math.round(x), gy = Math.round(y);
  hover = gx >= 0 && gx <= design.span && gy >= level.yMin && gy <= level.yMax && Math.hypot(x - gx, y - gy) < 0.48 ? { x: gx, y: gy } : null;
  end = start && tool === 'rod' ? rodEnd(start, x, y, level.budget - totalLength(design.rods), { span: design.span, yMin: level.yMin, yMax: level.yMax }) : null;
  let best = Math.max(0.3, 8 / scale); hoverRod = -1;
  design.rods.forEach((r, i) => {
    const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y;
    const t = Math.max(0, Math.min(1, ((x - r.a.x) * dx + (y - r.a.y) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(x - r.a.x - t * dx, y - r.a.y - t * dy);
    if (d < best) { best = d; hoverRod = i; }
  });
}

function addRod(a: Pt, b: Pt): boolean {
  const rod: Rod = { a, b };
  const refuse = (why: string) => { setStatus(why, 'fail'); return false; };
  if (buried(a, b)) return refuse('Rods cannot go into or through the ground.');
  if (design.rods.some(r => overlaps(r, rod))) return refuse('That rod would lie on top of an existing one. Right-click to finish the chain.');
  if (length(rod) > ROD_MAX + 1e-9) return refuse(`A rod can be at most ${ROD_MAX} m long.`);
  if (totalLength(design.rods) + length(rod) > level.budget + 1e-9) return refuse('Not enough length left for that rod.');
  change(() => design.rods.push(rod));
  return true;
}

/** Build a rod and continue the chain from its far end. */
function chain(to: Pt) {
  if (start && addRod(start, to)) { start = to; end = null; }
}

const endChain = () => { start = null; end = null; dragging = false; };
const removeRod = (i: number) => { const r = design.rods[i]; change(() => (design.rods = design.rods.filter(q => q !== r))); hoverRod = -1; };

/** The joint under the pointer, if any. */
function jointAtPointer(): Pt | null {
  const reach = Math.max(0.35, 10 / scale);
  for (const r of design.rods) for (const p of [r.a, r.b]) if (Math.hypot(p.x - mouse.x, p.y - mouse.y) <= reach) return p;
  return null;
}

/** Right click ends a chain; otherwise it removes a joint with all its rods, or a single rod. */
function rightClick() {
  if (start) return endChain();
  const joint = jointAtPointer();
  if (joint) {
    change(() => (design.rods = design.rods.filter(r => key(r.a) !== key(joint) && key(r.b) !== key(joint))));
    hoverRod = -1; pickedRod = null;
  } else if (hoverRod >= 0) removeRod(hoverRod);
}

canvas.addEventListener('pointermove', pointer);
canvas.addEventListener('pointerleave', () => { end = null; hover = null; hoverRod = -1; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  pointer(e);
  if (hoverRod >= 0) pickedRod = design.rods[hoverRod];
  if (run?.kind === 'done') return stop();
  if (run) return;
  if (e.button === 2) return rightClick();
  if (e.button !== 0) return;
  if (tool === 'del') { if (hoverRod >= 0) removeRod(hoverRod); return; }
  if (tool === 'rod' && start) {                       // next click: build exactly what the preview shows
    if (hover && key(hover) === key(start)) endChain();  // clicking the start again also ends it (touch screens)
    else if (end) chain(end);
    return;
  }
  if (!hover) return;
  if (tool === 'sup') {
    const p = hover, old = design.supports.find(s => key(s) === key(p));
    const after = design.supports.filter(s => s !== old);
    if (!old) after.push({ ...p, type: 'fixed' });
    if (design.rods.some(r => hitsGround(r.a, r.b, piers(after, land(), design.span), land()))) return setStatus('A pier there would cut through your rods.', 'fail');
    change(() => {
      design.supports = design.supports.filter(s => s !== old);
      if (!old) design.supports.push({ ...p, type: 'fixed' });
      else if (old.type === 'fixed') design.supports.push({ ...p, type: 'roller' });
    });
  } else if (!buried(hover)) { start = hover; dragging = true; }
});
canvas.addEventListener('pointerup', e => {           // press on one point, drag, release on another
  pointer(e);
  if (tool === 'rod' && !run && dragging && end && e.button === 0) chain(end);
  dragging = false;
});

$('next').onclick = () => { $<HTMLSelectElement>('level').value = String(levelIndex + 1); openLevel(levelIndex + 1); };
$('new-game').onclick = () => {
  if (!confirm('Start a new game? All your bridges and stars will be erased.')) return;
  try { Object.keys(localStorage).filter(k => k.startsWith('bb.')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  location.reload();                    // everything else starts afresh with the page
};
$('heavier').onclick = () => {
  progress.steps[levelIndex] = (progress.steps[levelIndex] ?? 0) + 1;
  save('progress', progress);
  stop(); syncInputs();                 // back to building, with the same bridge
  setStatus(`The train now weighs ${tonnes(train().weight)}. Strengthen your bridge if it needs it, and run again.`);
};
$('close-win').onclick = () => { $<HTMLDivElement>('win').hidden = true; };
$('test').onclick = () => (run ? stop() : runTest());
$('t-rod').onclick = () => setTool('rod');
function setInfo(on: boolean) {
  showInfo = on; save('info', on);
  $('t-info').textContent = `Rods info: ${on ? 'on' : 'off'}`;
  $('t-info').classList.toggle('on', on);
}
$('t-info').onclick = () => setInfo(!showInfo);
setInfo(showInfo);
$('t-del').onclick = () => setTool('del');
$('t-sup').onclick = () => setTool('sup');
$('undo').onclick = () => travel(undoStack, redoStack);
$('redo').onclick = () => travel(redoStack, undoStack);
$('clear').onclick = () => { endChain(); change(() => (design = fresh(level))); };
window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); travel(undoStack, redoStack); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); travel(redoStack, undoStack); }
  else if (k === 'escape') { endChain(); stop(); }
  else if (k === 'r') setTool('rod');
  else if (k === 'd') setTool('del');
  else if (k === 'i') setInfo(!showInfo);
  else if (k === 's' && level.sandbox) setTool('sup');
});

for (const k of ['E', 'sy', 'rho', 'D', 't'] as const) $(k).onchange = () => {
  const v = Number($(k).value);
  if (Number.isFinite(v) && (v > 0 || (k === 'rho' && v === 0))) { stop(); material = { ...material, [k]: v }; material.t = Math.min(material.t, material.D / 2); sandboxMaterial = material; save('material', material); }
  syncInputs();
};
for (const k of ['mass', 'span'] as const) $(k).onchange = () => {
  const el = $(k), v = Math.max(Number(el.min), Math.min(Number(el.max), Number(el.value) || 0));
  change(() => {
    if (k === 'mass') design.weight = v * G;
    else {
      design.span = Math.round(v);
      design.rods = design.rods.filter(r => r.a.x <= design.span && r.b.x <= design.span);
      design.supports = [{ x: 0, y: 0, type: 'fixed' }, { x: design.span, y: 0, type: 'roller' }];
    }
  });
  syncInputs();
};
const presetSelect = $<HTMLSelectElement>('preset');
presetSelect.innerHTML = [...Object.keys(PRESETS), 'Custom'].map(n => `<option>${n}</option>`).join('');
presetSelect.onchange = () => { const p = PRESETS[presetSelect.value]; if (p) { stop(); material = sandboxMaterial = { ...material, ...p }; save('material', material); syncInputs(); } };

$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ level: levelIndex, design, material })], { type: 'application/json' }));
  a.download = 'my-bridge.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files?.[0];
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const pt = (p: Pt) => Number.isInteger(p?.x) && Number.isInteger(p?.y) && Math.abs(p.x) <= 60 && Math.abs(p.y) <= 20;
    const ok = Number.isInteger(d.level) && LEVELS[d.level] && Array.isArray(d.design.rods) && d.design.rods.length <= 500
      && d.design.rods.every((r: Rod) => pt(r.a) && pt(r.b) && key(r.a) !== key(r.b)) && d.design.supports.every(pt)
      && [d.design.span, d.design.weight ?? 0, ...['E', 'sy', 'rho', 'D', 't'].map(k => d.material[k])].every(num);
    if (!ok) throw new Error('bad file');
    const l = LEVELS[d.level];
    if (!unlocked(progress, d.level)) { $('file').value = ''; return setStatus(`That bridge is for ${l.name}, which is still locked.`, 'fail'); }
    if (l.sandbox) { sandboxMaterial = d.material; save('material', d.material); }
    // A level keeps its own supports and train; only the Sandbox takes them from the file.
    save(storeKey(d.level), l.sandbox ? d.design : { ...fresh(l), rods: d.design.rods });
    $<HTMLSelectElement>('level').value = String(d.level); openLevel(d.level);
  } catch { setStatus('That file is not a saved bridge.', 'fail'); }
  $('file').value = '';
};

const select = $<HTMLSelectElement>('level');
select.innerHTML = LEVELS.map((l, i) => `<option value="${i}">${l.name}</option>`).join('');
select.onchange = () => openLevel(Number(select.value));
showStars();

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (run?.kind === 'train') advance(SPEED * dt);
  else if (run?.kind === 'fall' && run.sim.time < 30) run.sim.step(Math.min(dt, 1 / 30));
  const used = totalLength(design.rods);
  $<HTMLElement>('used').textContent = level.sandbox ? `${used.toFixed(1)} m` : `${used.toFixed(1)} of ${level.budget} m`;
  $<HTMLProgressElement>('bar').value = used / level.budget;
  $<HTMLButtonElement>('undo').disabled = !undoStack.length;
  $<HTMLButtonElement>('redo').disabled = !redoStack.length;
  frameTime = dt;
  draw(); inspector();
  requestAnimationFrame(frame);
}

const saved = load<number>('current');
const first = saved !== null && LEVELS[saved] && unlocked(progress, saved) ? saved : 0;
select.value = String(first);
openLevel(first);
requestAnimationFrame(frame);
