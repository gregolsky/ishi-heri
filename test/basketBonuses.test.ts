import { describe, expect, it } from 'vitest';
import { AfterLevel, DEAF } from '../src/app/afterLevel';
import { PurseStore } from '../src/app/purse';
import { describeShop, OPEN_SHOP, stepShop } from '../src/app/workshop';
import type { Basket, Prize } from '../src/core/baskets';
import { hostSystems } from '../src/core/game';
import { isFailed, tally } from '../src/core/goal';
import { testLevel } from '../src/core/level';
import { pilotStats } from '../src/core/stats';
import { allSteps, fitted, levelOf, SHELVES, stepsOf, suppliesOf, tuningOf, UPGRADES, type Gear, type Purse } from '../src/core/upgrades';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { decode, snapshotOf } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { input, T } from './helpers';

// Where the falling baskets and the workshop's bonuses meet (user, 2026-12-27).
const EVERYTHING: Gear = Object.fromEntries(UPGRADES.map(u => [u.id, u.prices.length])), OWNER: Purse = { nuggets: 0, gear: EVERYTHING, active: 'horn' };
const lv = testLevel(), basket = (prize: Prize): Basket => ({ n: 0, x: 1000, landY: 900, water: false, carrierY: 620, dropT: 0, y: 900, state: 'lying', since: 0.1, prize });
const drop = (w: World, prize: Prize) => { w.t = Math.max(w.t, 1); w.baskets = { plan: [], basket: { ...basket(prize), since: w.t }, found: {}, pranks: {}, n: 1 }; };
const onto = (w: World, id: number) => Object.assign(w.copters.find(c => c.id === id)!, { x: 1000, y: 900 - T.copter.h / 2 - 4, vx: 0, vy: 0 });
const full = (g: Gear) => SHELVES.every(s => stepsOf(g, s) === allSteps(s));

describe('an item out of a basket and full shelves', () => {
  const catching = (prize: Prize) => {
    const w = newWorld(lv, ['hero-b'], T, [fitted(OWNER)]), before = { T: tuningOf(w, 0), spare: tally(w).spare };
    drop(w, prize); onto(w, 0); stepWorld(w, {}, hostSystems([0]));
    expect(suppliesOf(w.gear[0]!), prize).toEqual([prize]); expect(full(w.gear[0]!)).toBe(true); expect(w.copters[0]!.plates).toBe(3);
    return { w, before, now: tuningOf(w, 0) };
  };
  it('cake: half as fast again on top of the refill bonus', () => { const { before, now } = catching('cake'); expect(now.stamina.rest).toBeCloseTo(before.T.stamina.rest * 1.5); expect(before.T.stamina.rest).toBeCloseTo(T.stamina.rest * 1.2); });
  it('drum: on top of the patience bonus; the tip, the speed and the item in use stay', () => {
    const { before, now } = catching('drum');
    expect([before.T.fare.waitPatience, now.fare.waitPatience]).toEqual([1.2, expect.closeTo(1.8)]);
    expect([now.fare.tip, now.dragX, now.active!.id]).toEqual([before.T.fare.tip, before.T.dragX, 'horn']);
  });
  it('feather: one more may be lost, and the crash the last step forgives is still forgiven', () => {
    const { w, before } = catching('feather'), c = w.copters[0]!;
    expect(tally(w).spare).toBe(before.spare + 1);
    for (const left of [2, 1, 0]) {
      Object.assign(c, { x: 1000, y: 900 - T.copter.h / 2 - 2, vy: T.crashSpeed + 50, ground: false, hurt: 0 }); stepWorld(w, {}, hostSystems([0]));
      expect([c.plates, c.crashes, c.dead]).toEqual([left, 0, 0]);
    }
    expect(tally(w).spare).toBe(before.spare + 1); expect(isFailed(w)).toBe(false);
  });
});

describe('a guest with every shelf full', () => {
  const join = () => {
    const [a, b] = memoryPair(), host = new HostSession([lv, lv], 'hero-b', T, a, 0, {}), guest = new GuestSession([lv, lv], 'heroine-c', T, b, fitted(OWNER));
    host.skipIntro();
    const run = (n: number) => { for (let i = 0; i < n; i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); } };
    a.connect(); a.flush(); b.flush(); a.flush(); run(6);
    return { host, guest, run };
  };
  it('catches each item: both sides work out the same, no step is lost', () => {
    for (const prize of ['cake', 'drum', 'feather'] as const) {
      const { host, guest, run } = join();
      host.world.copters[0]!.x = 300; // the host starts on the very spot
      drop(host.world, prize); onto(guest.world, 1); run(12);
      expect(suppliesOf(host.world.gear[1]!), prize).toEqual([prize]); expect(suppliesOf(guest.world.gear[1]!), prize).toEqual([prize]);
      expect(full(host.world.gear[1]!) && full(guest.world.gear[1]!)).toBe(true);
      for (const id of [0, 1]) expect(tuningOf(guest.world, id)).toEqual(tuningOf(host.world, id));
      expect(tally(guest.world)).toEqual(tally(host.world));
    }
  });
  it('one snapshot carries the gear, the items, the active items at home and the baskets', () => {
    const w = newWorld(lv, ['hero-b', 'hero-c'], T, [{}, { ...fitted(OWNER), cake: 1 }]); drop(w, 'drum');
    const m = decode({ t: 'snap', s: snapshotOf(w, 0, 0, [{ type: 'basketCaught', copter: 1, prize: 'cake' }]) });
    expect(m).toMatchObject({ s: { kit: { 1: ['cake'] }, spare: { 1: expect.arrayContaining(['turbo', 'whistle']) }, baskets: { basket: { prize: 'drum' } } } });
  });
});

describe('the workshop afterwards', () => {
  const after = (purse: Purse, caught: Prize[], found = 0, flown = 0) => {
    const box = new Map<string, string>(), store = new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
    store.set(purse);
    const s = new HostSession([lv, lv], 'hero-b', T, undefined, 0, fitted(purse)), screen = new AfterLevel(s, store, 2, () => {}, () => {});
    for (const p of caught) { drop(s.world, p); onto(s.world, 0); stepWorld(s.world, {}, hostSystems([0])); }
    s.world.baskets!.found = { 0: found }; pilotStats(s.world.stats, 0).nuggets = flown; s.world.done = true;
    screen.update(DEAF);
    return store.get();
  };
  it('a caught item is used up with the level: its place in the supplies is empty and it can be bought', () => {
    const p = after({ nuggets: 20, gear: { frame: 3, cake: 1 } }, ['feather', 'drum']);
    expect(p.gear).toEqual({ frame: 3 });
    const s = stepShop(OPEN_SHOP, { item: 'feather' }, p); expect(describeShop(s.shop, p)).toContain('Price 6');
    expect(describeShop(stepShop(OPEN_SHOP, { button: 'next' }, p).shop, p)).toContain('Next level');
    expect(levelOf(stepShop(s.shop, 'ok', p).purse.gear, 'feather')).toBe(1);
  });
  it('nuggets out of baskets are paid on top of the most a level with the larger tip can pay', () => {
    const F = tuningOf(newWorld(lv, ['a'], T, [fitted(OWNER)]), 0).fare, most = 2 * lv.fares.length * (F.start / F.nugget + F.tip), extra = 2 * T.basket.nuggets[1];
    expect(F.tip).toBe(T.fare.tip + 1);
    expect(after(OWNER, ['nuggets'], 5, 12).nuggets).toBe(17); expect(after(OWNER, ['nuggets'], 5000, 5000).nuggets).toBe(most + extra);
  });
});
