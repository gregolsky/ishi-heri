import { describe, expect, it } from 'vitest';
import { SMALL, TINY } from '../src/app/camera';
import { pairBoxes, pairPanels, pinned, seeThrough } from '../src/app/debugRender';
import { canvasSize, detail } from '../src/app/pairCanvas';
import { clothOf, FLAG, Flags, redToBlue } from '../src/app/pilotMarks';
import { PURSE_1, PURSE_2 } from '../src/app/purse';
import { nextMark } from '../src/app/raceHud';
import { outside, stoneTile } from '../src/app/surround';
import { drawWeather, hazeForTwo } from '../src/app/weatherLook';
import { overlaps, type Rect } from '../src/core/geom';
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

describe('two flags and the pilots\' panels', () => {
  const panels: Rect[] = [{ x: 10, y: 6, w: 328, h: 90 }, { x: 624, y: 6, w: 328, h: 90 }], up = FLAG.h + FLAG.pole + 2, H = 540, at = (id: number, x: number, y: number) => ({ id, x, y });
  const still = (a: [number, number], b: [number, number], p = panels) => new Flags().place([at(0, ...a), at(1, ...b)], p, H, 0);
  const clear = (f: ReturnType<typeof still>, name = '') => {
    const [one, two] = f.map(clothOf) as [Rect, Rect]; expect(overlaps(one, two), `${name} ${JSON.stringify(f)}`).toBe(false);
    for (const c of [one, two]) { for (const p of panels) expect(overlaps(c, p), `${name} ${JSON.stringify(f)}`).toBe(false); expect(c.y).toBeGreaterThanOrEqual(0); expect(c.y + c.h).toBeLessThanOrEqual(H); }
  };
  it('apart and below the panels, each stands at the top of its own pole', () => { for (const f of still([200, 300], [300, 300])) expect(f.top).toBe(f.y - up); });
  it('at the same place, just touching, side by side or nearly over one another, both can be read', () => {
    expect(still([480, 300], [480, 300]).map(f => f.top)).toEqual([300 - up + 26, 300 - up]);
    for (const dx of [0, 1, 12, 23, 24, 25, 30]) for (const dy of [0, 1, 12, 23, 24, 25, 40]) for (const s of [1, -1]) for (const t of [1, -1]) clear(still([480, 300], [480 + s * dx, 300 + t * dy]), `${s * dx},${t * dy}`);
  });
  it('close together at every edge of the screen too, and under a panel', () => {
    for (const x of [14, 200, 480, 700, 946]) for (const y of [-60, 0, 40, 100, 130, 400, 560]) for (const dx of [0, 12]) for (const dy of [0, 5, -5, 24]) clear(still([x, y], [Math.min(946, x + dx), y + dy]), `${x},${y} ${dx},${dy}`);
  });
  it('bug: at the start of every race pilot 1\'s stamina bar covered pilot 2\'s flag', () => {
    for (const lv of RACES) { const w = newWorld(lv, ['a', 'b'], T), foot = 90; w.t = 5; clear(new Flags().place([at(0, 174, 320), at(1, 174, foot)], pairPanels(w), H, 0), lv.name); }
  });
  it('nothing jumps as the copters fly past each other, along, across or under a panel', () => {
    const paths: ((k: number) => [number, number, number, number])[] = [k => [380 + k * 200, 300, 580 - k * 200, 300], k => [380 + k * 200, 300, 580 - k * 200, 310], k => [480, 200 + k * 200, 480, 400 - k * 200],
      k => [470, 200 + k * 200, 480, 400 - k * 200], k => [300 + k * 200, 70, 500 - k * 200, 90], k => [200, 300 - k * 260, 210, 40 + k * 260], k => [480 + Math.sin(k * 60) * 3, 300, 480, 300 + Math.cos(k * 47) * 3]];
    for (const [n, path] of paths.entries()) {
      const flags = new Flags(), steps = 120; let last: number[] | null = null, turns = 0, way = 0;
      for (let i = 0; i <= steps; i++) {
        const [ax, ay, bx, by] = path(i / steps), tops = flags.place([at(0, ax, ay), at(1, bx, by)], panels, H, 1 / 60).map(f => f.top);
        if (last) tops.forEach((t, j) => expect(Math.abs(t - last![j]!), `path ${n}, step ${i}`).toBeLessThanOrEqual(13));
        if (last) { const d = Math.sign(Math.round(tops[0]! - last[0]!)); if (d && way && d !== way) turns++; if (d) way = d; }
        last = tops;
      }
      if (n < 6) expect(turns, `path ${n} to and fro`).toBeLessThanOrEqual(3);
    }
  });
  it('hovering together with a little wobble, the same one stays below', () => {
    const flags = new Flags(); for (let i = 0; i < 300; i++) { const [a, b] = flags.place([at(0, 480 + Math.sin(i) * 4, 300 + Math.sin(i * 1.7) * 6), at(1, 480, 300)], panels, H, 1 / 60); expect(a!.top).toBeGreaterThan(b!.top); clear([a!, b!]); }
  });
  it('one alone, the other being down, keeps its own place', () => expect(new Flags().place([at(1, 480, 300)], panels, H, 0)[0]!.top).toBe(300 - up));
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
