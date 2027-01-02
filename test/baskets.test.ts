import { describe, expect, it, vi } from 'vitest';
import { BasketLayer, basketNews, carrierAnchor, basketPose, carrierPose, lengthOf, type BasketArt } from '../src/app/basketArt';
import { placeBubbles } from '../src/app/bubblePlace';
import { BODY } from '../src/app/spriteRender';
import { AfterLevel } from '../src/app/afterLevel';
import { basketBox, baskets, inRock, planBaskets, pranked, pranksAllowed, PRIZES, type Basket, type DropSpot, type Prize } from '../src/core/baskets';
import { blockers } from '../src/core/collide';
import { input as inp } from './helpers';
import { hostSystems } from '../src/core/game';
import { overlaps } from '../src/core/geom';
import { testLevel, type Level } from '../src/core/level';
import { pairSystems } from '../src/core/pair';
import { dueAt } from '../src/core/passengers';
import { pilotStats } from '../src/core/stats';
import { suppliesFor } from '../src/core/upgrades';
import { PurseStore } from '../src/app/purse';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { dropSpots } from '../src/level/drops';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { flightDistances, RULES } from '../src/level/validate';
import { decode, PROTOCOL, snapshotOf } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { earn } from './earnings';
import { seconds, T } from './helpers';

const B = T.basket;
const lv = testLevel({ name: 'baskets', fares: [{ from: 1, to: 2, weight: 'normal', at: 5 }, { from: 2, to: 1, weight: 'normal', at: 70 }, { from: 1, to: 2, weight: 'normal', at: 140 }] });
const SPOT: DropSpot = { x: 1000, y: 900, water: false, from: 620 };
/** A world on the test level with a basket already lying at the spot (or `state`), holding `prize`. */
function withBasket(prize: Prize, over: Partial<Basket> = {}, level: Level = lv, pilots = ['hero-b']): World {
  const w = newWorld(level, pilots, T);
  w.copters.forEach((c, i) => Object.assign(c, { x: 300 + 1400 * i })); // away from it
  w.baskets = { plan: [], basket: null, found: {}, pranks: {}, n: 1 };
  w.t = 30;
  w.baskets.basket = { n: 0, x: 1000, landY: 900, water: false, carrierY: 620, dropT: 20, y: 900, state: 'lying', since: 25, prize, ...over };
  return w;
}
/** The copter moved into the basket at the spot. */
const onto = (w: World, id = 0) => { const c = w.copters.find(k => k.id === id)!; Object.assign(c, { x: 1000, y: 900 - T.copter.h / 2 - 4, vx: 0, vy: 0 }); return c; };
const step = (w: World, n = 1, input = inp()) => { for (let i = 0; i < n; i++) stepWorld(w, { 0: input, 1: input }, hostSystems([0, 1])); };

