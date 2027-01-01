import { describe, expect, it, vi } from 'vitest';
import { newWorld, type Passenger } from '../src/core/world';
import type { GameEvent } from '../src/core/events';
import type { Sprite } from '../src/app/sprites';
import { testLevel } from '../src/core/level';
import { payment } from '../src/core/fare';
import { overlaps } from '../src/core/geom';
import { badgeAt, bubbleSize, innerAt, type Content } from '../src/app/bubble';
import { artSize, BADGES, GLYPHS } from '../src/app/glyphs';
import { bubbleOf, eventReaction, MOOD, newLook, REACTION_GLYPH, stepLook, THOUGHT, type CopterLook } from '../src/app/look';
import { toRoman } from '../src/app/roman';
import { T } from './helpers';

// a canvas that records: the symbols paint onto one of these once, then are drawn with drawImage
const ctx = () => new Proxy({} as Record<string, unknown>, { get: (o, k) => (o[k as string] ??= vi.fn()), set: (o, k, v) => ((o[k as string] = v), true) });
Object.assign(globalThis, { Image: class { src = ''; }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx() }) } });
const MANIFEST = Object.values(import.meta.glob<{ sheets: string[] }>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const bubble = vi.hoisted(() => vi.fn());
vi.mock('../src/app/bubble', async load => ({ ...await load<object>(), drawBubble: bubble }));
const { SpriteRenderer, contentOf, copterBox } = await import('../src/app/spriteRender');

const w = newWorld(testLevel(), ['hero-b'], T);
const p = (o: Partial<Passenger> = {}): Passenger => ({ id: 1, from: 1, to: 2, weight: 'normal', state: 'waiting', copter: null, x: 300, y: 900, vx: 0, vy: 0, air: 0, value: T.fare.start, back: 0, ...o });
const waitedFor = (s: number) => T.fare.start - s * T.fare.decayPerSecond;

describe('which symbol when: passengers', () => {
  it('waiting: the stop alone while calm, with an hourglass a bit impatient, with the anger mark and shaking very impatient', () => {
    expect(bubbleOf(p(), w)).toEqual({ kind: 'cloud', text: 'II' });
    expect(bubbleOf(p({ value: waitedFor(MOOD.boredAfter + 1) }), w)).toEqual({ kind: 'cloud', text: 'II', badge: 'hourglass' });
    expect(bubbleOf(p({ value: waitedFor(MOOD.impatientAfter + 1) }), w)).toEqual({ kind: 'shaky', text: 'II', badge: 'anger' });
  });
  it('riding and the others thinking of their stop show it without a mood', () => {
    for (const state of ['riding', 'boarding', 'walkingBack', 'emerging', 'stunned'] as const) expect(bubbleOf(p({ state, copter: 0, value: 30 }), w)).toEqual({ kind: 'cloud', text: 'II' });
  });
  it('swimming: a sweat drop, then "!", then a flashing "!!" as the breath runs out', () => {
    const D = T.overboard.drown;
    expect([D, D * 0.6, D * 0.2].map(air => bubbleOf(p({ state: 'swimming', air }), w))).toEqual([
      { kind: 'cloud', glyph: 'sweat', flash: false }, { kind: 'cloud', glyph: 'bang', flash: false }, { kind: 'cloud', glyph: 'bang2', flash: true }]);
    expect(bubbleOf(p({ state: 'drowning', air: D * 0.1 }), w)!.glyph).toBe('bang2');
  });
  it('delivered: a heart when the ride earned the perfect tip, else a note', () => {
    const perfect = p({ state: 'thanking', soft: true }), rough = p({ state: 'thanking', soft: true, rough: 5 }), plain = p({ state: 'thanking' });
    expect(payment(perfect, T).tip).toBeGreaterThan(0);
    expect(bubbleOf(perfect, w)).toEqual({ kind: 'cloud', glyph: 'heart' });
    expect(bubbleOf(rough, w)!.glyph).toBe('note');
    expect(bubbleOf(plain, w)!.glyph).toBe('note');
    expect(bubbleOf(p({ state: 'thanking', soft: true, rescued: true }), w)!.glyph).toBe('note');
  });
  it('leaving, entering, walking home and the knocked show none', () => {
    for (const state of ['leaving', 'entering', 'walking', 'knocked', 'hopIn', 'hopOut', 'floating', 'landed'] as const) expect(bubbleOf(p({ state }), w)).toBeUndefined();
  });
});

describe('which symbol when: pilots', () => {
  const delivered = (tip: boolean) => [{ type: 'delivered' as const, copter: 0, passenger: 1, pay: payment(p({ soft: tip }), T) }];
  it('bump, crash or hard landing: embarrassed; too fast: "!"; out of breath: panting; delivery: a note, a heart for the perfect tip', () => {
    expect(REACTION_GLYPH).toEqual({ bonk: 'embarrassed', scared: 'bang', cheer: 'note', heart: 'heart', panting: 'panting' });
    expect(eventReaction(delivered(true), 0)).toBe('heart');
    expect(eventReaction(delivered(false), 0)).toBe('cheer');
    expect(eventReaction([{ type: 'crash', copter: 0 }, ...delivered(true)], 0)).toBe('bonk');
  });
  const copter = (o = {}) => ({ ...newWorld(testLevel(), ['hero-b'], T).copters[0]!, ground: false, ...o });
  const run = (steps: [number, object, GameEvent[]?][]) => { // [seconds, copter fields, events on the first tick]
    let l: CopterLook = newLook(); const seen: (string | null)[] = [];
    for (const [s, o, ev] of steps) for (let i = 0; i < Math.round(s * 60); i++) { l = stepLook(l, copter(o), i ? [] : ev ?? [], 1 / 60, T); seen.push(l.thought); }
    return { l, seen };
  };
  const tired = { stamina: 1 }, rested = { stamina: T.stamina.max };
  it('an event shows its symbol for the reaction\'s hold, then the cloud goes', () => {
    const { seen } = run([[2, rested, [{ type: 'hardLanding', copter: 0 }]]]);
    expect(seen[0]).toBe('embarrassed');
    expect(seen[30]).toBe('embarrassed');
    expect(seen.at(-1)).toBeNull();
  });
  it('a lasting state shows for a moment, then the pilot keeps calm while it lasts', () => {
    const { seen } = run([[6, tired]]);
    expect(seen[1]).toBe('panting');
    expect(seen[Math.round((THOUGHT.lasting + THOUGHT.min) * 60)]).toBeNull();
    expect(seen.slice(Math.round((THOUGHT.lasting + THOUGHT.min) * 60)).every(s => s === null)).toBe(true);
  });
  it('it shows again only once the state has been over for a while; a short break does not bring it back', () => {
    const short = run([[3, tired], [THOUGHT.rest / 2, rested], [1, tired]]).seen.slice(-50);
    expect(short.every(s => s === null)).toBe(true);
    const long = run([[3, tired], [THOUGHT.rest + 0.5, rested], [0.5, tired]]).seen.slice(-20);
    expect(long.every(s => s === 'panting')).toBe(true);
  });
  it('a new bump speaks up at once, even over a symbol that has only just come', () => {
    const { seen } = run([[0.1, tired], [0.2, tired, [{ type: 'hardLanding', copter: 0 }]]]);
    expect(seen[1]).toBe('panting');
    expect(seen[6]).toBe('embarrassed');
  });
  it('no flicker: reactions changing every tick change the symbol no oftener than THOUGHT.min', () => {
    let l: CopterLook = newLook(), last: string | null = null, at = 0; const gaps: number[] = [];
    for (let i = 0; i < 600; i++) {
      l = stepLook(l, copter(i % 2 ? tired : { vx: T.wallCrashSpeed, stamina: T.stamina.max }), i % 7 ? [] : [{ type: 'hardLanding', copter: 0 }], 1 / 60, T);
      if (l.thought !== last) { gaps.push(i - at); at = i; last = l.thought; }
    }
    expect(Math.min(...gaps.slice(1))).toBeGreaterThanOrEqual(Math.round(THOUGHT.min * 60) - 1);
  });
});

describe('the heart (D, drawn by hand)', () => {
  const frames = GLYPHS.heart.frames;
  it('is a mirror image of itself in outline, in both beat frames', () => {
    for (const f of frames) for (const r of f) { const m = r.replace(/[^.]/g, '#'); expect(m).toBe([...m].reverse().join('')); }
  });
  it('has an open V valley at least 3 rows deep: no ink fills the notch', () => {
    for (const f of frames) {
      const mid = (f[0]!.length - 1) / 2, top = f.findIndex(r => r[mid] !== '.'); // the first row the middle column is drawn in
      const lobes = f.findIndex(r => r.includes('o')); // the lobes' top row
      expect(top - lobes).toBeGreaterThanOrEqual(3);
      for (let y = lobes; y < top; y++) expect(f[y]![mid]).toBe('.');
    }
  });
  it('fits its cloud whole, both frames, in a passenger\'s cloud and in the pilot\'s smaller one', () => {
    for (const small of [false, true]) {
      const c: Content = { pic: { ...artSize(GLYPHS.heart), draw: () => {} }, small }, i = innerAt(c), size = bubbleSize(c);
      for (const f of frames) {
        expect(f[0]!.length).toBe(i.w); expect(f.length).toBe(i.h);
        expect(i.x).toBeGreaterThan(0); expect(i.y).toBeGreaterThan(0);
        expect(i.x + i.w).toBeLessThan(size.w); expect(i.y + i.h).toBeLessThan(size.h);
      }
    }
  });
});

describe('badges on a stop number', () => {
  it('sit fully apart from the numeral and inside the bubble, for every stop', () => {
    for (const badge of Object.values(BADGES)) for (let n = 1; n <= 30; n++) {
      const c: Content = { text: toRoman(n), badge: { ...artSize(badge), draw: () => {} } }, b = badgeAt(c), i = innerAt(c), size = bubbleSize(c);
      const puff = { x: b.cx - b.r - 1, y: b.cy - b.r - 1, w: 2 * b.r + 3, h: 2 * b.r + 3 };
      expect(overlaps(puff, { x: i.x, y: i.y, w: i.w, h: i.h }), `${toRoman(n)}`).toBe(false);
      expect(puff.x + puff.w).toBeLessThanOrEqual(size.w);
      expect(puff.y).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeGreaterThan(puff.x); expect(b.x + artSize(badge).w).toBeLessThan(puff.x + puff.w);
    }
  });
  it('are about a third bigger than the first try (14-20 px), and each symbol fits its cloud', () => {
    for (const b of Object.values(BADGES)) expect(Math.max(artSize(b).w, artSize(b).h)).toBeGreaterThanOrEqual(18);
    for (const g of Object.values(GLYPHS)) expect(artSize(g).h).toBeLessThanOrEqual(30);
  });
});

describe('flashing and reduced motion', () => {
  const draws = (still: boolean, t: number) => { const g = ctx(); contentOf({ glyph: 'bang2', flash: true }, t, still).pic!.draw(g as never, 0, 0); return (g.drawImage as ReturnType<typeof vi.fn>).mock.calls.length; };
  it('"!!" blinks, and stays on with prefers-reduced-motion', () => {
    const ts = Array.from({ length: 40 }, (_, i) => i * 0.025);
    expect(new Set(ts.map(t => draws(false, t)))).toEqual(new Set([0, 1]));
    expect(ts.every(t => draws(true, t) === 1)).toBe(true);
  });
});

describe('cloud placement', () => {
  const setup = () => {
    const r = new SpriteRenderer({ m: MANIFEST, sheets: MANIFEST.sheets.map(() => ({})) } as never), v = newWorld(testLevel(), ['hero-b'], T), c = v.copters[0]!;
    Object.assign(c, { x: 500, y: 400, ground: false, vx: 0, vy: 0 });
    return { r, v, c };
  };
  const draw = (r: InstanceType<typeof SpriteRenderer>, v: typeof w, hud: object[] = []) => {
    const seen: { content: Content; box: { x: number; y: number; w: number; h: number }; ax: number; ay: number; key: number }[] = [];
    bubble.mockImplementation((...a: unknown[]) => seen.push({ content: a[2] as Content, box: a[3] as never, ax: a[4] as number, ay: a[5] as number, key: a[6] as number }));
    (r as unknown as { drawBubbles(...a: unknown[]): void }).drawBubbles({}, v, { x: 0, y: 0, w: 960, h: 540 }, hud);
    return seen;
  };
  const face = (vx: number) => {
    const { r, v, c } = setup();
    c.vx = vx; for (let i = 0; i < 60; i++) r.update(v, [], 1 / 60);
    r.update(v, [{ type: 'hardLanding', copter: 0 }], 1 / 60);
    return { cloud: draw(r, v).find(s => s.key >= 1e6)!, c, r, v };
  };
  it('the clouds can be left for later (the caves draw their dark in between), then come over everything', () => {
    const { r, v } = setup(), spy = vi.spyOn(r as unknown as { drawBubbles(): void }, 'drawBubbles').mockImplementation(() => {}), view = { x: 0, y: 0, w: 960, h: 540 };
    const parts = r as unknown as Record<'decor' | 'ghosts', { draw(): void }> & Record<'drawBack' | 'drawSigns' | 'drawPassengers' | 'drawStone' | 'drawCopter', () => void>;
    for (const k of ['drawBack', 'drawSigns', 'drawPassengers', 'drawStone', 'drawCopter'] as const) vi.spyOn(parts, k).mockImplementation(() => {});
    for (const k of ['decor', 'ghosts'] as const) vi.spyOn(parts[k], 'draw').mockImplementation(() => {});
    r.draw(ctx() as never, v, view, [], ctx() as never, true);
    expect(spy).not.toHaveBeenCalled();
    r.drawThoughts(v, view, [], ctx() as never);
    expect(spy).toHaveBeenCalledTimes(1);
    r.draw(ctx() as never, v, view, [], ctx() as never);
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it('the pilot\'s cloud keeps clear of the cabin, mast and rotor, and flips with the copter', () => {
    const right = face(200), left = face(-200), cop = MANIFEST as never as { sprites: Record<string, Sprite>; copter: string };
    for (const { cloud, c } of [right, left]) {
      expect(cloud.content.small).toBe(true);
      expect(cloud.content.pic).toBeDefined();
      const box = copterBox(cop.sprites[cop.copter]!, 'p0', c.vx < 0);
      expect(overlaps(cloud.box, { x: c.x + box.x, y: c.y + T.copter.h / 2 + box.y, w: box.w, h: box.h })).toBe(false);
    }
    const mid = (s: { box: { x: number; w: number } }) => s.box.x + s.box.w / 2;
    expect(mid(right.cloud)).toBeGreaterThan(right.cloud.ax - 1);
    expect(mid(left.cloud)).toBeLessThan(left.cloud.ax + 1);
  });
  it('the pilot\'s cloud keeps off the displays and touch buttons (`hud`)', () => {
    const { cloud, r, v } = face(200), hud = { x: cloud.box.x - 4, y: cloud.box.y - 4, w: cloud.box.w + 8, h: cloud.box.h + 8 };
    const again = draw(r, v, [hud]).find(s => s.key >= 1e6)!;
    expect(overlaps(again.box, hud)).toBe(false);
  });
  it('a swimmer\'s cloud sits just above the head, not high over the water', () => {
    const { r, v } = setup();
    v.passengers = [p({ state: 'swimming', x: 200, y: 450, air: T.overboard.drown })];
    const s = draw(r, v).find(x => x.key === 1)!;
    expect(s.box.y + s.box.h).toBeLessThanOrEqual(s.ay);
    expect(s.ay - (s.box.y + s.box.h)).toBeLessThan(16);
    expect(s.ay).toBeLessThan(450);
  });
  it('the clouds of a crowd keep off each other and off the faces', () => {
    const { r, v } = setup();
    v.passengers = [0, 1, 2, 3, 4].map(i => p({ id: i + 1, state: 'thanking', x: 120 + i * 30, y: 470 }));
    const s = draw(r, v);
    expect(s).toHaveLength(5);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(overlaps(s[i]!.box, s[j]!.box)).toBe(false);
    for (const a of s) for (const b of s) expect(overlaps(a.box, { x: b.ax - 14, y: b.ay, w: 28, h: 30 })).toBe(false);
  });
});
