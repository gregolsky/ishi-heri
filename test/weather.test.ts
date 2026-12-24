import { describe, expect, it } from 'vitest';
import { newCopter, stepCopter, type Copter } from '../src/core/copter';
import type { Events } from '../src/core/events';
import { testLevel, type Level } from '../src/core/level';
import { sheltered, spellStart, stepWeather, strikesOf, strikeNear, weatherAt, windNow, type WeatherSpec } from '../src/core/weather';
import { hostSystems } from '../src/core/game';
import { newWorld, stepWorld } from '../src/core/world';
import { FLIGHT_FIELDS } from '../src/net/protocol';
import { levelFromTiled, type TiledMap } from '../src/level/tiled';
import { weatherProblems } from '../src/level/validate';
import { input, T } from './helpers';

// a floor, an overhang over cave 1 (x 100..460, underside 600), cave 2 out in the open
const roof = { x: 60, y: 560, w: 440, h: 40 };
const wx = (kind: WeatherSpec['kind'], over: Partial<WeatherSpec> = {}): Level =>
  testLevel({ solids: [...testLevel().solids, roof], weather: { kind, start: 10, ...over } });
const W = T.weather, cycle = W.warn + W.spell + W.calm;
const at = (lv: Level, set: Partial<Copter>) => Object.assign(newCopter(0, 'hero-b', lv.start, T), { x: 1500, y: 500 }, set);
/** Runs the weather on a copter for `secs` from time t0 (no flight), returning it and the events. */
function weather(lv: Level, c: Copter, t0: number, secs: number, pedalling = false) {
  const ev: Events = [];
  for (let t = t0; t < t0 + secs; t += T.dt) stepWeather(c, lv, T, t, ev, pedalling);
  return { c, ev };
}

describe('weather spells: warning, weather, calm, a pure function of the clock', () => {
  const lv = wx('storm');
  it('calm before the start, then warning, full, calm, and again; the push turns round each spell', () => {
    expect(weatherAt(testLevel(), T, 50)).toBeNull();
    expect(weatherAt(lv, T, 5)!.phase).toBe('calm');
    expect(weatherAt(lv, T, 10 + W.warn / 2)).toMatchObject({ phase: 'warn', amount: 0.5, spell: 0 });
    expect(weatherAt(lv, T, 10 + W.warn + 1)).toMatchObject({ phase: 'full', amount: 1, dir: 1 });
    expect(weatherAt(lv, T, 10 + W.warn + W.spell + 1)!.phase).toBe('calm');
    expect(weatherAt(lv, T, 10 + cycle + W.warn + 1)).toMatchObject({ phase: 'full', spell: 1, dir: -1 });
    expect(spellStart(lv, T, 1)).toBe(10 + cycle + W.warn);
  });
  it('storms and sandstorms push sideways over the whole level only during a spell; the others do not push', () => {
    expect(windNow(lv, T, 5)).toBe(lv.wind);
    expect(windNow(lv, T, 10 + W.warn / 2)).toBe(lv.wind);
    const z = windNow(lv, T, spellStart(lv, T) + 1).at(-1)!;
    expect(z.area).toEqual({ x: 0, y: 0, w: lv.width, h: lv.height });
    expect(z.ax).toBeGreaterThanOrEqual(0.4 * W.gust); expect(z.ax).toBeLessThanOrEqual(W.gust); // gusts pulse
    expect(windNow(wx('sandstorm'), T, spellStart(lv, T, 1) + 1).at(-1)!.ax).toBe(-W.sand);
    expect(windNow(wx('ash'), T, spellStart(lv, T) + 1)).toEqual([]);
  });
  it('rock overhead is shelter', () => {
    expect(sheltered(lv, 200, 800)).toBe(true);
    expect(sheltered(lv, 1500, 800)).toBe(false);
  });
});