describe('the plan: one or two a level, on their own random numbers', () => {
  it('none in a race, none without a spot to land on', () => {
    for (const r of RACES) expect(planBaskets(newWorld(r, ['hero-b'], T), dropSpots(r, T))).toBeUndefined();
    expect(planBaskets(newWorld(lv, ['hero-b'], T), [])).toBeUndefined();
  });
  it('1 or 2 drops, after the first seconds, a gap apart, within about the level\'s length', () => {
    let two = 0;
    LEVELS.forEach(level => {
      const w = newWorld(level, ['hero-b'], T), bw = planBaskets(w, dropSpots(level, T));
      if (!bw) return;
      const last = Math.max(dueAt(w, level.fares.length - 1), level.fares.length * B.perFare);
      expect(bw.plan.length).toBeGreaterThanOrEqual(1);
      expect(bw.plan.length).toBeLessThanOrEqual(2);
      two += Number(bw.plan.length === 2);
      bw.plan.forEach((d, i) => {
        expect(d.at, level.name).toBeGreaterThanOrEqual(B.first);
        if (!i) expect(d.at, level.name).toBeLessThanOrEqual(B.first + B.spread); // the first soon after the start
        expect(d.at, level.name).toBeLessThan(last);
        if (i) expect(d.at - bw.plan[i - 1]!.at).toBeGreaterThanOrEqual(B.gap);
      });
    });
    expect(two / LEVELS.length).toBeGreaterThan(0.2); // two on about a third
    expect(two / LEVELS.length).toBeLessThan(0.45);
  });
  it('at least one comes on every level, for a careful pilot and a quick one, landing on their screen', () => {
    LEVELS.forEach(level => ['', '#2'].forEach(salt => [true, false].forEach(normal => {
      const b = earn({ ...level, name: level.name + salt }, normal, {}, true).baskets;
      expect(b.dropped, `${level.name}${salt} ${normal ? 'normal' : 'quick'}`).toBeGreaterThanOrEqual(1);
      expect(b.shown).toBe(b.dropped);
    })));
  }, 300000);
  it('the same every time for a level, and the passengers come out exactly as without baskets', () => {
    const run = (on: boolean) => {
      const w = newWorld(LEVELS[21]!, ['hero-b'], T);
      if (on) w.baskets = planBaskets(w, dropSpots(w.level, T));
      for (let i = 0; i < seconds(90); i++) stepWorld(w, { 0: inp() }, hostSystems([0]));
      return { out: w.passengers.map(p => [p.id, p.from, p.to, p.state]), b: JSON.stringify(w.baskets ?? null) };
    };
    expect(run(true).out).toEqual(run(false).out);
    expect(run(true).b).toBe(run(true).b);
  });
  it('the contents: mostly nuggets and fruit, a prank about one in five, a feather seldom', () => {
    const o = B.odds, total = Object.values(o).reduce((a, b) => a + b, 0);
    expect((o.bees + o.mushroom) / total).toBeCloseTo(0.2, 1);
    expect(o.nuggets).toBeGreaterThan(o.cake);
    expect(o.fruit).toBeGreaterThan(o.cake);
    expect(o.feather).toBeLessThan(Math.min(o.cake, o.drum));
    expect(Object.keys(o).sort()).toEqual([...PRIZES].sort());
  });
});

describe('where they land: reachable by copter on every level', () => {
  LEVELS.forEach((level, i) => {
    const name = LEVEL_FILES[i]!.split('/').pop()!.replace('.tmj', '');
    it(`${name}: on rock or water, out of rock, off the pads, out of the water, flown to from the start`, () => {
      const spots = dropSpots(level, T), rocks = blockers(level);
      expect(spots.length).toBeGreaterThan(0);
      const reach = flightDistances(level, T, { x: level.start.x, y: level.start.y - RULES.flyMargin });
      for (const s of spots) {
        const box = basketBox({ x: s.x, y: s.y }, B.size);
        expect(rocks.some(r => overlaps(r, box)), `${s.x},${s.y} in rock`).toBe(false);
        expect(s.water || rocks.some(r => r.y === s.y && s.x >= r.x && s.x <= r.x + r.w), 'on a rock top').toBe(true);
        expect(level.caves.some(c => Math.abs(s.x - (c.x + c.w / 2)) < c.w / 2 && Math.abs(s.y - c.floor) < 60), 'on a pad').toBe(false);
        expect(level.water.some(b => s.x > b.x && s.x < b.x + b.w && s.y > (b.rise ? b.rise.to : b.y)), 'under water').toBe(false);
        // over it, or aside by less than the copter's and the basket's half widths (it touches the basket from there)
        expect([0, -1, 1, -2, 2].some(d => [0, 1, 2, 3].some(k => reach({ x: s.x + d * B.size, y: s.y - B.size - T.copter.h / 2 - k * RULES.grid }) >= 0)), 'reachable').toBe(true);
        expect(2 * B.size).toBeLessThan((T.copter.w + B.size) / 2);
        expect(s.from).toBeLessThan(s.y - B.size);
        expect(s.from).toBeGreaterThanOrEqual(B.size);
      }
    });
  });
  it('a basket falls past rock on its way down (cannot be caught there), never rests in it', () => {
    const shelf = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 900, y: 700, w: 200, h: 30 }] });
    const w = withBasket('nuggets', { state: 'falling', y: 600, carrierY: 600, dropT: 30, since: 0 }, shelf), c = w.copters[0]!;
    let inside = 0;
    for (let i = 0; i < seconds(5); i++) {
      step(w);
      const b = w.baskets!.basket!;
      if (inRock(shelf, b, B.size)) { inside++; Object.assign(c, { x: b.x, y: b.y }); } else Object.assign(c, { x: 200, y: 400 });
    }
    expect(inside).toBeGreaterThan(0);
    expect(w.baskets!.basket).toMatchObject({ state: 'lying', y: 900 }); // went on down, never caught inside the shelf
  });
});

