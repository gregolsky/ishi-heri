import { afterEach, describe, expect, it, vi } from 'vitest';
import { follow, shake } from '../src/app/camera';
import { KEY_SETS, KeyboardInput } from '../src/app/keyboard';
import { FixedStep } from '../src/app/loop';
import { levelFromQuery } from '../src/app/query';
import { minimap } from '../src/app/minimap';
import { drawHud, gearRefused, title } from '../src/app/debugRender';
import { FLY_HINT, Hints, REST_HINT, REST_TREE_HINT, RestHint, STONE_HINT } from '../src/app/hints';
import { route, type Now } from '../src/app/route';
import { levelLines } from '../src/app/results';
import { fareCount } from '../src/core/passengers';
import { IDLE } from '../src/core/copter';
import { MOOD } from '../src/app/look';
import { caveByNumber, padCentre, testLevel } from '../src/core/level';
import { hostSystems } from '../src/core/game';
import { newWorld, stepWorld } from '../src/core/world';
import { course, H, seconds, T } from './helpers';

describe('fixed step loop', () => {
  it('runs one tick per 1/60 s of real time, carrying the remainder', () => {
    const loop = new FixedStep(1 / 60);
    expect(loop.advance(1 / 60)).toBe(1);
    expect(loop.advance(0.5 / 60)).toBe(0);
    expect(loop.advance(0.5 / 60)).toBe(1);
  });
  it('a long pause runs at most a few ticks, not a flood', () => expect(new FixedStep(1 / 60, 5).advance(10)).toBe(5));
  it('the cap is on by default: a tab back from the background does not run seconds of game at once', () => expect(new FixedStep(1 / 60).advance(10)).toBeLessThanOrEqual(5));
});

describe('keyboard', () => {
  it('holding up pedals; arrows or WASD lean', () => {
    const k = new KeyboardInput(); k.down('ArrowUp'); k.down('KeyA');
    expect(k.read()).toEqual({ up: true, left: true, right: false, down: false, drop: false, useGear: false });
  });
  it('Down or S unwinds and never touches the stone; Space is the stone key', () => {
    const k = new KeyboardInput(); k.down('ArrowDown');
    expect(k.read()).toMatchObject({ down: true, drop: false });
    k.up('ArrowDown'); k.down('KeyS');
    expect(k.read()).toMatchObject({ down: true, drop: false });
    k.down('Space');
    expect(k.read()).toMatchObject({ drop: true });
  });
  it('drop fires once per press, not every tick it is held', () => {
    const k = new KeyboardInput(); k.down('Space'); k.down('Space', true);
    expect(k.read().drop).toBe(true);
    expect(k.read().drop).toBe(false);
    k.up('Space'); k.down('Space');
    expect(k.read().drop).toBe(true);
  });
  it('two pilots on one keyboard: each set moves only its own; alone, both sets work', () => {
    const k = new KeyboardInput(); for (const c of ['KeyW', 'KeyD', 'Enter', 'ArrowLeft']) k.down(c);
    expect(k.read(0)).toEqual({ ...IDLE, up: true, right: true });
    expect(k.read(1)).toEqual({ ...IDLE, left: true, drop: true });
    k.down('Space'); k.down('ShiftRight');
    expect(k.read(1)).toMatchObject({ drop: false, useGear: true });
    expect(k.read(0)).toMatchObject({ drop: true, useGear: false });
    k.clear(); k.down('ShiftLeft'); k.down('Enter');
    expect(k.read()).toEqual({ ...IDLE, useGear: true, drop: true });
  });
  it('the layout: no key twice, no Ctrl or Alt (Ctrl+W closes the tab, Alt opens the menu)', () => {
    const all = KEY_SETS.flatMap(s => Object.values(s));
    expect(new Set(all).size).toBe(all.length);
    expect(all.filter(c => /Control|Alt|Meta/.test(c))).toEqual([]);
  });
  it('a Shift whose release the system swallowed (both were down) still works the next time', () => {
    const k = new KeyboardInput(); k.down('ShiftLeft'); k.down('ShiftRight'); k.read();
    k.down('ShiftLeft', true); // held on: repeats
    expect(k.read().useGear).toBe(false);
    k.up('ShiftLeft'); k.down('ShiftRight');
    expect(k.read(1).useGear).toBe(true);
  });
  it('attached to the window, losing its focus lets go of every key', () => {
    const on = new Map<string, (e: { code: string; preventDefault(): void }) => void>(), k = new KeyboardInput();
    k.attach({ addEventListener: (t: string, f: never) => on.set(t, f) } as unknown as Window);
    on.get('keydown')!({ code: 'ArrowUp', preventDefault() {} });
    expect(k.read().up).toBe(true);
    on.get('blur')!({ code: '', preventDefault() {} });
    expect(k.read().up).toBe(false);
  });
  it('the browser keeps its shortcuts and F-keys; the flying keys, and / and \' beside them (quick find), are kept from it', () => {
    const on = new Map<string, (e: object) => void>(), k = new KeyboardInput();
    k.attach({ addEventListener: (t: string, f: never) => on.set(t, f) } as unknown as Window);
    const blocked = (code: string, over = {}) => { let hit = false; on.get('keydown')!({ code, ...over, preventDefault() { hit = true; } }); return hit; };
    for (const code of ['Space', 'ArrowDown', 'KeyW', 'ShiftRight', 'Slash', 'Quote']) {
      expect(blocked(code), code).toBe(true);
      for (const over of [{ ctrlKey: true }, { metaKey: true }]) expect(blocked(code, over), code).toBe(false);
    }
    for (const code of ['F5', 'F11', 'Tab', 'KeyR']) expect(blocked(code), code).toBe(false);
  });
  it('a key pressed with Cmd is not flown with: a Mac never reports its release', () => {
    const on = new Map<string, (e: object) => void>(), k = new KeyboardInput();
    k.attach({ addEventListener: (t: string, f: never) => on.set(t, f) } as unknown as Window);
    on.get('keydown')!({ code: 'KeyW', metaKey: true, preventDefault() {} });
    expect(k.read().up).toBe(false);
  });
  it('losing focus lets go of every key', () => {
    const k = new KeyboardInput(); k.down('ArrowUp'); k.clear();
    expect(k.read().up).toBe(false);
  });
});

