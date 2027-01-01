import { describe, expect, it, vi } from 'vitest';
import { IDLE, newCopter, stepCopter, type Copter } from '../src/core/copter';
import { facingOf } from '../src/app/look';
import { testLevel, type Level } from '../src/core/level';
import type { World } from '../src/core/world';
import { CaveLight, cutProfile, easeSight, EDGE, lampSight, see, seenOf, newSeen, SEEN_CELL, DARK, TORCH_SIGHT, topSpeed, CAVE_SHADE, swingLamp, type Lamp } from '../src/app/terrain/caveLight';
import { LEVELS } from '../src/level/levels';

const GLOW = LEVELS.find(l => l.name === 'Glow Cave')!;
import { newWorld } from '../src/core/world';
import { decode, MAX_TORCHES, snapshotOf } from '../src/net/protocol';
import { pair } from './pair';
import { T } from './helpers';
import { flyLevel, flyPair } from './autopilot';

const HALF = T.copter.w / 2, ROTOR = T.copter.drawn / 2;

/** Flat out to the right in still air, then leaning back and pedalling until it stops: how far it goes on (px). */
function stopping(v: number, load: number) {
  const open = testLevel({ width: 1e5, height: 1e5, solids: [] }), c = newCopter(0, 'x', { x: 5e4, y: 5e4 }, T);
  Object.assign(c, { vx: v, ang: T.maxTilt, load });
  for (let n = 0; c.vx > 0 && n < 5000; n++) { stepCopter(c, { ...IDLE, up: true, left: true }, open, T, []); c.vy = 0; c.y = 5e4; }
  return c.x - 5e4;
}
/** The fastest the copter goes with that load (px/s). */
function top(load: number) {
  const open = testLevel({ width: 1e5, height: 1e5, solids: [] }), c = newCopter(0, 'x', { x: 5e4, y: 5e4 }, T);
  c.load = load;
  for (let n = 0; n < 1200; n++) { stepCopter(c, { ...IDLE, up: true, right: true }, open, T, []); c.vy = 0; c.y = 5e4; }
  return c.vx;
}
/** Sight ahead from the copter's edge at that speed. */
const ahead = (v: number) => lampSight(v, T) - HALF;

describe('the lantern\'s reach against stopping distance (real physics)', () => {
  it('topSpeed is the copter\'s real top speed', () => expect(Math.abs(top(0) - topSpeed(T))).toBeLessThan(5));
  it(`slow, it sees well past where it can stop; flat out it cannot stop within sight; the copter always shows`, () => {
    for (const load of [0, T.weight.heavy, T.weight.heavy + T.weight.stone]) {
      const vt = top(load);
      const slow = 0.25 * vt; // a quarter of top speed: room to stop and a fifth of a second to react, with plenty to spare
      expect(ahead(slow), `load ${load}, slow`).toBeGreaterThan(1.3 * stopping(slow, load) + 0.2 * slow);
      expect(ahead(0.4 * vt), `load ${load}, 0.4 of top`).toBeGreaterThan(stopping(0.4 * vt, load));
      if (load === 0) expect(ahead(vt), 'flat out').toBeLessThan(stopping(vt, load));
    }
    expect(lampSight(topSpeed(T), T)).toBeGreaterThan(ROTOR + 30); // copter and rotor in the light
  });
  it('the speed where sight just equals stopping distance lies about half way to the top', () => {
    let v = 0;
    while (ahead(v) > stopping(v, 0)) v += 5;
    expect(v / topSpeed(T)).toBeGreaterThan(0.4);
    expect(v / topSpeed(T)).toBeLessThan(0.65);
  });
  it('eases: shrinks fairly quickly, grows back over about a second, never past where it is going', () => {
    let r = 300;
    for (let i = 0; i < 18; i++) r = easeSight(r, 190, 1 / 60);
    expect(r).toBeLessThan(190 + 0.2 * 110); // in 0.3 s it has shrunk most of the way
    let g = 190; const seen: number[] = [];
    for (let i = 0; i < 60; i++) { g = easeSight(g, 300, 1 / 60); seen.push(g); }
    expect(seen[29]!).toBeLessThan(300 - 0.15 * 110); // half a second: still growing
    expect(g).toBeGreaterThan(300 - 0.06 * 110); // a second: about there
    expect(seen.every((x, i) => x <= 300 && (i === 0 || x >= seen[i - 1]!))).toBe(true); // no overshoot, no flicker
  });
  it('the pool is clear to its sight, then steps of twilight (the middle shade among them), then the full dark', () => {
    const b = DARK.black, dark = (d: number) => b * (1 - cutProfile(d, b));
    expect(dark(0)).toBe(0);
    expect(dark(1 / EDGE - 0.01)).toBeLessThanOrEqual(0.35 + 1e-9);
    expect(dark(1 / EDGE + 0.02)).toBeCloseTo(CAVE_SHADE);
    expect(dark(1.01)).toBeCloseTo(b);
  });
});