describe('the carrier and the catch', () => {
  it('the carrier crosses left to right at a steady speed, worked out from the drop alone, and lets go of the basket where it falls on from', () => {
    const art = Object.values(import.meta.glob<BasketArt>('../public/sprites/baskets.json', { eager: true, import: 'default' }))[0]!, go = art.anims['rider-letgo']!, L = lengthOf(go);
    const b = { x: 800, carrierY: 500 }, at = (u: number) => carrierAnchor(art, b, u, B.carrierSpeed, B.fallSpeed);
    expect(at(1).x - at(0).x).toBeCloseTo(B.carrierSpeed);
    expect(at(1).y).toBe(at(-3).y);
    // at the end of the let-go frames their last basket point is right where the basket is then
    const f = go.frames.at(-1)!, r = go.basket!.at(-1)!, end = at(L);
    expect(end.x - f.ax + r[0]).toBeCloseTo(b.x);
    expect(end.y - f.ay + r[1]).toBeCloseTo(b.carrierY + B.fallSpeed * L);
  });
  it('the carrier touches nothing: a copter where it flies flies on as without it', () => {
    const fly = (on: boolean) => {
      const w = newWorld(lv, ['hero-b'], T), c = w.copters[0]!;
      if (on) { w.baskets = { plan: [], basket: null, found: {}, pranks: {}, n: 1 }; w.baskets.basket = { n: 0, x: 1000, landY: 900, water: false, carrierY: 500, dropT: w.t + 10, y: 500, state: 'carried', since: 0, prize: 'nuggets' }; }
      Object.assign(c, { x: 1000 - 2 * B.carrierSpeed, y: 500 });
      step(w, seconds(3), inp({ up: true }));
      return [c.x, c.y, c.vx, c.vy, c.stamina];
    };
    expect(fly(true)).toEqual(fly(false));
  });
  it('caught by flying into it, in the air or lying; not before its leaf is open', () => {
    const early = withBasket('nuggets', { state: 'falling', y: 640, dropT: 30 - B.open / 2, since: 0 });
    const c = early.copters[0]!; Object.assign(c, { x: 1000, y: 640, vx: 0, vy: 0 });
    stepWorld(early, { 0: inp() }, [baskets]);
    expect(early.baskets!.basket).not.toBeNull();
    const air = withBasket('nuggets', { state: 'falling', y: 640, dropT: 29, since: 0 });
    Object.assign(air.copters[0]!, { x: 1000, y: 640, vx: 0, vy: 0 });
    stepWorld(air, { 0: inp() }, [baskets]);
    expect(air.baskets!.basket).toBeNull();
    const lying = withBasket('nuggets'); onto(lying); step(lying);
    expect(lying.baskets!.basket).toBeNull();
    expect(lying.baskets!.found[0]).toBeGreaterThanOrEqual(B.nuggets[0]);
    expect(lying.events).toContainEqual({ type: 'basketCaught', copter: 0, prize: 'nuggets' });
  });
  it('it lies 15 s, then goes; first there keeps it', () => {
    const w = withBasket('fruit', { since: 30 });
    step(w, seconds(B.lie) - 2);
    expect(w.baskets!.basket).not.toBeNull();
    step(w, 3);
    expect(w.baskets!.basket).toBeNull();
    const two = withBasket('nuggets', {}, lv, ['hero-b', 'heroine-c']);
    onto(two, 1); step(two);
    expect(two.baskets!.found).toEqual({ 1: expect.any(Number) });
  });
  it('the carrier, then the leaf, then in front: the stages the art shows', () => {
    const art = Object.values(import.meta.glob<BasketArt>('../public/sprites/baskets.json', { eager: true, import: 'default' }))[0]!, letgo = lengthOf(art.anims['rider-letgo']);
    expect(carrierPose(art, -1).anim).toBe('rider-fly');
    expect(carrierPose(art, letgo / 2).anim).toBe('rider-letgo');
    expect(carrierPose(art, letgo + 0.1).anim).toBe('rider-wave');
    expect(carrierPose(art, 3).anim).toBe('rider-empty');
    expect(lengthOf(art.anims['rider-wave']) / 8).toBeGreaterThanOrEqual(0.15); // about 3 arm changes a second
    const b: Basket = { n: 0, x: 0, landY: 900, water: false, carrierY: 600, dropT: 10, y: 620, state: 'falling', since: 0, prize: 'fruit' };
    expect(basketPose(art, b, 10.3, B.open, B.lie)).toMatchObject({ anim: 'rider-fall', back: true });
    expect(basketPose(art, b, 10 + B.open + 0.1, B.open, B.lie)).toMatchObject({ anim: 'rider-unfold', back: false });
    expect(basketPose(art, b, 12, B.open, B.lie)).toMatchObject({ anim: 'drift', back: false });
    expect(basketPose(art, { ...b, state: 'lying', since: 20 }, 20 + B.lie - 1.5, B.open, B.lie).fade).toBeCloseTo(0.5);
    expect(B.open).toBeGreaterThan(letgo); // the carrier's frames hold it, then it falls hazed behind
    // every anim the game names is in the art
    for (const n of ['rider-fly', 'rider-letgo', 'rider-wave', 'rider-empty', 'rider-fall', 'rider-unfold', 'drift', 'land', 'lying', 'float', 'blink', 'burst', 'swarm', 'swarm-off', 'dizzy', 'swap']) expect(art.anims[n], n).toBeDefined();
    expect(art.anims['rider-fly']!.basket).toHaveLength(art.anims['rider-fly']!.frames.length);
    for (const p of PRIZES) expect(art.icons[p], p).toBeDefined();
  });
});

