import { describe, expect, it } from 'vitest';
import { SMALL, TINY } from '../src/app/camera';
import { pairBoxes, pinned, seeThrough } from '../src/app/debugRender';
import { canvasSize, detail } from '../src/app/pairCanvas';
import { redToBlue } from '../src/app/pilotMarks';
import { PURSE_1, PURSE_2 } from '../src/app/purse';
import { nextMark } from '../src/app/raceHud';
import { outside, stoneTile } from '../src/app/surround';
import { drawWeather, hazeForTwo } from '../src/app/weatherLook';
import { testLevel } from '../src/core/level';
import { spellStart, WEATHER_KINDS } from '../src/core/weather';
import { newWorld } from '../src/core/world';
import { RACES } from '../src/level/races';
import { T } from './helpers';

describe('the display for two over a copter', () => {
  const w = newWorld(testLevel(), ['a', 'b'], T), map = pairBoxes(w).at(-2)!, [one, two] = w.copters, view = { x: 0, y: 0, w: 2880, h: 1620, z: 1 / 3 };
  const at = (c: typeof one, x: number, y: number) => { c!.x = x * 3; c!.y = y * 3; };
  it('is see-through where either copter is behind it, solid when they are clear, and changes without a jump', () => {
    at(one, 480, 400); at(two, 200, 400); expect(seeThrough(w, view, map)).toBe(1);
    at(one, 480, 70); expect(seeThrough(w, view, map)).toBeLessThan(0.5);
    at(one, 480, 400); at(two, 480, 70); expect(seeThrough(w, view, map)).toBeLessThan(0.5);
    let last = seeThrough(w, view, map); for (let y = 70; y < 400; y++) { at(two, 480, y); const now = seeThrough(w, view, map); expect(Math.abs(now - last)).toBeLessThan(0.03); last = now; }
    expect(last).toBe(1);
  });
});

const third = { x: 0, y: 0, w: 2880, h: 1620, z: 1 / 3 };

/** A canvas stand-in that keeps the scale and records where things land on screen when the view is shown at size z. */
function screen(z: number) {
  const at: { x: number; y: number; k: number }[] = []; let m = { k: z, x: 0, y: 0 }; const old: typeof m[] = [];
  const g = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, imageSmoothingEnabled: false,
    save() { old.push(m); }, restore() { m = old.pop()!; },
    translate(x: number, y: number) { m = { ...m, x: m.x + x * m.k, y: m.y + y * m.k }; }, scale(k: number) { m = { ...m, k: m.k * k }; },
    fillRect(x: number, y: number) { at.push({ x: m.x + x * m.k, y: m.y + y * m.k, k: m.k }); },
    beginPath() {}, moveTo(x: number, y: number) { at.push({ x: m.x + x * m.k, y: m.y + y * m.k, k: m.k }); }, lineTo() {}, arc() {}, ellipse() {}, rect() {}, stroke() {}, fill() {}, drawImage() {}, createLinearGradient: () => ({ addColorStop() {} }),
  };
  return { g: g as unknown as CanvasRenderingContext2D, at };
}

