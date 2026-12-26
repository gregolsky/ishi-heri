import { describe, expect, it } from 'vitest';
import { AfterLevel, Deaf, DEAF, DEAF_MOST } from '../src/app/afterLevel';
import { FAILED_ITEMS } from '../src/app/failed';
import { itemRect } from '../src/app/pause';
import { PurseStore } from '../src/app/purse';
import { route } from '../src/app/route';
import { hostSystems } from '../src/core/game';
import { isFailed, needed, tally } from '../src/core/goal';
import { caveByNumber, padCentre, testLevel, type Level } from '../src/core/level';
import { pilotStats } from '../src/core/stats';
import { copterById, newWorld, stepWorld, type World } from '../src/core/world';
import { levelFromTiled, type TiledMap } from '../src/level/tiled';
import { LEVELS } from '../src/level/levels';
import { validateLevel } from '../src/level/validate';
import { decode } from '../src/net/protocol';
import { HostSession } from '../src/net/session';
import { H, input, seconds, T } from './helpers';
import { pair } from './pair';

const level = (n: number, over: Partial<Level> = {}) => testLevel({
  fares: Array.from({ length: n }, (_, i) => ({ from: 1 + i % 2, to: 2 - i % 2, weight: 'light' as const, at: i })), beats: Array.from({ length: n }, () => 0.1), ...over });
const world = (n: number) => newWorld(level(n), ['a'], T);
const step = (w: World, s: number) => { const seen: string[] = []; for (let i = 0; i < seconds(s); i++) { stepWorld(w, {}, hostSystems([])); seen.push(...w.events.map(e => e.type)); } return seen; };
/** The first passenger out there goes under. */
const drown = (w: World) => Object.assign(w.passengers.find(p => p.state === 'waiting' || p.state === 'emerging')!, { state: 'drowning', air: 0.001 });

describe('how many must be delivered: 85 %', () => {
  it('up to 6 all of them, then the least whole number that is 85 % or more', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6]) expect(needed(n, T)).toBe(n);
    expect([7, 8, 12, 13, 14, 20, 40, 100].map(n => needed(n, T))).toEqual([6, 7, 11, 12, 12, 17, 34, 85]);
    for (let n = 1; n <= 200; n++) { const k = needed(n, T); expect(k * 100 >= 85 * n && (k - 1) * 100 < 85 * n, String(n)).toBe(true); }
  });
  it('co-op counts both copies of the list; a fare that never came out leaves the total', () => {
    const two = newWorld(level(4), ['a', 'b'], T);
    expect(tally(two)).toEqual({ total: 8, need: 7, spare: 1 });
    expect(tally({ ...two, skipped: 2 })).toEqual({ total: 6, need: 6, spare: 0 });
  });
});

describe('a level that allows losses of its own (`mayLose`)', () => {
  const LEARNING = ['First Flight', 'Step Up', 'First Splash'];
  /** Everyone out one by one: the first `losses` are lost, the rest are home. */
  const fly = (lv: Level, losses: number) => {
    const w = newWorld(lv, ['a'], T); w.nextFare = lv.fares.length; w.stats.drowned = losses; // a fall counts the same (fall.test.ts)
    pilotStats(w.stats, 0).delivered = w.delivered = lv.fares.length - losses;
    step(w, T.failShow + 0.1); return w;
  };
  it('the first three levels: one lost is cleared, two fail; the fourth and later as before', () => {
    expect(LEVELS.slice(0, 3).map(l => l.name)).toEqual(LEARNING);
    for (const [i, lv] of LEVELS.entries()) {
      const n = lv.fares.length, may = i < 3 ? 1 : n - needed(n, T);
      expect(tally(newWorld(lv, ['a'], T)), lv.name).toEqual({ total: n, need: n - may, spare: may });
      expect([isFailed(fly(lv, may)), isFailed(fly(lv, may + 1))], lv.name).toEqual([false, true]);
    }
  });
  it('is no bonus on top of the 85 %: the larger of the two counts, so two pilots may lose what they could before', () => {
    for (const lv of LEVELS.slice(0, 3)) expect(tally(newWorld(lv, ['a', 'b'], T)).spare).toBe(1);
    expect(tally(newWorld(level(20, { mayLose: 1 }), ['a'], T)).spare).toBe(3);
  });
  it('is read from the map; the validator wants a whole number that leaves somebody to deliver', () => {
    const map = (value?: number): TiledMap => ({ width: 100, height: 50, tilewidth: 20, tileheight: 20, layers: [{ type: 'objectgroup', name: 'things', objects: [{ id: 1, name: 'start', x: 1, y: 1, width: 0, height: 0 }] }], properties: [{ name: 'fares', value: '1-2' }, ...(value === undefined ? [] : [{ name: 'mayLose', value }])] });
    expect([levelFromTiled(map(1), 'm').mayLose, levelFromTiled(map(), 'm').mayLose]).toEqual([1, undefined]);
    const wrong = (mayLose?: number) => validateLevel(level(4, { mayLose }), T).filter(p => p.startsWith('mayLose'));
    expect([undefined, 1, 3].flatMap(wrong)).toEqual([]); for (const bad of [0, -1, 1.5, NaN, 4]) expect(wrong(bad), String(bad)).toHaveLength(1);
  });
});