describe('what is in it', () => {
  it('fruit fills stamina; a one-time item works at once for the rest of the level; one already working is nuggets instead', () => {
    const f = withBasket('fruit'), c = onto(f); c.stamina = 10; step(f);
    expect(c.stamina).toBe(T.stamina.max);
    expect(f.events.some(e => e.type === 'fruitEaten')).toBe(true); // the guest eats it too
    const k = withBasket('cake'); onto(k); step(k);
    expect(suppliesFor(k, 0)).toEqual(['cake']);
    const twice = withBasket('cake'); twice.gear[0] = { cake: 1 }; onto(twice); step(twice);
    expect(suppliesFor(twice, 0)).toEqual(['cake']);
    expect(twice.baskets!.found[0]).toBeGreaterThan(0);
  });
  it('a caught item is not packed for the next level: it is used up with this one, like a bought one', () => {
    const w = withBasket('drum'); onto(w); step(w);
    expect(w.gear[0]).toEqual({ drum: 1 });
  });
  it('bees push the copter about for 3 s and never hurt it; a mushroom swaps left and right for 10 s', () => {
    const w = withBasket('bees'), c = onto(w); step(w);
    expect(w.baskets!.pranks[0]!.bees).toBeCloseTo(w.t + B.bees, 1);
    const hurt = c.hurt, stamina = c.stamina, x = c.x;
    step(w, seconds(1));
    expect(c.hurt).toBe(hurt);
    expect(c.stamina).toBeGreaterThanOrEqual(stamina - 0.01 - seconds(1) * 0); // resting: bees take none
    expect(c.x).not.toBe(x);
    const m = withBasket('mushroom'); onto(m); step(m);
    expect(pranked(m, 0, inp({ left: true, up: true }))).toEqual(inp({ right: true, up: true }));
    expect(pranked(m, 0, inp({ right: true, drop: true }))).toEqual(inp({ left: true, drop: true }));
    m.t += B.mixed;
    expect(pranked(m, 0, inp({ left: true }))).toEqual(inp({ left: true }));
  });
  it('the mushroom ends on a crash, and at the level\'s end', () => {
    const m = withBasket('mushroom'); onto(m); step(m);
    m.events = [{ type: 'crash', copter: 0 }];
    baskets(m);
    expect(pranked(m, 0, inp({ left: true }))).toEqual(inp({ left: true }));
    const d = withBasket('mushroom'); onto(d); step(d);
    d.done = true; baskets(d);
    expect(d.baskets!.pranks).toEqual({});
  });
  it('the swap is done once, where the copter is flown: the same for keys, pad and touch (they are all one PilotInput)', () => {
    const a = withBasket('mushroom', {}, lv, ['hero-b', 'heroine-c']); onto(a, 0); step(a);
    const c = a.copters[0]!, x = c.x;
    Object.assign(c, { y: 500, vx: 0, vy: 0, ground: false });
    for (let i = 0; i < seconds(1); i++) stepWorld(a, { 0: inp({ left: true, up: true }), 1: inp() }, pairSystems(lv));
    expect(c.x).toBeGreaterThan(x); // left flew right: swapped once, not twice
  });
  it('no prank while one is on: it is nuggets instead', () => {
    const w = withBasket('mushroom', {}, lv, ['hero-b', 'heroine-c']); onto(w, 0); step(w);
    w.baskets!.basket = { ...withBasket('bees').baskets!.basket! };
    onto(w, 1); Object.assign(w.copters[0]!, { x: 200 }); step(w);
    expect(w.baskets!.pranks[1]).toBeUndefined();
    expect(w.baskets!.found[1]).toBeGreaterThan(0);
  });
  it('no pranks on the learning levels nor with rising water (a narrow chimney or a closing cave is no place to lose control)', () => {
    const banned = LEVELS.filter(l => !pranksAllowed(l)).map(l => l.name);
    expect(banned).toEqual(LEVELS.filter(l => l.mayLose || l.water.some(b => b.rise)).map(l => l.name));
    for (const level of LEVELS.filter(l => !pranksAllowed(l))) {
      const bw = planBaskets(newWorld(level, ['hero-b'], T), dropSpots(level, T));
      for (const d of bw?.plan ?? []) expect(['bees', 'mushroom']).not.toContain(d.prize);
    }
  });
});

