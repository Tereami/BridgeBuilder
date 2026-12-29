import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL as m } from '../src/model';
import { rodEnd } from '../src/reach';
import { Collapse } from '../src/collapse';
import { pratt } from '../src/levels';

const area = { span: 16, yMin: -5, yMax: 5 };

describe('new rod preview', () => {
  it('stops a track rod at 6 m', () => expect(rodEnd({ x: 0, y: 0 }, 9, 0.2, 50, area)).toEqual({ x: 6, y: 0 }));
  it('never offers more than 6 m in any direction', () => {
    for (let x = 0; x <= 16; x++) for (let y = -5; y <= 5; y++) {
      const e = rodEnd({ x: 4, y: 0 }, x, y, 50, area);
      if (e) expect(Math.hypot(e.x - 4, e.y)).toBeLessThanOrEqual(6);
    }
  });
  it('stops at the length left', () => expect(rodEnd({ x: 4, y: 0 }, 4, 5, 2, area)).toEqual({ x: 4, y: 2 }));
});

describe('collapse', () => {
  it('settles without bouncing', () => {
    // A bridge held at one end only swings down, hits the bank and must come to rest.
    const rods = pratt(0, 16, 4, 3);
    const sim = new Collapse(rods, rods, [{ x: 0, y: 0, type: 'fixed' }], m, 16, { weight: 0.001 }, 0, 0, -7, -5.6);
    const speed = () => Math.max(...[...sim.nodes.values()].map(p => Math.hypot(p.x - p.px, p.y - p.py) * 60 * 20));
    for (let i = 0; i < 60 * 12; i++) sim.step(1 / 60);
    const stretch = Math.max(...sim.links.map(l => Math.abs(Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) - l.len) / l.len));
    console.log('speed after 12 s', speed().toFixed(2), 'stretch', stretch.toFixed(3));
    expect(speed()).toBeLessThan(0.5);
    expect(stretch).toBeLessThan(0.05);
  });
  it('drops an end that leaves its roller', () => {
    const rods = pratt(0, 16, 4, 3), broken = rods.filter(r => !(r.a.x === 0 && r.a.y === 0 && r.b.y === 3));
    const sim = new Collapse(rods, broken, [{ x: 0, y: 0, type: 'fixed' }, { x: 16, y: 0, type: 'roller' }], m, 16, { weight: 0.001 }, 0, 0, -7, -5.6);
    for (let i = 0; i < 60 * 12; i++) sim.step(1 / 60);
    const endNode = sim.nodes.get('16,0')!;
    console.log('roller end', endNode.x.toFixed(2), endNode.y.toFixed(2));
    expect(endNode.y).toBeLessThan(-1);
  });
  it('keeps the train moving while it falls', () => {
    // No bridge at all under a train that has just driven past the bank.
    const sim = new Collapse([], [], [], m, 16, { weight: 200 }, 4, 3, -7, -5.6);
    for (let i = 0; i < 30; i++) sim.step(1 / 60);
    const front = sim.cars[0];
    expect(front.x).toBeGreaterThan(4.5);
    expect(front.y).toBeLessThan(-0.3);
  });
  it('never flings the train out of the gorge', () => {
    const rods = pratt(0, 16, 4, 3), broken = rods.filter(r => !(r.a.x === 0 && r.a.y === 0 && r.b.y === 3));
    const sim = new Collapse(rods, broken, [{ x: 0, y: 0, type: 'fixed' }, { x: 16, y: 0, type: 'roller' }], { ...m, D: 70 }, 16, { weight: 240 }, 3.7, 3, -7, -5.6);
    for (let i = 0; i < 60 * 20; i++) {
      sim.step(1 / 60);
      for (const a of sim.cars) { expect(a.y).toBeLessThan(2); expect(a.x).toBeLessThan(20); }
    }
  });
  it('lets the train ride an intact track without losing speed', () => {
    const rods = pratt(0, 16, 4, 3);
    const sim = new Collapse(rods, rods, [{ x: 0, y: 0, type: 'fixed' }, { x: 16, y: 0, type: 'roller' }], m, 16, { weight: 100 }, 0, 3, -7, -5.6);
    for (let i = 0; i < 120; i++) sim.step(1 / 60);
    console.log('front axle', sim.cars[0].x.toFixed(2), sim.cars[0].y.toFixed(2));
    expect(sim.cars[0].x).toBeGreaterThan(5);
    expect(sim.cars[0].y).toBeGreaterThan(-0.6);
  });
});
