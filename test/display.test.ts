import { afterEach, describe, expect, it, vi } from 'vitest';
import { calmly, fewPixels, hudBoxes, hudSolid, mapSolid, pairBoxes, pairMap, soloMap, title } from '../src/app/debugRender';
import { begin } from '../src/app/gamepad';
import { DOT, mapScale, minimap, stationsOf } from '../src/app/minimap';
import { hintBox } from '../src/app/cards';
import { REST_HINT, REST_TREE_HINT } from '../src/app/hints';
import { LOOKS_LIKE_ROOM, NEEDS_HTTPS, type Screen } from '../src/app/menu';
import { inkCells, textWidth } from '../src/app/pixelFont';
import { raceLine } from '../src/app/raceHud';
import { toRoman } from '../src/app/roman';
import { seatsFor } from '../src/app/seats';
import { boards, CODE_BOX, hintOf, PAD_READY, TitleScene } from '../src/app/titleScene';
import { overlaps, type Rect } from '../src/core/geom';
import { testLevel, type Level } from '../src/core/level';
import { pteroAt } from '../src/core/ptero';
import { pilotStats } from '../src/core/stats';
import { canopy } from '../src/core/stone';
import type { Gear } from '../src/core/upgrades';
import { lapGate, passes } from '../src/core/race';
import { newWorld, PASSENGER_STATES, type Passenger } from '../src/core/world';
import page from '../index.html?raw';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { T } from './helpers';

const FULL = { x: 0, y: 0, w: 960, h: 540 };
const passenger = (p: Partial<Passenger> = {}): Passenger => ({ id: 0, from: 1, to: 2, weight: 'light', state: 'waiting', copter: null, x: 0, y: 0, vx: 0, vy: 0, air: 9, value: T.fare.start, back: 0, ...p });