describe('fair in the dark', () => {
  it('pilots who never fly faster than they can see to stop  deliver everyone, one or two of them', () => {
    let cap = 0;
    while (ahead(cap) > stopping(cap, 0)) cap += 5;
    const careful = (w: World) => { for (const c of w.copters) { const v = Math.hypot(c.vx, c.vy); if (v > cap) { c.vx *= cap / v; c.vy *= cap / v; } } };
    const one = flyLevel(GLOW, T, 600, 0, true, careful), two = flyPair(GLOW, T, 600, careful);
    expect([one.done, one.delivered, one.crashes]).toEqual([true, '7/7', []]);
    expect([two.done, two.delivered, two.crashes, two.drowned]).toEqual([true, 14, 0, 0]);
  }, 60_000);
});

/** A world in Glow Cave with one copter at (x, y), still. */
const world = (x: number, y: number, extra: Partial<World> = {}): World => {
  const c = newCopter(0, 'hero-b', { x, y }, T);
  return { level: GLOW, copters: [c], passengers: [], T, t: 0, ...extra } as unknown as World;
};

describe('torches and the other lights', () => {
  it('a lit torch is a lasting full pool; an unlit one only an ember until a lantern lights it', () => {
    const L = new CaveLight(), far = world(100, 300);
    L.update(far, 1 / 60);
    const lit = GLOW.torches!.filter(t => t.lit).length;
    expect(L.lights(far).filter(l => l.sight === TORCH_SIGHT && l.lift === 1)).toHaveLength(lit);
    const t = L.torches.find(x => !x.lit)!, near = world(t.x - 60, t.y - 60);
    L.update(near, 1 / 60);
    expect(L.lights(near).filter(l => l.sight === TORCH_SIGHT)).toHaveLength(lit + 1);
  });
  it('a waiting passenger shows faintly, with the pad under them', () => {
    const L = new CaveLight(), w = world(100, 300, { passengers: [{ state: 'waiting', x: 900, y: 1240 }, { state: 'riding', x: 50, y: 50 }] as never });
    L.update(w, 1 / 60);
    expect(L.lights(w).filter(l => l.x === 900)).toEqual([expect.objectContaining({ y: 1210, lift: 0.85 })]);
    expect(L.lights(w).some(l => l.x === 50 && l.lift < 1)).toBe(false);
  });
  it('the lantern\'s light follows the copter\'s speed', () => {
    const L = new CaveLight(), w = world(1000, 1000), c = w.copters[0]!;
    L.update(w, 1 / 60);
    const hover = L.lights(w)[0]!.sight;
    c.vx = topSpeed(T);
    for (let i = 0; i < 120; i++) L.update(w, 1 / 60);
    expect(hover).toBe(DARK.slow);
    expect(L.lights(w)[0]!.sight).toBeCloseTo(DARK.fast, 0);
  });
});