describe('where a key goes in a game', () => {
  const PLAY: Now = { pause: false, after: false, intro: false, stranded: false };
  const go = (now: Partial<Now>, code: string, over = {}) => route({ code, repeat: false, ctrlKey: false, metaKey: false, ...over }, { ...PLAY, ...now });
  const HELD = { repeat: true };
  it('flying: Esc opens the menu, the rest is the copter\'s', () => {
    expect(go({}, 'Escape')).toEqual({ go: 'open pause', block: true });
    expect(go({}, 'Enter').go).toBeNull();
  });
  it('in the menu a held arrow moves on, a held Enter, Space or Esc counts once', () => {
    expect(go({ pause: true }, 'Enter').go).toBe('pause menu');
    expect(go({ pause: true }, 'ArrowDown', HELD).go).toBe('pause menu');
    for (const code of ['Enter', 'Space', 'Escape']) expect(go({ pause: true }, code, HELD)).toEqual({ go: null, block: true });
  });
  it('a held key skips no card, buys nothing and leaves nothing', () => {
    for (const now of [{ intro: true }, { after: true }, { stranded: true }]) {
      expect(go(now, 'Enter').go).not.toBeNull();
      expect(go(now, 'Enter', HELD).go).toBeNull();
    }
  });
  it('the end screens go before an open menu', () => expect(go({ pause: true, after: true }, 'Enter').go).toBe('after'));
  it('once the host has left, Enter leaves; Space, still meant for the stone, does not', () => {
    expect(go({ stranded: true }, 'Enter').go).toBe('title');
    expect(go({ stranded: true }, 'Space').go).toBeNull();
  });
  it('bug: F5 was dead in the menu and after a level; no screen takes F-keys or Ctrl and Cmd shortcuts from the browser', () => {
    for (const now of [{}, { pause: true }, { intro: true }, { after: true }, { stranded: true }]) {
      for (const code of ['F5', 'F12', 'Tab']) expect(go(now, code).block, code).toBe(false);
      for (const over of [{ ctrlKey: true }, { metaKey: true }]) for (const code of ['KeyS', 'KeyX', 'Enter', 'Escape']) expect(go(now, code, over)).toEqual({ go: null, block: false });
    }
    for (const code of ['KeyX', 'Backspace', 'ArrowDown', 'Space']) expect(go({ after: true }, code).block, code).toBe(true);
  });
});