describe('the map', () => {
  const SIZES = [['alone', (lv: Level) => soloMap(lv, false)], ['alone on a phone', (lv: Level) => soloMap(lv, true)], ['for two', pairMap]] as const;
  it.each(LEVELS.flatMap(lv => SIZES.map(s => [lv.name, ...s, lv] as const)))('%s, %s: every cave has its own number, whole, near its pad, well apart from the others and never under a waiting passenger', (_n, _s, box, lv) => {
    const { w: mw, h: mh, side } = box(lv), scale = mapScale(lv, mw, mh), W = lv.width * scale, H = lv.height * scale, plates = stationsOf(lv, scale, side > 0);
    expect(plates.map(p => p.text)).toEqual(lv.caves.map(c => toRoman(c.n)));
    const pads = lv.caves.map(c => ({ x: c.x * scale, y: c.floor * scale - DOT, w: c.w * scale, h: DOT }));
    plates.forEach((p, i) => {
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y + p.h).toBeLessThanOrEqual(H);
      expect(p.w).toBe(textWidth(p.text, p.px) + 2); expect(p.h).toBe(7 * p.px + 2); // the letters and their outline
      for (const o of plates.slice(i + 1)) expect(Math.max(o.x - p.x - p.w, p.x - o.x - o.w, o.y - p.y - p.h, p.y - o.y - o.h), `${p.text} ${o.text} apart`).toBeGreaterThanOrEqual(2);
      for (const pad of pads) expect(overlaps(p, pad), `${p.text} clear of the dots on the pads`).toBe(false);
      const c = lv.caves[i]!, my = c.floor * scale;
      if (side) { // beside the map: level with the pad, in the nearer column, wholly in its strip
        expect(p.x + p.w <= 0 ? p.x >= -side : p.x >= W && p.x + p.w <= W + side).toBe(true);
        const at = (c.x + c.w / 2) / lv.width; if (Math.abs(at - 0.5) > 1 / 6) expect(p.x < 0).toBe(at < 0.5); // in the middle: where there is room
        expect(Math.abs(p.y + p.h / 2 - my), p.text).toBeLessThanOrEqual(12);
        return;
      }
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + p.w).toBeLessThanOrEqual(W);
      const from = (k: typeof c) => Math.hypot(p.x + p.w / 2 - (k.x + k.w / 2) * scale, p.y + p.h / 2 - k.floor * scale);
      expect(from(c), p.text).toBeLessThan(18); expect(lv.caves.every(k => from(c) <= from(k)), `${p.text} belongs to its own pad`).toBe(true);
    });
  });
  it('on a picture shown with fewer pixels than it has, its numbers are large, and it takes no more room', () => {
    const at = (innerWidth: number, innerHeight: number, devicePixelRatio = 1) => fewPixels({ innerWidth, innerHeight, devicePixelRatio });
    expect([at(844, 390), at(1280, 500), at(960, 540), at(1920, 1080), at(844, 390, 3)]).toEqual([true, true, false, false, false]);
    for (const lv of LEVELS) { const { w, side } = soloMap(lv, true), s = mapScale(lv, w, 140); expect(stationsOf(lv, s, side > 0).every(p => p.px === 2), lv.name).toBe(true); expect(lv.width * s + 2 * side).toBeLessThanOrEqual(240); }
    expect(soloMap(RACES[0]!, true)).toEqual(soloMap(RACES[0]!, false));
  });
  it('two\'s map with its numbers stays between the pilots\' panels', () => {
    for (const lv of LEVELS) { const b = pairBoxes(newWorld(lv, ['a', 'b'], T)), map = b.at(-2)!; for (const r of b.slice(0, -2)) expect(overlaps(r, map), lv.name).toBe(false); }
  });
  it('a passenger is a dot where they are, in the colour of how they are; none for one aboard or gone, and no word of where to', () => {
    const lv = LEVELS[0]!, w = newWorld(lv, ['a'], T), c = lv.caves[0]!, at = (p: Partial<Passenger>) => { w.passengers = [passenger({ x: c.x + 100, y: c.floor, ...p })]; return minimap(w, 0, FULL, 240, 140).markers.filter(m => m.kind !== 'me' && m.kind !== 'stone'); };
    const s = mapScale(lv, 240, 140);
    expect(at({})).toEqual([{ kind: 'waiting', x: (c.x + 100) * s, y: c.floor * s - DOT / 2 }]);
    expect(at({ value: 0 })[0]!.kind).toBe('impatient');
    expect(at({ state: 'swimming' })[0]!.kind).toBe('swimming'); expect(at({ state: 'drowning' })[0]!.kind).toBe('swimming');
    for (const state of ['riding', 'hopIn', 'hopOut', 'leaving', 'thanking', 'entering'] as const) expect(at({ state, copter: 0 }), state).toEqual([]);
    for (const state of PASSENGER_STATES) for (const to of [2, 3]) expect(JSON.stringify(at({ state, copter: 0, to })), state).toBe(JSON.stringify(at({ state, copter: 0, to: 1 })));
  });
  it('the numbers stand whether or not anyone waits; a flooded cave keeps its own, marked so', () => {
    const w = newWorld(LEVELS[0]!, ['a'], T); w.passengers = [];
    expect(minimap(w, 0, FULL, 240, 140).stations.map(p => p.flooded)).toEqual(LEVELS[0]!.caves.map(() => false));
    const lv = LEVELS.find(l => l.name === 'The Chimney')!, c = lv.caves[0]!, late = newWorld({ ...lv, water: [{ x: 0, y: c.floor - 200, w: lv.width, h: 400 }] }, ['a'], T);
    const all = minimap(late, 0, FULL, 240, 140).stations;
    expect(all).toHaveLength(7); expect(all[0]!.flooded).toBe(true); expect(all.some(p => !p.flooded)).toBe(true);
  });
  it('a race course has rest pads, not stops', () => expect(minimap(newWorld(RACES[0]!, ['a'], T), 0, FULL, 240, 140).stations).toEqual([]));
});