describe('the end of a level', () => {
  it('a loss that can be spared does not end it; one too many ends it as failed, after a moment', () => {
    const w = world(7); step(w, 0.1);
    drown(w); step(w, 2 * T.failShow);
    expect([w.done, w.failing, tally(w).spare]).toEqual([false, 0, 0]);
    drown(w); expect(step(w, T.failShow - 0.2)).not.toContain('levelFailed');
    expect(w.failing).toBeGreaterThan(0); expect(w.done).toBe(false);
    const seen = step(w, 0.5);
    expect(seen.filter(e => e === 'levelFailed')).toHaveLength(1); expect(seen).not.toContain('levelClear');
    expect(isFailed(w)).toBe(true);
    expect(tally(w)).toMatchObject({ total: 7, need: 6 }); // also those who had not come out yet
  });
  it('a second pilot whose passengers make up for the losses stops the end, and the wait starts afresh', () => {
    const w = world(7); step(w, 1); drown(w); step(w, 0.1); drown(w); step(w, T.failShow / 2);
    expect(w.failing).toBeGreaterThan(0);
    w.copters.push({ ...w.copters[0]!, id: 1 }); step(w, 0.1); expect([w.failing, w.done]).toEqual([0, false]);
  });
  it('bug to avoid: the last passenger drowning is no clear', () => {
    const w = world(1); step(w, 0.1); drown(w);
    const seen = step(w, T.failShow + 1);
    expect(seen).toContain('levelFailed'); expect(seen).not.toContain('levelClear');
  });
  it('delivered after a rescue counts; everyone home is cleared', () => {
    const w = world(1); step(w, 0.1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0, rescued: true });
    Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 2), H), { ground: true });
    expect(step(w, 15)).toContain('levelClear');
    expect([w.done, isFailed(w)]).toEqual([true, false]);
  });
  it('a crash loses nobody for good: they walk home and wait again', () => {
    const w = world(1); step(w, 0.1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0 }); w.copters[0]!.dead = 0.5;
    expect(step(w, T.failShow + 1)).toContain('passengerLost');
    expect([w.done, w.failing]).toEqual([false, 0]);
  });
  it('nothing more is delivered behind the failed screen', () => {
    const w = world(2); step(w, 1.1); drown(w); step(w, T.failShow + 0.1);
    Object.assign(w.passengers[0]!, { state: 'riding', copter: 0, to: 2 }); Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 2), H), { ground: true });
    step(w, 3); expect(w.delivered).toBe(0);
  });
});