describe('fair play', () => {
  it('never needed: every level is cleared without catching one (and flying with them on changes nothing else)', () => {
    for (const i of [3, 21, 30]) {
      const off = earn(LEVELS[i]!, true), on = earn(LEVELS[i]!, true, {}, true);
      expect(off.done && on.done).toBe(true);
    }
  }, 60000);
  it('not while the level ends: on the last trip, no more drops', () => {
    const w = newWorld(lv, ['hero-b'], T);
    w.baskets = planBaskets(w, [SPOT])!;
    w.delivered = lv.fares.length - 1;
    step(w);
    expect(w.baskets.plan).toEqual([]);
    expect(w.baskets.basket).toBeNull();
  });
  it('dropped near a pilot, each in turn: neither is always the one', () => {
    const near: number[] = [];
    for (let n = 0; n < 12; n++) {
      const w = newWorld(lv, ['hero-b', 'heroine-c'], T);
      Object.assign(w.copters[0]!, { x: 300, y: 800 }); Object.assign(w.copters[1]!, { x: 1700, y: 800 });
      w.baskets = planBaskets(w, [{ ...SPOT, x: 400 }, { ...SPOT, x: 1600 }])!;
      w.baskets.n = n; w.baskets.plan = [{ at: 0, prize: 'nuggets' }];
      step(w);
      near.push(w.baskets.basket!.x < 1000 ? 0 : 1);
    }
    expect(new Set(near)).toEqual(new Set([0, 1]));
  });
  it('small money: what baskets can hold is at most about a tenth of a normal pilot\'s pay', () => {
    let pay = 0, extra = 0;
    LEVELS.forEach(level => {
      pay += earn(level, true).nuggets;
      const bw = planBaskets(newWorld(level, ['hero-b'], T), dropSpots(level, T)), avg = (B.nuggets[0] + B.nuggets[1]) / 2;
      for (const d of bw?.plan ?? []) if (d.prize === 'nuggets') extra += avg;
    });
    expect(extra / pay).toBeLessThanOrEqual(0.1);
    expect(extra / pay).toBeGreaterThan(0.03); // and worth a detour
  }, 120000);
  it('paid with the level: a failed one pays nothing, as before', () => {
    const run = (failed: boolean) => {
      const box = new Map<string, string>(), purse = new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
      const session = new HostSession([lv, lv], 'hero-b', T), after = new AfterLevel(session, purse, 2, () => {}, () => {});
      session.world.baskets = { plan: [], basket: null, found: { 0: 6 }, pranks: {}, n: 1 };
      pilotStats(session.world.stats, 0).nuggets = 20;
      Object.assign(session.world, { done: true, failing: failed ? T.failShow : 0 });
      after.update(0.1);
      return purse.get().nuggets;
    };
    expect(run(false)).toBe(26);
    expect(run(true)).toBe(0);
  });
});