describe('weather effects, each kept off by shelter', () => {
  it('a downpour soaks a copter out in the open up to soakMax, not one under rock; it dries in the calm', () => {
    const lv = wx('downpour'), s = spellStart(lv, T);
    expect(weather(lv, at(lv, {}), s, W.spell - 1).c.soak).toBeCloseTo(W.soakMax);
    expect(weather(lv, at(lv, { x: 200, y: 800 }), s, 5).c.soak).toBe(0);
    expect(weather(lv, at(lv, { soak: 0.2 }), s + W.spell + 0.1, 5).c.soak).toBeCloseTo(0.2 - 5 * W.dry, 1);
  });
  it('soak weighs the copter down: it climbs slower', () => {
    const climb = (soak: number) => { const lv = testLevel(), c = Object.assign(newCopter(0, 'hero-b', { x: 1000, y: 600 }, T), { soak }); for (let i = 0; i < 60; i++) stepCopter(c, input({ up: true }), lv, T, []); return 600 - c.y; };
    expect(climb(0.2)).toBeLessThan(climb(0) * 0.9);
  });
  it('ice builds in flight in a blizzard, and sheds when landed', () => {
    const lv = wx('blizzard'), s = spellStart(lv, T);
    const iced = weather(lv, at(lv, {}), s, 4).c;
    expect(iced.soak).toBeCloseTo(4 * W.iceRate, 2);
    iced.ground = true;
    expect(weather(lv, iced, s + 4, 1).c.soak).toBeLessThan(iced.soak + 1e-9);
    expect(weather(lv, at(lv, { soak: 0.1, ground: true }), s, 1).c.soak).toBeCloseTo(0, 2);
  });
  // user, 2026-12-24: ash makes pedalling harder; a copter landed, floating or gliding waits it out
  it('ash burns stamina only while the pilot pedals out in the open, not landed, gliding, under rock or in the calm', () => {
    const lv = wx('ash'), s = spellStart(lv, T);
    expect(weather(lv, at(lv, {}), s, 2, true).c.stamina).toBeCloseTo(100 - 2 * W.ashBurn * T.stamina.tire, 0);
    expect(weather(lv, at(lv, { ground: true }), s, 2).c.stamina).toBe(100);
    expect(weather(lv, at(lv, {}), s, 2).c.stamina).toBe(100);
    expect(weather(lv, at(lv, { x: 200, y: 800 }), s, 2, true).c.stamina).toBe(100);
    expect(weather(lv, at(lv, {}), s - W.warn - 1, 2, true).c.stamina).toBe(100);
  });
  it('under rock ice sheds slowly, even in the air', () => {
    const lv = wx('blizzard');
    expect(weather(lv, at(lv, { x: 200, y: 800, soak: 0.2 }), spellStart(lv, T), 2).c.soak).toBeCloseTo(0.2 - 2 * W.shedShelter, 2);
  });
  it('a copter back after a crash is dry', () => {
    const c = at(testLevel(), { soak: 0.2, dead: T.dt / 2 });
    stepCopter(c, input(), testLevel(), T, []);
    expect(c).toMatchObject({ dead: 0, soak: 0 });
  });
  it('light weather (strength) is weaker', () => {
    const ice = wx('blizzard', { strength: 0.5 });
    expect(weather(ice, at(ice, {}), spellStart(ice, T), W.spell - 1).c.soak).toBeCloseTo(W.soakMax / 2);
    const lv = wx('ash', { strength: 0.5 });
    expect(weather(lv, at(lv, {}), spellStart(lv, T), 2, true).c.stamina).toBeCloseTo(100 - W.ashBurn * T.stamina.tire, 0);
  });
});

describe('lightning: warned, spaced, soft (no full-screen flashing, at most one every few seconds)', () => {
  const lv = wx('storm'), s = spellStart(lv, T), strikes = strikesOf(lv, T, 0);
  it('strikes come strikeWarn s into a spell at the earliest, at least 3 s apart, inside the level', () => {
    expect(strikes.length).toBeGreaterThan(1);
    expect(strikes[0]!.at).toBeCloseTo(s + W.strikeWarn);
    for (let i = 1; i < strikes.length; i++) expect(strikes[i]!.at - strikes[i - 1]!.at).toBeGreaterThanOrEqual(3);
    for (const k of strikes) { expect(k.x).toBeGreaterThan(0); expect(k.x).toBeLessThan(lv.width); expect(k.at).toBeLessThan(s + W.spell); }
    expect(W.strikeWarn).toBeGreaterThanOrEqual(1.5);
  });
  it('its column glows before it strikes', () => {
    const k = strikes[1]!;
    expect(strikeNear(lv, T, k.at - 1)).toMatchObject({ x: k.x });
    expect(strikeNear(lv, T, k.at - 1)!.left).toBeCloseTo(1);
  });
  it('hits a copter in its column in the open, taking zap stamina; misses one beside it or under rock', () => {
    const k = strikes[0]!, hit = weather(lv, at(lv, { x: k.x, y: k.ground - 300 }), k.at - 0.5, 1);
    expect(hit.ev).toEqual([{ type: 'zapped', copter: 0 }]);
    expect(hit.c.stamina).toBe(100 - W.zap);
    expect(weather(lv, at(lv, { x: k.x + W.strikeRadius + 10, y: k.ground - 300 }), k.at - 0.5, 1).ev).toEqual([]);
    const sheltered = wx('storm'); sheltered.solids.push({ x: k.x - 200, y: 0, w: 400, h: 40 });
    const under = strikesOf(sheltered, T, 0)[0]!;
    expect(weather(sheltered, at(sheltered, { x: under.x, y: Math.max(100, under.ground - 100) }), under.at - 0.5, 1).ev).toEqual([]);
  });
});