describe('help on the first flight', () => {
  const lv = testLevel({ stone: { x: 1200, y: 900 } }), world = () => { const w = newWorld(lv, ['a', 'b'], T); w.copters[0]!.ground = true; return w; };
  const park = (w: ReturnType<typeof world>) => Object.assign(w.copters[0]!, { x: 1200, y: w.stone!.home.y - T.copter.h / 2, ground: true });
  it('says how to fly on the first level until the first take-off, and never again', () => {
    const h = new Hints(), w = world(), c = w.copters[0]!;
    c.ground = false; expect(h.update(w, 0, true)).toBe(FLY_HINT); // the first tick, before it has settled
    c.ground = true; expect(h.update(w, 0, true)).toBe(FLY_HINT);
    c.ground = false; expect(h.update(w, 0, true)).toBeNull();
    c.ground = true; expect(h.update(w, 0, true)).toBeNull();
    expect(h.update(world(), 0, true)).toBeNull(); // the level again
    expect(new Hints().update(world(), 0, false)).toBeNull();
  });
  it('names the stone key the first time the pilot parks by the stone, until they take it or fly off', () => {
    const h = new Hints(), w = world(), c = w.copters[0]!;
    expect(h.update(w, 0, false)).toBeNull();
    Object.assign(c, { x: 1200, y: 400, ground: false }); expect(h.update(w, 0, false)).toBeNull();
    park(w); expect(h.update(w, 0, false)).toBe(STONE_HINT);
    w.stone!.resting = false; expect(h.update(w, 0, false)).toBeNull();
    w.stone!.resting = true; expect(h.update(w, 0, false)).toBeNull();
  });
  it('the other pilot by the stone is not my hint', () => {
    const w = world(); Object.assign(w.copters[1]!, park(w), { id: 1 }); w.copters[0]!.x = 100;
    expect(new Hints().update(w, 0, false)).toBeNull();
  });
  it('a race shows none', () => expect(new Hints().update(newWorld(course(), ['a'], T), 0, true)).toBeNull());
  describe('an empty bar', () => {
    const start = (level = lv) => { const w = newWorld(level, ['a', 'b'], T); w.copters[0]!.stamina = 0; return w; };
    const run = (h: RestHint, w: ReturnType<typeof start>, s: number, up: boolean | ((i: number) => boolean), by = 0) => { let r: readonly string[] | null = null; for (let i = 0; i < seconds(s); i++) { w.copters[0]!.stamina += by * T.dt; r = h.update(w, 0, typeof up === 'boolean' ? up : up(i)); } return r; };
    it('asks to rest once the pilot has pedalled on it for a second, for as long as they go on, and stops when they rest', () => {
      const h = new RestHint(), w = start();
      expect(run(h, w, 0.9, true)).toBeNull(); expect(run(h, w, 0.2, true)).toBe(REST_HINT); expect(run(h, w, 120, true)).toBe(REST_HINT);
      expect(run(h, w, 0.4, false, 3)).toBe(REST_HINT); expect(run(h, w, 0.3, false, 3)).toBeNull();
    });
    it('tapping the pedal counts as pedalling, and the short rests between the taps do not end it', () => {
      const h = new RestHint(), w = start(), tap = (i: number) => i % 20 < 10;
      expect(run(h, w, 3, tap)).toBe(REST_HINT);
      for (let i = 0; i < 600; i++) { const up = tap(i); w.copters[0]!.stamina = up ? 0 : w.copters[0]!.stamina + 3 * T.dt; expect(h.update(w, 0, up)).toBe(REST_HINT); }
    });
    it('not for who rests, falls or has something left', () => {
      expect(run(new RestHint(), start(), 5, false)).toBeNull();
      const w = start(); w.copters[0]!.stamina = 11; expect(run(new RestHint(), w, 5, true)).toBeNull();
    });
    it('is no nag: once per level or race, three times in all', () => {
      const h = new RestHint();
      let shown = 0;
      for (let n = 0; n < 6; n++) { const w = start(); if (run(h, w, 2, true)) shown++; run(h, w, 1, false, 3); expect(run(h, w, 5, true)).toBeNull(); }
      expect(shown).toBe(3);
    });
    it('names the fruit only where there is a tree, and works in a race until the finish', () => {
      expect(run(new RestHint(), start(testLevel({ tree: { x: 600, y: 900 } })), 2, true)).toBe(REST_TREE_HINT);
      const w = start(course()); expect(run(new RestHint(), w, 2, true)).toBe(REST_HINT);
      w.copters[0]!.finish = 60; expect(run(new RestHint(), w, 2, true)).toBeNull();
    });
    it('the other pilot\'s bar is not mine', () => { const w = start(); expect(run(new RestHint(), w, 2, true)).not.toBeNull(); const h = new RestHint(); for (let i = 0; i < 200; i++) expect(h.update(w, 1, true)).toBeNull(); });
  });
});