describe('the failed screen', () => {
  const setup = () => {
    const box = new Map<string, string>(), purse = new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
    const session = new HostSession([level(1), level(1)], 'hero-b', T), said: string[] = []; let quits = 0;
    const after = new AfterLevel(session, purse, 2, s => said.push(s), () => { quits++; });
    const fail = () => { Object.assign(session.world, { done: true, failing: T.failShow, nextFare: 1 }); pilotStats(session.world.stats, 0).nuggets = 9; after.update(1); };
    return { session, purse, after, said, fail, quits: () => quits };
  };
  it('pays nothing, says how many were delivered and needed, and Enter tries the same level again; clearing it then pays', () => {
    const { session, purse, after, said, fail } = setup(), failed = session.world;
    fail();
    expect(purse.get().nuggets).toBe(0);
    expect(said.at(-1)).toMatch(/Level failed\. Delivered 0 of 1, 1 needed\..*Try again/);
    after.key('Enter');
    expect(session.world).not.toBe(failed);
    expect([session.levelIndex, session.world.done, session.world.failing]).toEqual([0, false, 0]);
    session.world.done = true; pilotStats(session.world.stats, 0).nuggets = 7; after.update(0.1);
    expect(purse.get().nuggets).toBe(7);
  });
  it('Esc goes to Leave, which asks once more; waiting for the other pilot, Esc asks; nothing in the first moment', () => {
    const a = setup(); Object.assign(a.session.world, { done: true, failing: 1 }); a.after.update(0.1); a.after.key('Escape'); a.after.key('Escape'); expect(a.quits()).toBe(0); expect(a.said.at(-1)).toMatch(/^Level failed/);
    a.after.update(1); a.after.key('Escape'); a.after.key('Escape'); expect(a.quits()).toBe(0); expect(a.said.at(-1)).toMatch(/^Leave, 2 of 2/);
    a.after.key('Enter'); expect(a.quits()).toBe(0); expect(a.said.at(-1)).toMatch(/^Leave\?/); a.after.key('Enter'); expect(a.quits()).toBe(1);
    const b = setup(); b.session.ready = () => {}; b.fail(); b.after.key('Enter'); b.after.key('Escape'); expect(b.quits()).toBe(0); b.after.key('Escape'); expect(b.quits()).toBe(1);
  });
  it('the other item leaves, by key or mouse; a key still held from flying does nothing at first', () => {
    const a = setup(); a.fail(); a.after.key('ArrowDown'); a.after.key('Enter'); a.after.key('ArrowUp'); a.after.key('ArrowDown'); a.after.key('Enter'); expect(a.quits()).toBe(0); a.after.key('Enter'); expect(a.quits()).toBe(1);
    const b = setup(), r = itemRect(FAILED_ITEMS[1], 1); b.fail(); b.after.click(r.x + 5, r.y + 5); expect(b.quits()).toBe(0); b.after.click(r.x + 5, r.y + 5); expect(b.quits()).toBe(1);
    const c = setup(); Object.assign(c.session.world, { done: true, failing: 1 }); c.after.update(0.1); const w = c.session.world; c.after.key('Enter'); expect(c.session.world).toBe(w);
  });
  it('bug: pedalling on as it came up moved to Leave; moving waits as long as choosing, and a held key never moves', () => {
    const { session, after, said } = setup(); Object.assign(session.world, { done: true, failing: 1 }); after.update(DEAF - 0.1); const first = said.at(-1);
    for (const k of ['ArrowUp', 'KeyW', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) after.key(k); expect(said.at(-1)).toBe(first);
    expect(route({ code: 'ArrowUp', repeat: true, ctrlKey: false, metaKey: false }, { pause: false, after: true, intro: false, stranded: false }).go).toBeNull();
    after.update(DEAF); after.key('ArrowUp'); expect(said.at(-1)).toMatch(/^Leave, 2 of 2/);
  });
  it('a pilot who taps on past the first moment moves nothing either, but is heard after 2 s at the most', () => {
    const { session, after, said } = setup(); Object.assign(session.world, { done: true, failing: 1 }); after.update(0); const first = said.at(-1);
    for (let t = 0.3; t < DEAF_MOST - 0.01; t += 0.3) { after.update(0.3); after.key('ArrowRight'); after.key('KeyW'); expect(said.at(-1), `${t}`).toBe(first); }
    after.update(0.3); after.key('KeyW'); expect(said.at(-1)).toMatch(/^Leave, 2 of 2/); after.key('KeyW'); expect(said.at(-1)).toMatch(/^Try again/);
    const d = new Deaf(); d.open(10); expect([d.early(10.3, false), d.early(10.5)]).toEqual([true, false]); d.open(20); expect([d.early(20.3), d.early(20.7), d.early(21.2), d.early(21.3)]).toEqual([true, true, false, false]);
  });
});

describe('in co-op', () => {
  const failed = () => {
    const p = pair([level(4), level(4)]); p.run(seconds(1));
    for (let i = 0; i < 2; i++) { drown(p.host.world); p.run(2); }
    p.run(seconds(T.failShow) + 6);
    return p;
  };
  it('both see the same result', () => {
    const p = failed();
    for (const s of [p.host, p.guest]) { expect(isFailed(s.world)).toBe(true); expect(tally(s.world)).toMatchObject({ total: 8, need: 7 }); }
  });
  it('the retry waits for both, and gives both a fresh level', () => {
    const p = failed(), old = p.guest.world; Object.assign(copterById(old, 1)!, { x: 300, crashes: 3 });
    p.host.ready({}); p.run(12); expect(p.host.world.done).toBe(true);
    p.guest.ready({ frame: 1 }); p.run(12);
    expect([p.host.levelIndex, p.guest.levelIndex]).toEqual([0, 0]);
    expect(p.guest.world).not.toBe(old);
    for (const s of [p.host, p.guest]) { expect([s.world.done, s.world.failing, s.world.delivered]).toEqual([false, 0, 0]); expect(copterById(s.world, 1)).toMatchObject({ crashes: 0, x: level(4).start.x }); expect(s.world.gear[1]).toEqual({ frame: 1 }); }
  });
  it('what the guest sent before it saw the retry does not count in the new run', () => {
    const p = failed(); p.host.ready({}); p.guest.ready({}); p.a.flush();
    p.b.send({ t: 'flight', level: 0, c: { ...copterById(p.guest.world, 1)! }, ev: [{ type: 'crash', copter: 1 }] }); p.run(seconds(3));
    expect(pilotStats(p.host.world.stats, 1).crashes).toBe(0);
  });
  it('a guest who leaves does not hold the retry up, and a failed level never leads on', () => {
    const p = failed(); p.host.ready({}); p.b.leave(); p.a.flush();
    expect([p.host.levelIndex, p.host.world.done]).toEqual([0, false]);
    const q = failed(); expect(q.host.next()).toBe(false);
  });
  it('bug: a guest leaving took a loss that was allowed away, and failed the level', () => {
    const start = () => { const p = pair([level(4), level(4)]); p.run(seconds(1)); return p; }, leave = (p: ReturnType<typeof start>) => { p.b.leave(); p.a.flush(); };
    const p = start(); drown(p.host.world); p.run(2); expect(tally(p.host.world)).toEqual({ total: 8, need: 7, spare: 0 });
    leave(p); for (let i = 0; i < seconds(T.failShow + 1); i++) p.host.tick(input());
    expect([p.host.world.done, p.host.world.failing]).toEqual([false, 0]);
    const { total, need, spare } = tally(p.host.world); expect([total - need, spare]).toEqual([1, 0]);
    const q = start(); leave(q); expect(tally(q.host.world).spare).toBe(1); // not used yet: still allowed
    drown(q.host.world); for (let i = 0; i < 3; i++) q.host.tick(input()); expect(tally(q.host.world).spare).toBe(0);
    drown(q.host.world); for (let i = 0; i < seconds(T.failShow + 0.5); i++) q.host.tick(input()); expect(isFailed(q.host.world)).toBe(true); // a real loss too many still fails
  });
  it('the new shared numbers are checked', () => {
    const { host } = failed(), snap = (over: object) => decode({ t: 'snap', s: JSON.parse(JSON.stringify({ ...host.world, level: 0, intro: 0, events: [{ type: 'levelFailed' }], ...over })) });
    expect(snap({})).not.toBeNull();
    for (const over of [{ failing: -1 }, { failing: 'x' }, { failing: 1e9 }, { skipped: 0.5 }, { skipped: null }, { mayLose: -1 }, { mayLose: 'x' }]) expect(snap(over), JSON.stringify(over)).toBeNull();
  });
});