describe('online: the host decides', () => {
  const pair = (guestBaskets = true) => {
    const [a, b] = memoryPair(), drops = (l: Level) => l === lv ? [SPOT] : [];
    const host = new HostSession([lv, lv], 'hero-b', T, a, 0, {}, undefined, drops), guest = new GuestSession([lv, lv], 'heroine-c', T, b, {});
    if (!guestBaskets) { const send = b.send.bind(b); b.send = m => send(m.t === 'hello' ? (({ baskets: _, ...rest }) => rest)(m) as typeof m : m); }
    host.skipIntro();
    const run = (n: number) => { for (let i = 0; i < n; i++) { host.tick(inp()); guest.tick(inp()); a.flush(); b.flush(); } };
    a.connect(); a.flush(); b.flush(); a.flush(); run(6);
    return { host, guest, run };
  };
  it('the snapshot carries the baskets, checked; an older build ignores the field', () => {
    const w = withBasket('bees'), s = snapshotOf(w, 0, 0, []);
    expect(decode({ t: 'snap', s })).not.toBeNull();
    expect(decode({ t: 'snap', s: { ...s, baskets: { ...s.baskets, basket: { ...s.baskets!.basket, prize: 'gold' } } } })).toBeNull();
    expect(decode({ t: 'snap', s: { ...s, baskets: { ...s.baskets, found: { 0: 1e9 } } } })).toBeNull();
    expect(PROTOCOL).toBe(8);
  });
  it('the guest draws them from the host, says it knows them, and flies its own copter under its prank', () => {
    const { host, guest, run } = pair();
    expect(host.world.baskets).toBeDefined();
    host.world.baskets!.basket = withBasket('mushroom').baskets!.basket;
    run(3);
    expect(guest.world.baskets?.basket?.prize).toBe('mushroom');
    host.world.baskets!.pranks[1] = { bees: 0, mixed: host.world.t + 5 };
    run(3);
    expect(pranked(guest.world, 1, inp({ left: true }))).toEqual(inp({ right: true }));
  });
  it('a peer cannot claim one: a guest\'s events are only its own flight\'s, and a basket in its snapshot changes nothing on the host', () => {
    const flight = { level: 0, c: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, stamina: 1, ground: false, dead: 0 } };
    expect(decode({ t: 'flight', ...flight, ev: [{ type: 'basketCaught', copter: 1, prize: 'nuggets' }] })).toBeNull();
    const { host, run } = pair();
    host.world.baskets!.basket = withBasket('nuggets').baskets!.basket;
    run(5); // the guest's copter is far from it: nothing it says gets it
    expect(host.world.baskets!.basket).not.toBeNull();
    expect(host.world.baskets!.found).toEqual({});
  });
  it('an older guest (no word of baskets in its hello): none while it is here, so it never sees an event it would refuse', () => {
    const { host, guest, run } = pair(false);
    expect(host.world.baskets).toMatchObject({ plan: [], basket: null });
    run(3);
    expect(guest.world.baskets).toBeUndefined();
  });
});

