import { describe, expect, it } from 'vitest';
import { AfterLevel } from '../src/app/afterLevel';
import { ICONS, SUPPLY_MARKS } from '../src/app/gearArt';
import { parsePurse, PurseStore } from '../src/app/purse';
import { describeShop, itemRect, openFor, OPEN_SHOP, openShelf, shopHit, shown, stepShop, type Shop } from '../src/app/workshop';
import { hostSystems } from '../src/core/game';
import { tally } from '../src/core/goal';
import { testLevel, type Level } from '../src/core/level';
import { pilotStats } from '../src/core/stats';
import { buy, fitted, isGear, knownGear, sell, SHELVES, SUPPLIES, suppliesFor, teamTuning, tuningOf, UPGRADES, usedUp, type Gear, type Purse } from '../src/core/upgrades';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { decode, fromWire, gearOf, PROTOCOL, snapshotOf, wireGear } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { course, input, seconds, T } from './helpers';

// user, 2026-12-27: one-time items, "please add the items you suggested": cheap, for the next cleared level only
const [cake, drum, feather] = SUPPLIES as [typeof SUPPLIES[0], typeof SUPPLIES[0], typeof SUPPLIES[0]];
const fares = (n: number): Partial<Level> => ({ fares: Array.from({ length: n }, (_, i) => ({ from: 1 + i % 2, to: 2 - i % 2, weight: 'light' as const })), beats: Array.from({ length: n }, () => 0.1) });
const world = (gears: Gear[], level = testLevel(fares(20))) => newWorld(level, gears.map((_, i) => (i ? 'heroine-c' : 'hero-b')), T, gears);

describe('the table', () => {
  it('three, at the current prices, one of each, on no shelf, with an icon and a HUD mark', () => {
    expect(SUPPLIES.map(u => [u.id, u.name, u.prices])).toEqual([['cake', 'Honey cake', [5]], ['drum', 'Drum song', [6]], ['feather', 'Lucky feather', [6]]]); // the feather 8 until the user lowered it to 5 (2026-12-27); all 16 % up on 2026-12-31
    expect(SHELVES.flatMap(s => s.items).filter(id => SUPPLIES.some(u => u.id === id))).toEqual([]); // they count for no bonus
    expect(UPGRADES.some(u => SUPPLIES.includes(u))).toBe(false); // the lasting ones stay apart
    for (const u of SUPPLIES) {
      expect([ICONS[u.id], SUPPLY_MARKS[u.id]], u.id).not.toContain(undefined);
      expect(tuningOf({ T, gear: { 0: { [u.id]: 1 } } }, 0), u.id).not.toEqual(T);
    }
  });
});

describe('what they do', () => {
  it('honey cake: the pilot who brought it rests half as fast again, nobody else', () => {
    const w = world([{ cake: 1 }, {}]);
    expect(tuningOf(w, 0).stamina.rest).toBeCloseTo(T.stamina.rest * 1.5);
    expect(tuningOf(w, 1).stamina.rest).toBe(T.stamina.rest);
    expect(tuningOf(w, 0).stamina.restTo).toBe(T.stamina.restTo); // still only up to the notch: the fruit does the rest
  });
  it('drum song: those waiting lose patience two thirds as fast, for both pilots, and two drums are one', () => {
    for (const gears of [[{ drum: 1 }, {}], [{}, { drum: 1 }], [{ drum: 1 }, { drum: 1 }]] as Gear[][]) {
      const w = world(gears);
      expect(teamTuning(w).fare.waitPatience).toBe(1.5);
      expect([tuningOf(w, 0), tuningOf(w, 1)].map(t => t.fare.waitPatience)).toEqual([1.5, 1.5]);
    }
    const value = (gears: Gear[]) => { const w = world(gears); for (let i = 0; i < seconds(6); i++) stepWorld(w, {}, hostSystems([])); return w.passengers[0]!.value; };
    expect(T.fare.start - value([{ drum: 1 }])).toBeCloseTo((T.fare.start - value([{}])) / 1.5, 1);
  });
  it('lucky feather: exactly one more may be lost, however many feathers, on a level that allows some already too', () => {
    const spare = (gears: Gear[], level?: Level) => tally(world(gears, level)).spare;
    const base = spare([{}, {}]);
    expect([spare([{ feather: 1 }, {}]), spare([{}, { feather: 1 }]), spare([{ feather: 1 }, { feather: 1 }])]).toEqual([base + 1, base + 1, base + 1]);
    const easy = testLevel({ ...fares(6), mayLose: 1 });
    expect(spare([{ feather: 1 }], easy)).toBe(spare([{}], easy) + 1);
  });
  it('nothing else changes: the lasting upgrades and the clearing share are the same with or without them', () => {
    const w = world([{ cake: 1, drum: 1, feather: 1 }]), plain = world([{}]);
    const T1 = tuningOf(w, 0), T0 = tuningOf(plain, 0);
    expect({ ...T1, stamina: T0.stamina, fare: T0.fare, spareLoss: 0 }).toEqual(T0);
    expect(T1.clearPercent).toBe(85);
  });
  it('in a race they do nothing', () => {
    const w = newWorld(course(), ['hero-b'], T, [{ cake: 1, drum: 1, feather: 1 }]);
    expect(w.gear).toEqual({});
    expect(suppliesFor(w, 0)).toEqual([]);
  });
});