describe('a refused gear press', () => {
  it('shows while the item recovers or has nothing to do; not when it works, without an item, or without a press', () => {
    const w = newWorld(testLevel(), ['a'], T, [{ turbo: 1 }]), press = { ...IDLE, useGear: true };
    stepWorld(w, { 0: press }, hostSystems([0])); expect(gearRefused(w, 0, press)).toBe(false);
    stepWorld(w, { 0: press }, hostSystems([0])); expect(gearRefused(w, 0, press)).toBe(true);
    expect(gearRefused(w, 0, IDLE)).toBe(false);
    const horn = newWorld(testLevel(), ['a'], T, [{ horn: 1 }]); stepWorld(horn, { 0: press }, hostSystems([0])); expect(gearRefused(horn, 0, press)).toBe(true);
    const none = newWorld(testLevel(), ['a'], T); stepWorld(none, { 0: press }, hostSystems([0])); expect(gearRefused(none, 0, press)).toBe(false);
  });
});

describe('camera', () => {
  const level = { width: 3000, height: 1600 }, view = { x: 0, y: 0, w: 960, h: 540 };
  it('centres on the copter', () => expect(follow(view, { x: 1500, y: 800 }, level, 1)).toMatchObject({ x: 1020, y: 530 }));
  it('never shows past the level edges', () => {
    expect(follow(view, { x: 10, y: 10 }, level, 1)).toMatchObject({ x: 0, y: 0 });
    expect(follow(view, { x: 2990, y: 1590 }, level, 1)).toMatchObject({ x: 2040, y: 1060 });
  });
  it('eases towards the copter instead of jumping', () => expect(follow(view, { x: 1500, y: 800 }, level, 0.5).x).toBe(510));
});

describe('rising water warning', () => {
  const lv = testLevel({ water: [{ x: 600, y: 800, w: 800, h: 100, rise: { to: 500, speed: 50, delay: 5 } }] });
  const at = (t: number) => { const w = newWorld(lv, ['hero-b'], T); w.t = t; return w; };
  it('the screen shakes a few px while the water rumbles, for every pilot (inside a cavern too), then holds still', () => {
    const v = { x: 100, y: 100, w: 960, h: 540 };
    expect(shake(v, at(1))).toBe(v);
    const moved = [3, 3.1, 3.2, 3.3].map(t => shake(v, at(t))).filter(s => s.x !== 100 || s.y !== 100);
    expect(moved.length).toBeGreaterThan(0);
    for (const s of moved) expect(Math.max(Math.abs(s.x - 100), Math.abs(s.y - 100))).toBeLessThanOrEqual(3);
    expect(new Set([3, 3.05, 3.1, 3.15, 3.2, 3.25].map(t => { const s = shake(v, at(t)); return `${s.x},${s.y}`; })).size, 'it jitters, not a fixed offset').toBeGreaterThan(3);
    expect(shake(v, at(7))).toBe(v);
  });
  it('the minimap marks rising water from its rumble until it stops, and draws it where it stands', () => {
    const marks = (t: number) => minimap(at(t), 0, { x: 0, y: 0, w: 960, h: 540 }, 240, 140).markers.filter(m => m.kind === 'flood');
    expect(marks(1)).toHaveLength(0);
    expect(marks(3)).toHaveLength(1);
    expect(marks(8)).toHaveLength(1);
    expect(marks(20)).toHaveLength(0);
    const m = minimap(at(7), 0, { x: 0, y: 0, w: 960, h: 540 }, 240, 140);
    expect(m.water[0]!.y).toBeCloseTo(700 * m.scale);
  });
});