describe('the picture for two pilots', () => {
  it('a sign or mark in the world keeps its size on screen, at its own place, however small the view', () => {
    const { g, at } = screen(third.z);
    pinned(g, third, 1500, 900, (x, y) => g.fillRect(x, y, 10, 10));
    expect(at[0]!.k).toBeCloseTo(1, 9);
    expect(at[0]!.x).toBeCloseTo(500, 6); expect(at[0]!.y).toBeCloseTo(300, 6);
  });
  it('the canvas always holds the whole view, and does not change size to and fro', () => {
    let size = 0, s = 1, changes = 0;
    for (let i = 0; i <= 2000; i++) {
      const z = 0.575 + Math.cos(i / 159) * 0.425, before = size;
      s = detail(s, z); size = canvasSize(size, s / z);
      expect(size).toBeGreaterThanOrEqual(s / z - 1e-6); expect(size).toBeLessThanOrEqual(3.5);
      if (size !== before) changes++;
    }
    expect(changes).toBeLessThan(28); // two rounds from full size to the tallest level's smallest and back
    expect(detail(SMALL, 0.52)).toBe(SMALL); expect(detail(1, 0.52)).toBe(1);
    expect(detail(SMALL, 0.26)).toBe(SMALL); expect(detail(TINY, 0.26)).toBe(TINY); expect(detail(TINY, 0.3)).toBe(SMALL); expect(detail(SMALL, 0.2)).toBe(TINY);
  });
  it('is drawn with a canvas pixel or more for each pixel of a 1920 px wide screen, at every size', () => {
    for (let z = 0.15; z <= 1; z += 0.001) for (const now of [1, SMALL, TINY]) expect(detail(now, z) / z, String(z)).toBeGreaterThanOrEqual(z > 0.5 ? 1 : z > 0.25 ? 1.2 : 1.8);
  });
  it('makes red cloth blue and leaves wood and skin alone', () => {
    const px = new Uint8ClampedArray([200, 30, 28, 255, 150, 96, 60, 255, 240, 180, 140, 255]);
    redToBlue(px);
    expect(px[2]!).toBeGreaterThan(px[0]! * 3);
    expect([...px.slice(4)]).toEqual([150, 96, 60, 255, 240, 180, 140, 255]);
  });
  it('rock covers all of the picture beyond the level, and nothing of the level', () => {
    const level = testLevel({ width: 960, height: 600, solids: [{ x: 0, y: 0, w: 960, h: 20 }] }), view = { x: -960, y: -510, w: 2880, h: 1620, z: 1 / 3 }, parts = outside(level, view);
    const covered = (x: number, y: number) => parts.filter(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h).length;
    for (let x = view.x + 5; x < view.x + view.w; x += 40) for (let y = view.y + 5; y < view.y + view.h; y += 40)
      expect(covered(x, y), `${x} ${y}`).toBe(x >= 0 && x < 960 && y >= 0 && y < 600 ? 0 : 1);
  });
  it('the sky goes on over a level open at its top', () =>
    expect(outside(testLevel({ width: 2880, height: 600, solids: [{ x: 0, y: 560, w: 960, h: 40 }] }), { x: 0, y: -100, w: 2880, h: 700 })).toEqual([]));
  it('the rock tile repeats without a seam', () => {
    const px = stoneTile([[20, 20, 20], [90, 90, 90]]), n = Math.sqrt(px.length / 4), v = (x: number, y: number) => px[((y % n) * n + x % n) * 4]!;
    const step = (dx: number) => { let d = 0; for (let y = 0; y < n; y++) d += Math.abs(v(dx, y) - v(dx + 1, y)); return d / n; };
    let most = 0; for (let x = 0; x < n - 1; x++) most = Math.max(most, step(x));
    expect(step(n - 1)).toBeLessThanOrEqual(most);
  });
  it('the second pilot has a purse of their own', () => expect(PURSE_2).not.toBe(PURSE_1));
  it('the arrow to the next gate stays inside the screen', () => {
    const w = newWorld(RACES[0]!, ['hero-b', 'heroine-c'], T), gate = RACES[0]!.race!.gates[0]!;
    const off = nextMark(w, w.copters[0]!, { ...third, x: gate.x + 500 })!;
    expect(off).toMatchObject({ x: 30, dir: -1 });
    expect(nextMark(w, w.copters[0]!, { ...third, x: gate.x + gate.w / 2 - 1440 })).toBeNull();
  });
  it.each(WEATHER_KINDS.filter(k => k !== 'sandstorm').map(k => [k]))('%s falls at screen size: no more of it in a small view', kind => { // the sand haze needs a real canvas
    const lv = testLevel({ width: 2880, height: 1620, solids: [{ x: 0, y: 1580, w: 2880, h: 40 }], weather: { kind, start: 10 } }), w = newWorld(lv, ['hero-b', 'heroine-c'], T);
    w.t = spellStart(lv, T) + 1;
    const n = (z: number) => { const s = screen(z); drawWeather(s.g, w, { x: 0, y: 0, w: 960 / z, h: 540 / z, z }, w.copters[0], w.copters[1]); return s.at; };
    const full = n(1), small = n(1 / 3);
    expect(small.length).toBeLessThan(full.length * 1.3);
    for (const p of small) expect(p.k).toBeCloseTo(1, 6);
  });
  it('sand haze: every spot once, none by either copter, full far from both', () => {
    const fills: { x: number; y: number; w: number; h: number; a: number }[] = [], g = { globalAlpha: 1, fillStyle: '', fillRect(x: number, y: number, w: number, h: number) { fills.push({ x, y, w, h, a: this.globalAlpha }); } };
    const w = newWorld(testLevel({ width: 2880, height: 1620 }), ['hero-b', 'heroine-c'], T);
    Object.assign(w.copters[0]!, { x: 600, y: 400 }); Object.assign(w.copters[1]!, { x: 2100, y: 1200 });
    hazeForTwo(g as unknown as CanvasRenderingContext2D, w.copters, third, third.z, 1);
    const at = (x: number, y: number) => fills.filter(f => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
    for (let x = 1; x < 960; x += 7) for (let y = 1; y < 540; y += 7) expect(at(x, y).length, `${x} ${y}`).toBeLessThanOrEqual(1);
    expect(at(200, 133)).toEqual([]); expect(at(700, 400)).toEqual([]);
    expect(at(900, 30)[0]!.a).toBeCloseTo(0.525, 2);
  });
});
