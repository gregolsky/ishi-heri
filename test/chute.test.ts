import { describe, expect, it } from 'vitest';
import { Ears } from '../src/app/cues';
import { bubbleOf, passengerPose } from '../src/app/look';
import { parsePurse } from '../src/app/purse';
import { textWidth } from '../src/app/pixelFont';
import { levelLines } from '../src/app/results';
import { payment } from '../src/core/fare';
import { hostSystems } from '../src/core/game';
import { isFailed, tally } from '../src/core/goal';
import { testLevel, type Level } from '../src/core/level';
import { leavesLeft } from '../src/core/overboard';
import { apart, pairSystems } from '../src/core/pair';
import { flooded, waitX } from '../src/core/passengers';
import { newStats } from '../src/core/stats';
import { buy, isGear, sell, UPGRADES, type Gear } from '../src/core/upgrades';
import { waterNow } from '../src/core/water';
import { newWorld, stepWorld, type Passenger, type World } from '../src/core/world';
import { LEVELS } from '../src/level/levels';
import { decode, PROTOCOL, snapshotOf } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { course, H, input, seconds, T } from './helpers';

/** Leaf parachutes: a fall that would kill floats down instead. Cave 1 on a ledge at 600 (300..700) over the floor at 900. */
const cliff = (over: Partial<Level> = {}, n = 7) => testLevel({
  solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 400, h: 40 }],
  caves: [{ n: 1, x: 320, w: 360, floor: 600 }, { n: 2, x: 1560, w: 360, floor: 900 }], start: { x: 1400, y: 849 },
  fares: Array.from({ length: n }, () => ({ from: 1, to: 2, weight: 'normal' as const })), beats: Array.from({ length: n }, () => 0.1), ...over });
const run = (w: World, s: number, each = () => {}) => { const seen: string[] = []; for (let i = 0; i < seconds(s); i++) { stepWorld(w, {}, hostSystems(w.copters.map(c => c.id))); seen.push(...w.events.map(e => e.type)); each(); } return seen; };
const world = (lv = cliff(), ...gears: Gear[]) => { const w = newWorld(lv, gears.map(() => 'hero-b'), T, gears); run(w, T.dt); return w; };
const shove = (p: Passenger, dir: 1 | -1 = 1) => Object.assign(p, { state: 'knocked', vx: dir * T.overboard.knockVx, vy: -T.overboard.knockVy });
/** Every state `p` goes through until `last`, once each in a row. */
const story = (w: World, p: Passenger, last: string, each = () => {}) => { const s: string[] = []; for (let i = 0; i < seconds(40) && s.at(-1) !== last; i++) run(w, T.dt, () => { if (s.at(-1) !== p.state) s.push(p.state); each(); }); return s; };
const HOME = ['knocked', 'floating', 'landed', 'walking', 'waiting'];