describe('the screen reader', () => {
  it('says what was caught, that left and right are swapped, and when it ends', () => {
    const w = withBasket('mushroom');
    expect(basketNews(w, [{ type: 'basketCaught', copter: 0, prize: 'mushroom' }], [0], [false])).toEqual(['You caught a basket: a mushroom! Left and right are swapped for 10 seconds.']);
    expect(basketNews(w, [], [0], [true])).toEqual(['Left and right are back.']);
    expect(basketNews(w, [{ type: 'basketCaught', copter: 1, prize: 'fruit' }], [0, 1], [false, false])).toEqual(['Pilot 2 caught a basket: a fruit, stamina full.']);
  });
});

describe('the baskets\' clouds', () => {
  const art = Object.values(import.meta.glob<BasketArt>('../public/sprites/baskets.json', { eager: true, import: 'default' }))[0]!;
  const layer = () => { const l = new BasketLayer(); l.load({ json: <T>() => art as T, picture: () => ({}) as ImageBitmap }); return l; };
  it('one a copter: the prize from the catch on, then the swap sign in the same cloud (no second one)', () => {
    const w = withBasket('mushroom'), l = layer();
    l.update(w, []); onto(w); step(w); l.update(w, w.events);
    const at = (t: number) => { w.t = t; return l.clouds(w); };
    const caught = w.t, now = at(caught);
    expect(now).toHaveLength(1);
    expect(now[0]!.pic.w).toBe(art.icons.mushroom!.frames[0]!.w); // the prize picture at once
    const later = at(caught + 2);
    expect(later).toHaveLength(1);
    expect(later[0]!.pic.w).toBe(art.anims.swap!.frames[0]!.w); // then the sign
    expect(later[0]!.kind).toBe(now[0]!.kind); // the same cloud: the same key and place
    expect(at(caught + B.mixed + 1)).toEqual([]);
  });
  it('the bees are drawn while they push and as they fly off, then no more (they stuck to the copter to the end of the level)', () => {
    const w = withBasket('bees'), l = layer();
    onto(w); step(w);
    const until = w.baskets!.pranks[0]!.bees, off = lengthOf(art.anims['swarm-off']), calls: string[] = [];
    const g = { save() {}, restore() {}, translate() {}, drawImage(_: unknown, sx: number, sy: number) { calls.push(`${sx},${sy}`); } } as unknown as CanvasRenderingContext2D;
    const at = (t: number, still = false) => { calls.length = 0; l.still = still; w.t = t; l.drawFront(g, w, { x: 0, y: 0, w: 960, h: 540 }); return [...calls]; };
    const of = (anim: string) => art.anims[anim]!.frames.map(f => `${f.x},${f.y}`);
    for (const still of [false, true]) {
      expect(of('swarm')).toContain(at(until - 1, still)[0]);
      expect(at(until + 0.01, still)).toEqual([of('swarm-off')[0]]);
      expect(at(until + off - 0.01, still)).toEqual([of('swarm-off').at(-1)]); // flying off, not frozen
      for (const later of [off + 0.01, 5, 120]) expect(at(until + later, still)).toEqual([]);
    }
  });
  it('they keep off a passenger standing near (their own avoid boxes in the placement)', () => {
    const body = { x: 90, y: 0, w: 40, h: 84 }, item = { ax: 110, ay: 140, w: 40, h: 30 };
    const [free] = placeBubbles([{ ...item, avoid: [body] }], { x: 0, y: 0, w: 960, h: 540 });
    expect(overlaps(free!, body)).toBe(false);
    expect(BODY.h).toBeGreaterThan(60);
  });
});