// 2026-12-31: a pilot who joined or reloaded mid-level saw torches dark that the other had lit
describe('torches online', () => {
  const dark = GLOW.torches!.findIndex(t => !t.lit);
  /** A host and a guest, each with its own picture, drawn every third tick. */
  const online = () => {
    const p = pair([GLOW]), hostView = new CaveLight(), views = { guest: new CaveLight() };
    return { ...p, hostView, views, run: (n: number) => { for (let i = 0; i < n; i++) { p.run(3); hostView.update(p.host.world, 0.05); views.guest.update(p.guest.world, 0.05); } } };
  };
  const over = (c: Copter, i: number) => Object.assign(c, { x: GLOW.torches![i]!.x, y: GLOW.torches![i]!.y - 70, vx: 0, vy: 0, dead: 0 });
  const isLit = (L: CaveLight) => L.torches.map(t => t.lit);
  it('one lit before the guest joined or reloaded burns for the guest too, and stays lit', () => {
    const o = online(); o.run(2); over(o.host.world.copters.find(c => c.id === 0)!, dark); o.run(1);
    expect(o.hostView.torches[dark]!.lit).toBe(true);
    o.views.guest = new CaveLight(); delete o.guest.world.lit; // its page reloaded: nothing lit but what the map lights
    over(o.host.world.copters.find(c => c.id === 0)!, 0); o.run(3);
    expect(isLit(o.views.guest)).toEqual(isLit(o.hostView)); expect(isLit(o.views.guest)[dark]).toBe(true);
  });
  it('what only the guest has lit stays lit for the guest, and changes nothing for the host', () => {
    const o = online(); o.run(2); o.views.guest.torches[dark]!.lit = true; o.run(5);
    expect(o.views.guest.torches[dark]!.lit).toBe(true); expect(o.host.world.lit).not.toContain(dark); expect(o.hostView.torches[dark]!.lit).toBe(false);
  });
  it('a level started again has only the map\'s torches lit', () => {
    const L = new CaveLight(), w = newWorld(GLOW, ['a'], T); L.update(w, 0.05); over(w.copters[0]!, dark); L.update(w, 0.05);
    expect(L.torches[dark]!.lit).toBe(true);
    const again = newWorld(GLOW, ['a'], T); L.update(again, 0.05);
    expect(isLit(L)).toEqual(GLOW.torches!.map(t => !!t.lit)); expect(again.lit).toEqual(GLOW.torches!.flatMap((t, i) => t.lit ? [i] : []));
  });
  it('a guest whose world is replaced (it joined again) gets the host\'s torches back in the same picture', () => {
    const o = online(); o.run(2); over(o.host.world.copters.find(c => c.id === 0)!, dark); o.run(1);
    const was = o.guest.world; (o.guest as unknown as { load(at: number): void }).load(0);
    expect(o.guest.world).not.toBe(was);
    o.views.guest.update(o.guest.world, 0); expect(o.views.guest.torches[dark]!.lit).toBe(false); // nothing heard yet
    over(o.host.world.copters.find(c => c.id === 0)!, 0); o.run(3);
    expect(isLit(o.views.guest)).toEqual(isLit(o.hostView)); expect(isLit(o.views.guest)[dark]).toBe(true);
  });
  it('is sent only where there are torches, and a bad list is left out without losing the message', () => {
    const w = newWorld(GLOW, ['a'], T), plain = newWorld(LEVELS[0]!, ['a'], T);
    new CaveLight().update(w, 0.05); new CaveLight().update(plain, 0.05);
    const s = snapshotOf(w, 0, 0, []); expect(s.lit).toEqual(GLOW.torches!.flatMap((t, i) => t.lit ? [i] : [])); expect('lit' in snapshotOf(plain, 0, 0, [])).toBe(false);
    const got = (lit: unknown) => { const m = decode({ t: 'snap', s: { ...structuredClone(s), lit } }); return m?.t === 'snap' ? m.s.lit : 'refused'; };
    expect(got([0, 2])).toEqual([0, 2]);
    for (const bad of ['x', null, {}, [-1], [1.5], [MAX_TORCHES], ['0'], Array(MAX_TORCHES + 1).fill(0)]) expect(got(bad), JSON.stringify(bad)).toBeUndefined();
    for (const l of LEVELS) expect(l.torches?.length ?? 0, l.name).toBeLessThanOrEqual(MAX_TORCHES);
  });
});

describe('the minimap in the caves', () => {
  it('remembers what light has shown, and nothing else', () => {
    const s = newSeen({ width: 400, height: 400 });
    see(s, 200, 200, 60);
    expect(s.count).toBeGreaterThan(0);
    expect(s.cells[Math.floor(200 / SEEN_CELL) * s.cols + Math.floor(200 / SEEN_CELL)]).toBe(1);
    expect(s.cells[0]).toBe(0);
    const before = s.count; see(s, 200, 200, 60); expect(s.count).toBe(before);
  });
  it('a copter\'s light, and lit torches, are seen as the game goes; faint glows are not', () => {
    const L = new CaveLight(), w = world(1000, 300); // far from the lit torches
    L.update(w, 1 / 60);
    const s = seenOf.get(w)!, at = (x: number, y: number) => s.cells[Math.floor(y / SEEN_CELL) * s.cols + Math.floor(x / SEEN_CELL)];
    expect(at(1000, 300)).toBe(1);
    expect(at(1000 + DARK.slow + 80, 300)).toBe(0);
    const t = GLOW.torches!.find(x => x.lit)!;
    expect(at(t.x, t.y - 44)).toBe(1);
  });
});