describe('a leaf parachute', () => {
  it('opens as they start to come down, and brings them home for a smaller fare, nobody lost', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!, home = p.x; shove(p);
    let opened = 0, top = 600, fast = 0; const t0 = w.t, y: number[] = [];
    const seen = story(w, p, 'waiting', () => { if (p.state === 'knocked') top = Math.min(top, p.y); if (p.state === 'floating') { opened ||= w.t; fast = Math.max(fast, p.vy); y.push(p.y); } expect(w.done).toBe(false); });
    expect(seen).toEqual(HOME);
    expect(opened - t0).toBeLessThan(0.35); expect(y[0]! - top).toBeLessThan(5);
    expect(fast).toBeLessThanOrEqual(T.overboard.leaf.speed); expect(y).toEqual([...y].sort((a, b) => a - b));
    expect(p).toMatchObject({ x: home, y: 600, rough: T.overboard.knockCost, copter: null });
    expect(payment(p, T).total).toBeLessThan(T.fare.start / T.fare.nugget);
    expect([w.stats.fell, w.stats.floated, tally(w).spare, w.failing, w.fellAt]).toEqual([0, 1, 1, 0, undefined]);
  });
  it('lands clear of the ledge, stands a moment, and is back 3 s after', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!; shove(p);
    const at: Record<string, number> = {}; let x = 0; story(w, p, 'waiting', () => { at[p.state] ??= w.t; if (p.state === 'landed') { x = p.x; expect(p.y).toBe(900); } });
    expect(x).toBeGreaterThan(700 + T.overboard.body.w / 2);
    expect(at.walking! - at.landed!).toBeCloseTo(T.overboard.stun, 1); expect(at.waiting! - at.walking!).toBeCloseTo(T.fare.respawnDelay, 1);
  });
  it('each level of it saves one more; the next fall is fatal, and without any the first is', () => {
    for (const n of [0, 1, 2]) {
      const w = world(cliff(), n ? { chute: n } : {});
      for (let i = 0; i < n; i++) { const p = w.passengers.find(q => q.state === 'waiting')!; expect(leavesLeft(w)).toBe(n - i); shove(p); expect(story(w, p, 'waiting')).toEqual(HOME); }
      expect([leavesLeft(w), w.stats.fell]).toEqual([0, 0]);
      shove(w.passengers.find(q => q.state === 'waiting')!); expect(run(w, 1.2)).toContain('passengerFell'); expect(w.stats).toMatchObject({ fell: 1, floated: n });
    }
  });
  it('two pilots: their leaves add up, online and on one computer; two falling at once take one each', () => {
    const w = world(cliff(), { chute: 1 }, { chute: 2 }); expect(leavesLeft(w)).toBe(3);
    const two = newWorld(apart(cliff(), T), ['a', 'b'], T, [{ chute: 1 }, {}]); for (let i = 0; i < 5; i++) stepWorld(two, {}, pairSystems(two.level)); expect(leavesLeft(two)).toBe(1);
    const v = world(cliff(), { chute: 1 }, {}), [p] = v.passengers, q = { ...p!, id: 99 }; v.passengers.push(q); shove(p!); shove(q);
    expect(run(v, 1.2)).toContain('passengerFell'); expect(v.stats).toMatchObject({ fell: 1, floated: 1 }); expect(v.passengers).toContain(p);
  });
  it('a pilot who leaves takes theirs along, never below none', () => {
    const w = world(cliff(), {}, { chute: 2 }); shove(w.passengers[0]!); run(w, 1); w.copters.pop(); expect(leavesLeft(w)).toBe(0);
  });
  it('stays shut over water and over their own ledge', () => {
    const wet = world(cliff({ water: [{ x: 700, y: 800, w: 400, h: 100 }] }), { chute: 1 }), p = wet.passengers[0]!; shove(p); expect(story(wet, p, 'swimming')).toEqual(['knocked', 'swimming']);
    const dry = world(cliff(), { chute: 1 }), q = dry.passengers[0]!; shove(q, -1); expect(story(dry, q, 'waiting')).toEqual(['knocked', 'stunned', 'walkingBack', 'waiting']);
    expect([leavesLeft(wet), leavesLeft(dry)]).toEqual([1, 1]);
  });
  it('knocked from further in, it opens only once they are past the edge, not back onto the ledge', () => {
    for (let x = 600; x < 700; x += 5) {
      const w = world(cliff(), { chute: 1 }), p = Object.assign(w.passengers[0]!, { x }); shove(p);
      let opened = NaN; const s = story(w, p, 'waiting', () => { if (p.state === 'floating' && Number.isNaN(opened)) opened = p.x; });
      expect([HOME, ['knocked', 'stunned', 'walkingBack', 'waiting']], `${x}`).toContainEqual(s); expect(w.stats.floated).toBe(s.includes('floating') ? 1 : 0);
      if (s.includes('floating')) expect(opened, `${x}: opened over the ledge`).toBeGreaterThan(700); // the ledge ends at 700
    }
  });
  it('a wall stops them, and so does the edge of the level', () => {
    const wall = { x: 760, y: 300, w: 40, h: 600 }, w = world(cliff({ solids: [...cliff().solids, wall] }), { chute: 1 }), p = w.passengers[0]!; shove(p);
    expect(story(w, p, 'waiting', () => { if (p.state !== 'waiting') expect(p.x).toBeLessThanOrEqual(760); })).toEqual(HOME);
    const e = world(cliff({ width: 720, solids: [{ x: 0, y: 900, w: 720, h: 100 }, { x: 300, y: 600, w: 400, h: 40 }], caves: [cliff().caves[0]!, { n: 2, x: 20, w: 200, floor: 900 }] }), { chute: 1 }), q = e.passengers[0]!; shove(q);
    expect(story(e, q, 'waiting', () => expect(q.x).toBeLessThanOrEqual(720))).toEqual(HOME);
  });
  it('a copter flown into them does nothing, floating or down', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!; shove(p); let hit = 0;
    const s = story(w, p, 'walking', () => { if (p.state === 'floating' || p.state === 'landed') { hit++; Object.assign(w.copters[0]!, { x: p.x, y: p.y - 40, vx: 0, vy: 0, dead: 0, ground: false }); expect(w.events.some(e => e.type === 'passengerKnocked')).toBe(false); } });
    expect(hit).toBeGreaterThan(60); expect(s).toEqual(HOME.slice(0, 4));
  });
});