describe('buying, returning, using up', () => {
  const purse = (nuggets: number, gear: Gear = {}): Purse => ({ nuggets, gear });
  it('one of each, returned before flying for the full price', () => {
    const one = buy(purse(20), cake)!;
    expect(one).toEqual(purse(15, { cake: 1 }));
    expect(buy(one, cake)).toBeNull();
    expect(sell(one, cake)).toEqual(purse(20));
  });
  it('used up by a cleared level, only those it was flown with; the lasting ones stay', () => {
    const p = purse(3, { cake: 1, drum: 1, frame: 2 });
    expect(usedUp(p, { cake: 1, frame: 2 })).toEqual(purse(3, { drum: 1, frame: 2 }));
    expect(usedUp(p, {})).toBe(p); // a race, or a host that did not take them
  });
  it('a failed level keeps them for the retry; clearing it uses them up, and they were flown with', () => {
    const box = new Map<string, string>(), store = new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
    store.set(purse(10, { cake: 1, feather: 1, frame: 1 }));
    const lv = testLevel(fares(1)), session = new HostSession([lv, lv], 'hero-b', T, undefined, 0, fitted(store.get()));
    const after = new AfterLevel(session, store, 2, () => {}, () => {});
    expect(suppliesFor(session.world, 0)).toEqual(['cake', 'feather']);
    Object.assign(session.world, { done: true, failing: T.failShow, nextFare: 1 }); after.update(1);
    expect(store.get().gear).toEqual({ cake: 1, feather: 1, frame: 1 });
    after.key('Enter');
    expect(suppliesFor(session.world, 0)).toEqual(['cake', 'feather']);
    session.world.done = true; pilotStats(session.world.stats, 0).nuggets = 7; after.update(0.1);
    expect(store.get()).toEqual(purse(17, { frame: 1 }));
  });
  it('saved with the purse: today\'s save loads them, an older one without them is fine, nonsense is dropped', () => {
    expect(parsePurse(JSON.stringify({ v: 1, nuggets: 5, gear: { cake: 1, frame: 1 } })).gear).toEqual({ cake: 1, frame: 1 });
    expect(parsePurse(JSON.stringify({ v: 1, nuggets: 5, gear: { frame: 1 } })).gear).toEqual({ frame: 1 });
    expect(knownGear({ cake: 3, drum: 0, cookie: 1 })).toEqual({ cake: 1 });
    expect(isGear({ cake: 1, drum: 1, feather: 1, whistle: 1 })).toBe(true);
    expect(isGear({ cake: 2 })).toBe(false);
  });
});

describe('in the workshop', () => {
  const shop = (item = 'cake'): Shop => stepShop(OPEN_SHOP, { item }, { nuggets: 0, gear: {} }).shop;
  it('Enter on Supplies opens them, on one that can be bought; Enter packs, X twice sells it back', () => {
    const p: Purse = { nuggets: 10, gear: {} }, button = { ...OPEN_SHOP, focus: 'supplies' as const };
    expect(stepShop(button, 'ok', p).shop).toMatchObject({ item: 'cake', focus: 'item' });
    expect(stepShop(button, 'ok', { nuggets: 10, gear: { cake: 1 } }).shop.item).toBe('drum');
    const bought = stepShop(shop(), 'ok', p);
    expect(bought).toMatchObject({ purse: { nuggets: 5, gear: { cake: 1 } }, shop: { note: 'Packed!' } });
    expect(stepShop(bought.shop, 'ok', bought.purse).shop.note).toBe('One is enough.');
    const sure = stepShop(bought.shop, 'sell', bought.purse);
    expect(stepShop(sure.shop, 'sell', sure.purse)).toMatchObject({ purse: p, shop: { note: 'Sold for 5.' } });
  });
  it('up and down run through the three, a click or a tap picks one, and the shelves are put away', () => {
    const p: Purse = { nuggets: 0, gear: {} };
    expect(shown(shop())).toEqual(SUPPLIES); expect(openShelf(shop())).toBeNull();
    expect(['down', 'down', 'up'].reduce((s, a) => stepShop(s, a as 'up', p).shop, shop()).item).toBe('drum');
    expect(stepShop(shop('feather'), 'down', p).shop.focus).toBe('supplies');
    expect(stepShop(shop(), 'left', p).shop.item).toBe('cake');
    for (const [k, u] of SUPPLIES.entries()) { const r = itemRect(k, true); expect(shopHit(r.x + 5, r.y + 5, shop(), {})).toEqual({ item: u.id }); }
  });
  it('a pilot with little money starts on Next level: the supplies never push themselves forward', () => {
    expect(openFor({ nuggets: 6, gear: {} }).focus).toBe('next');
  });
  it('a screen reader hears what it is, that it is used once, its price, and how to sell it', () => {
    expect(describeShop(shop('feather'), { nuggets: 10, gear: {} })).toBe('Supplies, used once: Lucky feather: One more passenger may be lost. Price 6, Enter to buy. 10 nuggets.');
    expect(describeShop(shop('feather'), { nuggets: 2, gear: { feather: 1 } })).toMatch(/Packed, used up when the level is cleared\. X to sell it\. 2 nuggets\.$/);
  });
});