describe('lightning, the edges', () => {
  const lv = wx('storm'), k = strikesOf(lv, T, 0)[0]!;
  /** The first strike with one more rock in the level, on a copter `dx` beside it at height y. */
  const beside = (rock: { x: number; y: number; w: number; h: number }, dx: number, y: number) => {
    const l = { ...lv, solids: [...lv.solids, rock] };
    expect(strikesOf(l, T, 0)[0]!.x).toBe(k.x);
    return weather(l, at(l, { x: k.x + dx, y }), k.at - 0.5, 1).ev.length;
  };
  it('misses a copter under a roof next to the struck column', () => {
    expect(beside({ x: k.x + 40, y: 200, w: 100, h: 20 }, 80, 500)).toBe(0);
    expect(beside({ x: k.x + 40, y: 200, w: 100, h: 20 }, -80, 500)).toBe(1);
  });
  it('misses a copter lower than the point it strikes', () => {
    const tower = { x: k.x - 20, y: 400, w: 40, h: 500 };
    expect(beside(tower, 80, 600)).toBe(0);
    expect(beside(tower, 80, 300)).toBe(1);
  });
  it('takes less in light weather', () => {
    const l = wx('storm', { strength: 0.5 });
    expect(weather(l, at(l, { x: k.x, y: k.ground - 300 }), k.at - 0.5, 1).c.stamina).toBe(100 - W.zap / 2);
  });
  it('bug: a clock set back or ahead by snapshots hit the guest twice, or not at all', () => {
    const zaps = (clock: number[]) => { const c = at(lv, { x: k.x, y: k.ground - 300 }), ev: Events = []; for (const t of clock) stepWeather(c, lv, T, k.at + t, ev); return ev.length; };
    expect(zaps([-0.02, 0.001, -0.03, -0.01, 0.005, 0.02])).toBe(1); // back over the strike
    expect(zaps([-0.05, 0.08, 0.1])).toBe(1); // ahead over it
    expect(zaps([1, 1.1])).toBe(0); // long gone: a guest who joins now
  });
  it('a wreck is not struck or soaked', () => {
    const w = newWorld(wx('downpour'), ['a'], T), c = w.copters[0]!;
    w.t = spellStart(w.level, T) + 1; Object.assign(c, { x: 1500, y: 300, dead: 5 });
    stepWorld(w, {}, hostSystems([0]));
    expect(c.soak).toBe(0);
  });
});

describe('weather in the maps and the validator', () => {
  const tiled = (props: { name: string; value: string | number }[]): TiledMap => ({
    width: 96, height: 50, tilewidth: 20, tileheight: 20,
    properties: [{ name: 'fares', value: '1-2' }, ...props],
    layers: [
      { type: 'objectgroup', name: 'solid', objects: [{ id: 1, name: '', x: 0, y: 900, width: 1920, height: 100 }] },
      { type: 'objectgroup', name: 'caves', objects: [{ id: 2, name: '1', x: 40, y: 800, width: 360, height: 100 }, { id: 3, name: '2', x: 1500, y: 800, width: 360, height: 100 }] },
      { type: 'objectgroup', name: 'things', objects: [{ id: 4, name: 'start', x: 900, y: 840, width: 0, height: 0, point: true }] },
    ],
  });
  it('reads weather from the map properties; an unknown kind is refused', () => {
    expect(levelFromTiled(tiled([]), 'x.tmj').weather).toBeUndefined();
    expect(levelFromTiled(tiled([{ name: 'weather', value: 'ash' }, { name: 'weatherStart', value: 30 }, { name: 'weatherStrength', value: 0.5 }]), 'x.tmj').weather)
      .toEqual({ kind: 'ash', start: 30, strength: 0.5 });
    expect(() => levelFromTiled(tiled([{ name: 'weather', value: 'hail' }]), 'x.tmj')).toThrow('"weather" must be one of');
  });
  it('the copter\'s soak travels with its flight in co-op', () => expect(FLIGHT_FIELDS).toContain('soak'));
  it('a weather level passes with a sheltered pad and the default numbers', () => expect(weatherProblems(wx('blizzard'), T)).toEqual([]));
  it('needs a pad under rock', () =>
    expect(weatherProblems(testLevel({ weather: { kind: 'ash' } }), T).join()).toContain('no cave pad has rock overhead'));
  it('needs a warning and calm, and a strength in 0..1', () => {
    expect(weatherProblems(wx('ash', { calm: 1 }), T).join()).toContain('calm at least as long');
    expect(weatherProblems(wx('ash', { strength: 1.5 }), T).join()).toContain('strength must be in 0..1');
  });
  it('a push too strong to lean against, or a load too heavy to climb, is refused', () => {
    expect(weatherProblems(wx('storm'), { ...T, weather: { ...W, gust: 400 } }).join()).toContain('more than 60%');
    // the limit itself: 60% of what the heaviest load can lean against
    const most = T.lift / (1 + T.weight.heavy + T.weight.stone) * Math.sin(T.maxTilt * Math.PI / 180);
    const storm = (share: number) => weatherProblems(wx('storm'), { ...T, weather: { ...W, gust: share * most } });
    expect(storm(0.59)).toEqual([]);
    expect(storm(0.61).join()).toContain('more than 60%');
    expect(weatherProblems(wx('downpour'), { ...T, weather: { ...W, soakMax: 0.6 } }).join()).toContain('cannot climb');
  });
});