describe('water, a taken spot, and the end of the level', () => {
  it('water that rises over the landing spot on the way down: they swim, and the leaf is used up', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!; shove(p); run(w, 0.5); expect(p.state).toBe('floating');
    w.level = { ...w.level, water: [{ x: 700, y: 800, w: 400, h: 100 }] };
    expect(story(w, p, 'swimming')).toEqual(['floating', 'swimming']); expect(p.y).toBe(800); expect(leavesLeft(w)).toBe(0); expect(p.air).toBeGreaterThan(0);
  });
  // review, 2026-12-26: water rising past them between two ticks let about 1 in 100 fall through it to their death, or spend a leaf
  it('rising water catches every fall into it, wherever its surface is on the tick they reach it, and no leaf is spent', () => {
    const lv = cliff({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 400, h: 300 }, { x: 1500, y: 300, w: 500, h: 40 }],
      caves: [cliff().caves[0]!, { n: 2, x: 1560, w: 360, floor: 300 }], start: { x: 1700, y: 249 }, water: [{ x: 700, y: 850, w: 1300, h: 50, rise: { to: 650, speed: 6, delay: 0 } }] }, 1);
    for (let k = 0; k < 300; k++) {
      const w = world(lv, { chute: 1 }), p = w.passengers[0]!; w.t = k / 60; shove(p);
      const seen = run(w, 1.5);
      expect(seen, `${k}`).not.toContain('passengerFell'); expect(p.state, `${k}`).toBe('swimming'); expect(w.stats.floated, `${k}`).toBe(0);
    }
  });
  it('water that has already closed over them, floating or standing there, sweeps them up', () => {
    for (const state of ['floating', 'landed']) {
      const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!; shove(p); story(w, p, state);
      w.level = { ...w.level, water: [{ x: 700, y: 650, w: 400, h: 250 }] }; if (state === 'floating') p.y = 700;
      run(w, 0.1); expect(p, state).toMatchObject({ state: 'swimming', y: 650 }); expect(waterNow(w.level, w.t)).toHaveLength(1);
    }
  });
  it('their own cave under water meanwhile: they come back swimming there, not lost', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!; shove(p); story(w, p, 'walking');
    w.level = { ...w.level, water: [{ x: 300, y: 560, w: 400, h: 40 }] }; expect(flooded(w, 1)).toBe(true);
    const s = story(w, p, 'swimming'); expect(s.at(-1)).toBe('swimming'); expect(p).toMatchObject({ x: waitX(w, 1), y: 560 });
  });
  it('someone else on their spot meanwhile: both wait, and a copter takes one after the other', () => {
    const w = world(cliff({}, 2), { chute: 1, seat: 1 }), p = w.passengers[0]!; shove(p); story(w, p, 'waiting');
    let q = w.passengers.find(o => o !== p); if (!q) { q = { ...p, id: 50 }; w.passengers.push(q); }
    run(w, 1); expect(w.passengers.filter(o => o.from === 1 && o.state === 'waiting').length).toBe(2);
    Object.assign(w.copters[0]!, { x: 440, y: 600 - H / 2, vx: 0, vy: 0, ground: true });
    run(w, 9, () => expect(w.events.some(e => e.type === 'passengerKnocked')).toBe(false));
    expect(w.passengers.filter(o => o.state === 'riding').map(o => o.id).sort()).toEqual([p.id, q.id].sort());
  });
  it('the level neither ends nor sticks while the last one floats: it is cleared once they are delivered', () => {
    const w = world(cliff({}, 1), { chute: 1 }), p = w.passengers[0]!; shove(p); story(w, p, 'waiting', () => expect(w.done).toBe(false));
    Object.assign(w.copters[0]!, { x: 440, y: 600 - H / 2, vx: 0, vy: 0, ground: true }); run(w, 6); expect(p.state).toBe('riding');
    Object.assign(w.copters[0]!, { x: 1740, y: 900 - H / 2, vx: 0, vy: 0, ground: true }); run(w, 9); expect([w.done, isFailed(w), w.delivered]).toEqual([true, false, 1]);
  });
  it('in every level, from every pad, either way: nobody on a leaf is lost or stuck', () => {
    for (const lv of LEVELS) for (const cave of lv.caves) for (const dir of [1, -1] as const) for (const at of [cave.x + cave.w - 1, cave.x + 1]) {
      const w = newWorld({ ...lv, fares: [{ from: cave.n, to: cave.n === 1 ? 2 : 1, weight: 'normal' }], ptero: null }, ['a'], T, [{ chute: 2 }]); w.copters[0]!.x = -9999; run(w, T.dt);
      const p = w.passengers[0]; if (!p) continue;
      p.x = at; shove(p, dir); const s = story(w, p, 'waiting', () => { if (p.state === 'swimming') w.passengers = []; }), name = `${lv.name} ${cave.n} ${dir}: ${s}`;
      expect(w.stats.fell, name).toBe(0); if (w.passengers.length) expect(s.at(-1), name).toBe('waiting');
    }
  }, 60_000);
});