describe('minimap', () => {
  const level = testLevel({ stone: { x: 1200, y: 900 } });
  it('fits the whole level in its box, keeping the shape', () => {
    const w = newWorld(level, ['a'], T), m = minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 200);
    expect(m.scale).toBe(0.1);
    expect([m.w, m.h]).toEqual([200, 100]);
  });
  it('shows both copters, the stone and a waiting passenger', () => {
    const w = newWorld(level, ['a', 'b'], T);
    stepWorld(w, {}, hostSystems([]));
    const kinds = minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 200).markers.map(m => m.kind);
    expect(kinds).toEqual(expect.arrayContaining(['me', 'friend', 'stone', 'waiting']));
  });
  it('shows a fallen fruit', () => {
    const w = newWorld(level, ['a'], T); w.fruit = { x: 500, y: 800, vy: 0, resting: true };
    expect(minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 200).markers).toContainEqual({ kind: 'fruit', x: 50, y: 80 });
  });
  it('a passenger who has grown impatient is marked hot', () => {
    const w = newWorld(level, ['a'], T); stepWorld(w, {}, hostSystems([]));
    w.passengers[0]!.value = T.fare.start - (MOOD.impatientAfter + 1) * T.fare.decayPerSecond;
    expect(minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 200).markers.map(m => m.kind)).toContain('impatient');
  });
  it('once aboard they are off the map, and where they want to go is not on it', () => {
    const w = newWorld(level, ['a'], T);
    Object.assign(w.copters[0]!, padCentre(caveByNumber(level, 1), H), { ground: true });
    for (let i = 0; i < seconds(3.5); i++) stepWorld(w, {}, hostSystems([0]));
    const kinds = minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 200).markers.map(m => m.kind);
    expect(kinds.sort()).toEqual(['me', 'stone']);
  });
});

describe('fares on the HUD and the results', () => {
  // Bug: co-op flies the list once per copter, but the HUD divided by the list's length: "8/4".
  it('count the list once per copter', () => {
    const level = testLevel({ fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'light' }], beats: [0.1, 0.2] });
    const w = newWorld(level, ['a', 'b'], T);
    w.delivered = 4;
    expect(title(w)).toContain('fares 4/4');
    expect(levelLines(w.stats, fareCount(w))[0]).toContain('Fares 0/4');
  });
});

describe('the HUD', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('bug: the outline of its text made the frame on the minimap four times as thick', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) });
    const own: Record<string, unknown> = { lineWidth: 1 }, kept: unknown[] = [], widths: unknown[] = [];
    const g = new Proxy(own, { get: (_, k) => k === 'strokeRect' ? () => widths.push(own.lineWidth) : k === 'save' ? () => kept.push(own.lineWidth) : k === 'restore' ? () => { own.lineWidth = kept.pop(); } : () => {} }) as never;
    drawHud(g, newWorld(testLevel(), ['a'], T, [{ horn: 1 }]), 0, { x: 0, y: 0, w: 960, h: 540 }, 0.3);
    expect(widths).toEqual([1]);
  });
});

describe('?level= in the address', () => {
  it('picks that level, counted from 1', () => expect(levelFromQuery('?level=11', 30)).toBe(10));
  it('starts at the first level without it', () => expect(levelFromQuery('', 30)).toBe(0));
  it('anything that is not a level number starts at the first level', () => {
    for (const q of ['?level=abc', '?level=', '?level=2.5', '?level=-3', '?level=Infinity']) expect(levelFromQuery(q, 30)).toBe(0);
  });
  it('a number past the last level gives the last level', () => expect(levelFromQuery('?level=99', 30)).toBe(29));
});