describe('the map gives way to what is behind it', () => {
  const lv = testLevel({ width: 2880, height: 1620, tree: { x: 2700, y: 500 } }), bare = testLevel({ width: 2880, height: 1620 });
  const world = (level = bare) => { const w = newWorld(level, ['a', 'b'], T); w.passengers = []; w.stone = null; for (const c of w.copters) Object.assign(c, { x: 200, y: 1500 }); return w; };
  const VIEWS = [['alone', { x: 0, y: 0, w: 960, h: 540 }, false], ['for two', { x: 0, y: 0, w: 960, h: 540, z: 1 }, true], ['for two, tiny', { x: 0, y: 0, w: 4800, h: 2700, z: 1 / 5 }, true]] as const;
  it.each(VIEWS)('%s: solid with nothing there; a copter, tree, stone, fruit, passenger or cloud behind it shows through', (_n, v, two) => {
    const z = 'z' in v ? v.z : 1, w = world(), box = two ? pairBoxes(w).at(-2)! : hudBoxes(w, 0).at(-1)!, x = (box.x + box.w / 2) / z, y = (box.y + box.h / 2) / z;
    const solid = (set: (w: ReturnType<typeof world>) => void, clouds: Parameters<typeof mapSolid>[2] = []) => { const k = world(); k.copters.forEach(c => { c.x = 200 / z; c.y = 500 / z; }); set(k); return mapSolid(k, v, clouds, two); };
    expect(solid(() => {})).toBe(1);
    expect(solid(k => { k.copters[1]!.x = x; k.copters[1]!.y = y; })).toBeLessThanOrEqual(0.5);
    expect(solid(k => { k.fruit = { x, y } as never; })).toBeLessThanOrEqual(0.5);
    expect(solid(k => { k.stone = { x, y, gone: 0 } as never; })).toBeLessThanOrEqual(0.5);
    expect(solid(k => { k.stone = { x, y, gone: 1 } as never; })).toBe(1);
    expect(solid(k => { k.passengers = [passenger({ x, y })]; })).toBeLessThanOrEqual(0.5);
    expect(solid(() => {}, [{ x: box.x, y: box.y, w: 30, h: 30 }])).toBeLessThanOrEqual(0.5);
    expect(solid(k => { k.level = { ...k.level, tree: { x, y: y + 60 } }; })).toBeLessThanOrEqual(0.5);
  });
  it('bug: the map hid the pterodactyl, wings and all', () => {
    const k = world(testLevel({ width: 2880, height: 1620, ptero: { points: [{ x: 1400, y: 500 }, { x: 1401, y: 500 }], speed: 0 } })), bird = pteroAt(k.level.ptero!, k.t, T), box = hudBoxes(k, 0).at(-1)!;
    k.ptero = { out: 0 } as never; k.copters.forEach(c => { c.x = 0; c.y = 1500; });
    const from = (dx: number) => mapSolid(k, { ...FULL, x: bird.x - box.x + dx, y: bird.y - box.y - 40 }, [], false);
    expect([from(-20), from(90), from(200)]).toEqual([0.5, 0.5, 1]); // on it, only a wing on it, well beside it
    k.ptero = { out: 3 } as never; expect(from(-20)).toBe(1);
  });
  it.each(VIEWS)('%s: the backing of the text gives way to a copter and to people, and stays for a stone or a tree, which make it hard to read', (_n, v, two) => {
    const z = 'z' in v ? v.z : 1, crew = two ? [0, 1] : [0], box = (two ? pairBoxes : (w: ReturnType<typeof world>) => hudBoxes(w, 0))(world())[0]!, x = (box.x + 60) / z, y = (box.y + 12) / z;
    const solid = (set: (w: ReturnType<typeof world>) => void) => { const k = world(); k.copters.forEach(c => { c.x = 480 / z; c.y = 500 / z; }); set(k); return hudSolid(k, v, [], crew); };
    expect(solid(() => {})).toEqual(two ? [1, 1, 1] : [1, 1]);
    expect(solid(k => { k.copters[0]!.x = x; k.copters[0]!.y = y; })[1]).toBeLessThan(0.5);
    const seen = solid(k => { k.passengers = [passenger({ x, y: y + 30 })]; }); expect(seen[1]).toBe(0.5); expect(seen[0]).toBe(1); if (two) expect(seen[2]).toBe(1);
    expect(solid(k => { k.stone = { x, y, gone: 0 } as never; k.level = { ...k.level, tree: { x, y: y + 60 } }; })[1]).toBe(1);
  });
  it('the treetop in Vine Tunnels, at the right edge of the level, and not the map beside it', () => {
    const lv = LEVELS.find(l => l.name === 'Vine Tunnels')!, w = newWorld(lv, ['a'], T), t = lv.tree!; w.passengers = []; w.stone = null;
    Object.assign(w.copters[0]!, { x: t.x - 300, y: t.y - 60 });
    expect(mapSolid(w, { ...FULL, x: lv.width - 960, y: t.y - 270 }, [], false)).toBe(0.5);
    expect(mapSolid(w, { ...FULL, x: lv.width - 960, y: t.y - 480 }, [], false)).toBe(1);
  });
  it.each(LEVELS.filter(l => l.tree).map(l => [l.name, l] as const))('%s: wherever the canopy is behind the map, the map lets it through', (_n, lv) => {
    const w = newWorld(lv, ['a'], T), leaves = canopy(lv, T)!, map = hudBoxes(w, 0).at(-1)!; w.passengers = [];
    for (let x = 0; x <= lv.width - 960; x += 40) for (let y = 0; y <= lv.height - 540; y += 40) if (overlaps({ ...leaves, x: leaves.x - x, y: leaves.y - y }, map)) expect(mapSolid(w, { ...FULL, x, y }, [], false)).toBeLessThanOrEqual(0.5);
  });
  it('goes quickly, comes back slowly, and never blinks at what comes and goes', () => {
    let a = 1; for (let i = 0; i < 12; i++) a = calmly(a, 0.35, T.dt); expect(a).toBeLessThan(0.36);
    let steps = 0, low = 1, high = 0;
    for (let i = 0; i < 600; i++) { const b = calmly(a, Math.floor(i / 3) % 2 ? 1 : 0.35, T.dt); steps = Math.max(steps, Math.abs(b - a)); a = b; if (i > 60) { low = Math.min(low, a); high = Math.max(high, a); } }
    expect(steps).toBeLessThan(0.07); expect(high - low).toBeLessThan(0.08);
    for (let i = 0; i < 60; i++) a = calmly(a, 1, T.dt); expect(a).toBe(1);
    expect(calmly(0.5, 1, 0)).toBe(0.5);
  });
});