describe('in the shop and online', () => {
  const chute = UPGRADES.find(u => u.id === 'chute')!;
  it('40, then 76, sold back at the same; an old save loads, and one with it', () => {
    const one = buy({ nuggets: 136, gear: {} }, chute)!, two = buy(one, chute)!; expect([one, two]).toEqual([{ nuggets: 88, gear: { chute: 1 } }, { nuggets: 0, gear: { chute: 2 } }]); expect(buy({ ...two, nuggets: 999 }, chute)).toBeNull();
    expect([sell(two, chute)!, sell(one, chute)!]).toEqual([one, { nuggets: 136, gear: {} }]);
    const saved = (gear: object) => parsePurse(JSON.stringify({ v: 1, nuggets: 5, gear })).gear; expect([saved({ hook: 1 }), saved({ hook: 1, chute: 2 }), saved({ chute: 9 })]).toEqual([{ hook: 1 }, { hook: 1, chute: 2 }, { chute: 2 }]);
    expect([isGear({ chute: 2 }), isGear({ chute: 3 })]).toEqual([true, false]);
  });
  it('not in a race', () => expect(leavesLeft(newWorld(course(), ['a'], T, [{ chute: 2 }]))).toBe(0));
  it('the guest\'s leaf saves too, and it sees every step and the count', () => {
    const [a, b] = memoryPair(), host = new HostSession([cliff()], 'hero-b', T, a), guest = new GuestSession([cliff()], 'heroine-c', T, b, { chute: 1 });
    a.connect(); a.flush(); b.flush(); a.flush();
    const go = (n: number, each = () => {}) => { for (let i = 0; i < n; i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); each(); } };
    go(6); host.skipIntro(); go(6); expect([leavesLeft(host.world), leavesLeft(guest.world)]).toEqual([1, 1]);
    const p = host.world.passengers[0]!; shove(p); const s: string[] = []; go(seconds(9), () => { const q = guest.world.passengers.find(o => o.id === p.id)!.state; if (s.at(-1) !== q) s.push(q); });
    expect(s.filter((_, i) => i || s[0] !== 'waiting')).toEqual(HOME); expect(guest.world.stats.floated).toBe(1); expect(leavesLeft(guest.world)).toBe(0);
  });
  it('a snapshot with a wrong count or state is refused, and the version before is told so', () => {
    const w = world(cliff(), { chute: 1 }), snap = (stats: object, p: object = {}) => { const s = snapshotOf(w, 0, 0, []); return decode({ t: 'snap', s: { ...s, stats: { ...s.stats, ...stats }, passengers: s.passengers.map(q => ({ ...q, ...p })) } }); };
    for (const state of ['floating', 'landed']) expect(snap({ floated: 1 }, { state })).not.toBeNull();
    for (const floated of [undefined, -1, 0.5, 'x']) expect(snap({ floated })).toBeNull(); expect(snap({}, { state: 'flying' })).toBeNull();
    expect(PROTOCOL).toBe(7); expect(decode({ t: 'hello', v: 5, pilot: 'hero-b', gear: {} })).toEqual({ t: 'otherVersion' });
    expect(decode({ t: 'hello', v: 6, pilot: 'hero-b', gear: {} })).toEqual({ t: 'otherVersion' }); // the 35 levels before the caves: the same number would mean another map
  });
});

describe('what is seen and heard', () => {
  it('the leaf unfolds, stays, folds after landing; they fade before they go, with no bubble, and rustle once', () => {
    const w = world(cliff(), { chute: 1 }), p = w.passengers[0]!, ears = new Ears(), leaf: number[] = [], heard: string[] = []; let faded = 1; shove(p);
    story(w, p, 'walking', () => { heard.push(...ears.listen(w, w.events, T.dt).map(c => c.sound)); const q = passengerPose(p, w); if (p.state === 'floating') { leaf.push(q.leaf!); expect(Math.abs(q.x - p.x)).toBeLessThanOrEqual(4); } if (p.state === 'landed') faded = q.alpha; if (p.state !== 'walking') expect(bubbleOf(p, w)).toBeUndefined(); });
    expect(leaf[0]).toBeLessThan(0.1); expect(leaf.at(-1)).toBe(1); expect(faded).toBeLessThan(0.1); expect(heard.filter(s => s === 'tree-shake')).toHaveLength(1);
  });
  it('the results name them, only when there were any', () => {
    expect(levelLines(newStats(), 5)[1]).not.toContain('Floated'); expect(levelLines({ ...newStats(), floated: 2 }, 5)[1]).toContain('Floated 2');
    expect(textWidth(levelLines({ ...newStats(), knocked: 99, fell: 22, rescued: 99, drowned: 22, floated: 4 }, 88)[1]!, 2)).toBeLessThan(860);
  });
});