// a canvas stand-in: every context records its drawImage calls, anything else is a no-op
const ctxOf = (rec: { draws: unknown[][] }) => new Proxy({ drawImage: (...a: unknown[]) => rec.draws.push(a), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) } as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
vi.stubGlobal('document', { createElement: () => { const rec = { w: 0, h: 0, draws: [] as unknown[][] }; return { set width(v: number) { rec.w = v; }, get width() { return rec.w; }, set height(v: number) { rec.h = v; }, get height() { return rec.h; }, getContext: () => ctxOf(rec) }; } });
const view = { x: 600, y: 900, w: 960, h: 540 } as never;

describe('drawing the dark', () => {
  const masks = (g: { draws: unknown[][] }) => g.draws.filter(a => a.length === 5 && (a[3] as number) >= 960);
  it('covers the whole view in the caves, as one mask scaled up', () => {
    const L = new CaveLight(), w = world(1000, 1000), g = { draws: [] as unknown[][] };
    L.update(w, 1 / 60); L.drawDark(ctxOf(g) as never, w, view);
    expect(masks(g)).toHaveLength(1);
  });
  it('a slow machine gets a coarser, plainer dark, never none', () => {
    const L = new CaveLight(), w = world(1000, 1000), fine = { draws: [] as unknown[][] }, coarse = { draws: [] as unknown[][] };
    L.update(w, 1 / 60); L.drawDark(ctxOf(fine) as never, w, view);
    L.full = false; L.drawDark(ctxOf(coarse) as never, w, view);
    expect(masks(coarse)).toHaveLength(1);
    const cells = (g: { draws: unknown[][] }) => (masks(g)[0]![0] as { width: number }).width;
    expect(cells(coarse)).toBeLessThan(cells(fine));
  });
  it('other biomes stay as they are: no dark', () => {
    const L = new CaveLight(), plains: Level = { ...GLOW, biome: 'plains' }, w = world(1000, 1000, { level: plains }), g = { draws: [] as unknown[][] };
    L.drawDark(ctxOf(g) as never, w, view);
    expect(g.draws).toEqual([]);
  });
});

it('the lantern hangs at the nose, not the tail: it faces the way the copter is drawn, also while drifting backwards', () => {
  const at = (ang: number, vx: number, ground = false) => ({ ang, vx, ground }) as unknown as Copter;
  let look: 1 | -1 = 1;
  const l: Lamp = { face: 1, swing: 0, v: 0, sight: 300, vx: 0 };
  // braking hard to the right while still sliding left, skidding on the ground, drifting level
  for (const c of [at(-12, -300), at(12, -300), at(0, -200, true), at(0, -200), at(0, 10)]) {
    look = facingOf(c, look); swingLamp(l, c, 1 / 60, false);
    expect(l.face).toBe(look);
  }
});

// 2027-01-01: it leaned forward, into the wind, the faster the copter flew
it.each([1, -1])('the lantern hangs by gravity: left behind when its copter speeds up, on ahead when it brakes, straight again at rest (flying %i)', dir => {
  const l: Lamp = { face: 1, swing: 0, v: 0, sight: 300, vx: 0 }, c = { ang: 0, vx: 0, ground: false } as unknown as Copter;
  const ahead = () => -Math.sin(l.swing) * dir; // how far its foot is ahead of its hook
  const fly = (s: number, acc: number) => { for (let i = 0; i < s * 60; i++) { c.vx += acc * dir / 60; swingLamp(l, c, 1 / 60, false); } };
  fly(0.5, 600); expect(ahead()).toBeLessThan(-0.15);
  fly(4, 0); expect(ahead()).toBeLessThan(-0.03); expect(ahead()).toBeGreaterThan(-0.2); // steady: trails a little
  fly(0.4, -750); expect(ahead()).toBeGreaterThan(0.1);
  fly(5, 0); expect(Math.abs(l.swing)).toBeLessThan(0.02);
  c.vx = 450 * dir; swingLamp(l, c, 1 / 60, false); c.vx = -450 * dir; // knocked about: it never goes over the top
  for (let i = 0; i < 60; i++) { swingLamp(l, c, 1 / 60, false); expect(Math.abs(l.swing)).toBeLessThanOrEqual(1); }
});