describe('the display in the game\'s own letters', () => {
  it.each(LEVELS.map(l => [l.name, l] as const))('%s: its line ends well before the map, with the most it can say', (_n, lv) => {
    const w = newWorld(lv, ['a', 'b'], T); w.delivered = 88;
    for (const drowned of [0, 99]) { w.stats.drowned = drowned; const [line, map] = [hudBoxes(w, 0)[0]!, hudBoxes(w, 0).at(-1)!]; expect(16 + textWidth(title(w), 2), title(w)).toBeLessThanOrEqual(map.x - 12); expect(line.w).toBeGreaterThanOrEqual(textWidth(title(w), 2)); }
  });
  it('the backing reaches past the nuggets, however many, and past the gear key\'s item', () => {
    for (const n of [0, 99_999]) for (const gear of [{}, { horn: 1 }] as Gear[]) {
      const w = newWorld(testLevel(), ['a', 'b'], T, [gear, gear]), end = 'horn' in gear ? 336 : 254 + textWidth(String(n), 2); for (const id of [0, 1]) pilotStats(w.stats, id).nuggets = n;
      const row = hudBoxes(w, 0)[1]!, [one, two] = pairBoxes(w) as [Rect, Rect]; for (const right of [row.x + row.w, one.x + one.w, two.x + two.w - 614]) expect(right).toBeGreaterThanOrEqual(end);
    }
  });
  it('nothing in the game is written in a system font', () => {
    const src = import.meta.glob<string>('../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });
    for (const [f, text] of Object.entries(src)) expect(/fillText|strokeText|\.font\s*=/.test(text), f).toBe(false);
  });
  it('two pilots\' rest hints leave room for each other, and have every letter', () => {
    for (const l of [REST_HINT, REST_TREE_HINT]) { expect(hintBox(l, 0, true).w).toBeLessThanOrEqual(460); for (const ch of l.join('')) expect(ch === '?' || JSON.stringify(inkCells(ch)) !== JSON.stringify(inkCells('?')), ch).toBe(true); }
  });
});

describe('the gate a racer is flying to', () => {
  it.each(RACES.map(l => [l.name, l.race!] as const))('%s: counted within the lap, one up with each gate, from 1 again in the next lap', (_n, race) => {
    const legs = 2 * (race.gates.length - 1);
    expect(lapGate(race, 0)).toBeNull(); expect(raceLine(race, { passed: 0 })).toBe(`Lap 1/${race.laps}  Start gate`);
    for (let lap = 1; lap <= race.laps; lap++) for (let n = 1; n <= legs; n++) expect(raceLine(race, { passed: (lap - 1) * legs + n })).toBe(`Lap ${lap}/${race.laps}  Gate ${n}/${legs}`);
    expect(lapGate(race, passes(race))).toEqual({ n: legs, of: legs });
    for (let k = 0; k <= passes(race); k++) expect(110 + textWidth(raceLine(race, { passed: k }), 2)).toBeLessThan(346); // in two racers' panels
  });
});

describe('the menu over the living level', () => {
  afterEach(() => vi.unstubAllGlobals());
  const LONG = 'The other player is there, but the networks do not let you connect.', seats = seatsFor([]);
  const SCREENS: [string, Screen, string][] = [
    ['title', { s: 'title', cursor: 1 }, ''], ['title, continue', { s: 'title', cursor: 0, resume: { level: 12, pilot: 'hero-c' } }, ''], ['start, furthest', { s: 'start', mode: 'solo', cursor: 1, reached: 21, last: 3 }, ''], ['title, a pad', { s: 'title', cursor: 0 }, PAD_READY], ['online', { s: 'online', cursor: 1 }, ''], ['online, no https', { s: 'online', cursor: 0, error: NEEDS_HTTPS }, ''], ['start', { s: 'start', mode: 'pair', cursor: 1, reached: 21 }, ''], ['start, new', { s: 'start', mode: 'solo', cursor: 0, reached: 0 }, ''], ['controls', { s: 'controls', cursor: 0 }, ''], ['sound', { s: 'sound', cursor: 1 }, 'Sound: 10   Music: 10'], ['course', { s: 'course', cursor: 1 }, 'No time here yet'],
    ['race', { s: 'race', course: 0, cursor: 2, error: NEEDS_HTTPS }, ''], ['race time', { s: 'race', course: 0, cursor: 0 }, 'Your best: 12:59.99'], ['pilot', { s: 'pilot', mode: 'host', cursor: 3, level: 34 }, ''], ['pair', { s: 'pair', seats, at: [0, 3], ready: [false, true], trying: true }, ''],
    ['host', { s: 'host', pilot: 'hero-b', code: 'WMWMWM', cursor: 0 }, ''], ['host, refused', { s: 'host', pilot: 'hero-b', code: 'WMWMWM', cursor: 1, shared: 'refused' }, ''], ['invited', { s: 'join', pilot: 'hero-b', error: null, invited: 'WMWMWM', connecting: 'WMWMWM' }, ''], ['join', { s: 'join', pilot: 'hero-b', error: null }, ''], ['joining', { s: 'join', pilot: 'hero-b', error: null, connecting: 'WMWMWM' }, ''], ['code', { s: 'code', mode: 'solo', error: LOOKS_LIKE_ROOM }, ''], ['pad', { s: 'pad', setup: begin() }, ''],
  ];
  it.each(SCREENS)('%s: every word lies on a solid board, drawn after the level', (_n, sc, note) => {
    vi.stubGlobal('Image', class { decode() { return new Promise(() => {}); } }); vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    const rects: { x: number; y: number; w: number; h: number; c: string }[] = [], own: Record<string, unknown> = { fillStyle: '' };
    const g: object = new Proxy(own, { get: (_, k) => k === 'fillRect' ? (x: number, y: number, w: number, h: number) => rects.push({ x, y, w, h, c: String(own.fillStyle) }) : k in own ? own[k as string] : () => {}, set: (_, k, v) => { own[k as string] = v; return true; } });
    const trouble = sc.s === 'host' || sc.s === 'join' ? LONG : '', message = ('error' in sc && sc.error) || trouble, all = boards(sc, message, hintOf(sc, note));
    new TitleScene(LEVELS[7]!, T).draw(g as CanvasRenderingContext2D, sc, 3, 1 / 60, note, trouble, new Set(), { text: 'WMWMWMWMW', from: 9, to: 9, on: true });
    const first = rects.findIndex(r => r.x === all[0]!.x && r.y === all[0]!.y && r.w === all[0]!.w);
    expect(first).toBeGreaterThan(-1);
    for (const b of all) { expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.w).toBeLessThanOrEqual(960); expect(rects.find(r => r.x === b.x && r.y === b.y && r.w === b.w && r.h === b.h)!.c).toMatch(/^#[0-9a-f]{6}$/); }
    for (let i = 0; i < all.length; i++) for (const o of all.slice(i + 1)) expect(overlaps(all[i]!, o)).toBe(false);
    const after = rects.slice(first); expect(after.length).toBeGreaterThan(200);
    for (const r of after) expect(all.some(b => r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h), JSON.stringify(r)).toBe(true);
  });
  it('the page\'s own code box and button lie on the ones drawn', () => {
    const cqw = (rule: string, what: string) => +new RegExp(`${rule}[^{]*\\{[^}]*\\b${what}: ([\\d.]+)cqw`).exec(page)![1]! * 9.6;
    expect(cqw('#join-box input, #join-box button', 'top')).toBeCloseTo(CODE_BOX.y, 1); expect(cqw('#join-box input, #join-box button', 'height')).toBeCloseTo(CODE_BOX.h, 1);
    expect(cqw('#join-box input \\{'.slice(0, -3), 'left')).toBeCloseTo(CODE_BOX.x, 1); expect(cqw('#join-box button \\{ left'.slice(0, -8), 'left')).toBeGreaterThan(0);
  });
});