describe('the carrier on the screen', () => {
  const art = Object.values(import.meta.glob<BasketArt>('../public/sprites/baskets.json', { eager: true, import: 'default' }))[0]!, fw = art.anims['rider-fly']!.frames[0]!.w;
  const layer = () => { const l = new BasketLayer(); l.load({ json: <T>() => art as T, picture: () => ({}) as ImageBitmap }); return l; };
  /** Where the carrier was drawn (its left edge, world px: the context is in the view), or null. */
  const drawn = (l: BasketLayer, w: World, view: { x: number; y: number; w: number; h: number; z?: number }) => {
    let x: number | null = null;
    const g = { save() {}, restore() {}, translate() {}, drawImage(_: unknown, _sx: number, _sy: number, sw: number, _sh: number, ox: number) { if (x === null && sw === fw) x = ox; } } as unknown as CanvasRenderingContext2D;
    l.drawBehind(g, w, view);
    return x;
  };
  it('does not fly in a cave (only its basket drops)', () => {
    const w = withBasket('nuggets', { state: 'carried', dropT: 30 + B.lead, y: 620 }), view = { x: 520, y: 300, w: 960, h: 540 };
    w.t = w.baskets!.basket!.dropT;
    expect(drawn(layer(), w, view)).not.toBeNull();
    w.level = { ...w.level, biome: 'caves' };
    expect(drawn(layer(), w, view)).toBeNull();
  });
  for (const z of [1, 1 / 3]) it(`comes in from off the left and leaves off the right (view at size ${z.toFixed(2)}), also once caught`, () => {
    const w = withBasket('nuggets', { state: 'carried', dropT: 30 + B.lead, y: 620 }), l = layer(), view = { x: 1000 - 480 / z, y: 300, w: 960 / z, h: 540 / z, z };
    const first = drawn(l, w, view)!;
    expect(first + fw).toBeLessThanOrEqual(view.x); // off the left edge at first
    w.t = w.baskets!.basket!.dropT;
    const atDrop = drawn(l, w, view)!;
    expect(atDrop).toBeCloseTo(carrierAnchor(art, w.baskets!.basket!, 0, B.carrierSpeed, B.fallSpeed).x - art.anims['rider-letgo']!.frames[0]!.ax, 0); // on its line by the drop
    w.baskets!.basket = null; w.t += 1; // caught: the carrier flies on
    expect(drawn(l, w, view)).toBeGreaterThan(atDrop);
    w.t += (view.w + fw) / B.carrierSpeed;
    expect(drawn(l, w, view)).toBeNull(); // off the right, and gone
    w.t -= 3;
    expect(drawn(l, w, view)).toBeNull();
  });
  it('the picture behind it is painted afresh every frame (no trail), also for two and with the camera still', async () => {
    const { TerrainLayer } = await import('../src/app/terrain/terrainLayer');
    const calls: string[] = [], g = new Proxy({ canvas: { width: 960, height: 540 } } as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : (...a: unknown[]) => { if (k === 'clearRect') calls.push(`clear ${a.join(' ')}`); }) }) as unknown as CanvasRenderingContext2D;
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g, width: 960, height: 540 }) }); vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number) {} });
    const back = { getContext: () => g } as unknown as HTMLCanvasElement, t = new TerrainLayer(back), w = newWorld(lv, ['hero-b'], T);
    for (const view of [{ x: 0, y: 0, w: 960, h: 540 }, { x: 0, y: 0, w: 2880, h: 1620, z: 1 / 3 }]) for (let i = 0; i < 2; i++) {
      calls.length = 0;
      t.drawBelow(g, w, 'levels/01-a.tmj', view, 0, [], undefined, () => calls.push('carrier'));
      expect(calls).toEqual(['clear 0 0 960 540', 'carrier']);
    }
    vi.unstubAllGlobals();
  });
});