describe('two pilots, online', () => {
  const lv = testLevel(fares(10));
  const join = (hostGear: Gear, guestGear: Gear) => {
    const [a, b] = memoryPair(), host = new HostSession([lv, lv], 'hero-b', T, a, 0, hostGear), guest = new GuestSession([lv, lv], 'heroine-c', T, b, guestGear);
    host.skipIntro();
    const run = (n: number) => { for (let i = 0; i < n; i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); } };
    a.connect(); a.flush(); b.flush(); a.flush(); run(6);
    return { host, guest, run };
  };
  it('the items go beside the gear, never in it, so a build from before them takes the message', () => {
    const wire = wireGear({ frame: 1, cake: 1, feather: 1 });
    expect(wire).toEqual({ gear: { frame: 1 }, kit: ['cake', 'feather'] });
    expect(fromWire(wire)).toEqual({ frame: 1, cake: 1, feather: 1 });
    expect(wireGear({ frame: 1 })).toEqual({ gear: { frame: 1 } }); // without any, the message is as before
    expect(PROTOCOL).toBe(7);
  });
  it('what a peer sends is checked: known items, each once, three at most', () => {
    const hello = (kit: unknown) => decode({ t: 'hello', v: PROTOCOL, pilot: 'hero-b', gear: {}, kit });
    expect(hello(['drum', 'feather'])).not.toBeNull();
    expect(hello(undefined)).not.toBeNull();
    for (const bad of [['drum', 'drum'], ['cookie'], ['frame'], 'drum', [1], ['cake', 'drum', 'feather', 'cake']]) expect(hello(bad), JSON.stringify(bad)).toBeNull();
    expect(decode({ t: 'ready', level: 0, gear: {}, kit: ['cake'] })).not.toBeNull();
  });
  it('the guest\'s drum and feather help the host\'s world too, and both see them', () => {
    const { host, guest } = join({}, { drum: 1, feather: 1 });
    expect(teamTuning(host.world)).toMatchObject({ spareLoss: 1, fare: { waitPatience: 1.5 } });
    expect(suppliesFor(guest.world, guest.ownId)).toEqual(['drum', 'feather']);
    expect(suppliesFor(guest.world, 0)).toEqual(['drum', 'feather']); // shared: the host's copter has them too
    expect(tally(guest.world).spare).toBe(tally(host.world).spare);
  });
  it('the snapshot carries each pilot\'s items beside the gear', () => {
    const { host } = join({ cake: 1, frame: 1 }, { drum: 1 }), s = snapshotOf(host.world, 0, 0, []);
    expect(s.gear).toEqual({ 0: { frame: 1 }, 1: {} });
    expect(s.kit).toEqual({ 0: ['cake'], 1: ['drum'] });
    expect(gearOf(s)).toEqual({ 0: { frame: 1, cake: 1 }, 1: { drum: 1 } });
    expect(decode({ t: 'snap', s })).not.toBeNull();
  });
  it('a host from before them ignores the guest\'s, and then so does the guest: no effect, nothing used up', () => {
    const { host, guest } = join({}, { cake: 1 });
    const old = (s: ReturnType<typeof snapshotOf>) => { const { kit: _, ...rest } = s; return rest; };
    (guest as unknown as { apply(s: object): void }).apply(old(snapshotOf(host.world, 0, 0, [])));
    expect(suppliesFor(guest.world, guest.ownId)).toEqual([]);
    expect(tuningOf(guest.world, guest.ownId).stamina.rest).toBe(T.stamina.rest);
  });
  it('a guest with a feather leaves: the allowance it gave stays; a feather still here is not counted twice', () => {
    for (const [hostGear, guestGear] of [[{}, { feather: 1 }], [{ feather: 1 }, {}], [{ feather: 1 }, { feather: 1 }]] as Gear[][]) {
      const { host, guest, run } = join(hostGear!, guestGear!), before = tally(host.world);
      (host as unknown as { part(): void }).part(); run(1);
      const after = tally(host.world);
      expect(after.total - after.need, JSON.stringify([hostGear, guestGear])).toBe(before.total - before.need);
    }
  });
});

describe('never needed, and cheap next to the lasting upgrades', () => {
  it('no level asks for them: the validator and the flights run without', () => {
    // every level is validated and flown solo and in pairs with no gear at all (validate, flyable, pairPlay); this pins that none of that changed
    expect(T.spareLoss).toBe(0);
    expect(T.fare.waitPatience).toBe(1);
  });
});
