import { describe, expect, it } from 'vitest';
import { newCopter, using } from '../src/core/copter';
import { hostSystems } from '../src/core/game';
import { testLevel, type Level } from '../src/core/level';
import { pteroBox } from '../src/core/ptero';
import { activeOf, buy, equip, fitted, isActive, isGear, sell, tune, UPGRADES, type Gear, type Purse } from '../src/core/upgrades';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { parsePurse } from '../src/app/purse';
import { decode } from '../src/net/protocol';
import { fly, H, input, restY, seconds, T } from './helpers';
import { pair } from './pair';

const upgrade = (id: string) => UPGRADES.find(u => u.id === id)!;
const PTERO = testLevel({ ptero: { points: [{ x: 300, y: 200 }, { x: 900, y: 200 }], speed: 50 } });
const STONE = testLevel({ stone: { x: 1000, y: 900 } });
const world = (gear: Gear, level: Level = testLevel()) => { const w = newWorld(level, ['a'], T, [gear]); Object.assign(w.copters[0]!, { x: 1000, y: 500 }); stepWorld(w, {}, hostSystems([0])); return w; };
const press = (w: World) => stepWorld(w, { 0: input({ useGear: true }) }, hostSystems([0]));
const run = (w: World, s: number, inp = input()) => { for (let i = 0; i < seconds(s); i++) stepWorld(w, { 0: inp }, hostSystems([0])); };
const used = (w: World) => w.events.some(e => e.type === 'gearUsed');

describe('one active item per level', () => {
  const p: Purse = { nuggets: 1000, gear: { hook: 1 } };
  it('buying one puts it in use, choosing another swaps them, and only the one in use flies', () => {
    const horn = buy(p, upgrade('horn'))!, both = buy(horn, upgrade('turbo'))!;
    expect(fitted(horn)).toEqual({ hook: 1, horn: 1 });
    expect(fitted(both)).toEqual({ hook: 1, horn: 0, turbo: 1 }); // at 0 it only counts for the bonuses
    expect(fitted(equip(both, upgrade('horn'))!)).toEqual({ hook: 1, horn: 1, turbo: 0 });
    expect(both.gear).toEqual({ hook: 1, horn: 1, turbo: 1 });
  });
  it('nothing to put in use: one not owned, one in use already, or one that always works', () => {
    const horn = buy(p, upgrade('horn'))!;
    for (const id of ['turbo', 'horn', 'hook']) expect(equip(horn, upgrade(id)), id).toBeNull();
  });
  it('selling the one in use falls back to another owned one, or none', () => {
    const both = buy(buy(p, upgrade('horn'))!, upgrade('turbo'))!, one = sell(both, upgrade('turbo'))!;
    expect(activeOf(one)).toBe('horn');
    expect(activeOf(sell(one, upgrade('horn'))!)).toBeUndefined();
  });
  it('a save keeps the choice; an old save or a bad choice still loads', () => {
    const saved = (o: object) => parsePurse(JSON.stringify({ v: 1, nuggets: 5, gear: { hook: 1, horn: 1, turbo: 1 }, ...o }));
    expect(activeOf(saved({ active: 'horn' }))).toBe('horn');
    for (const active of [undefined, 7, 'jetpack', 'whistle', 'toString', 'hook', null]) expect(['horn', 'turbo'], String(active)).toContain(activeOf(saved({ active })));
    expect(fitted(parsePurse('{"v":1,"nuggets":5,"gear":{"hook":1}}'))).toEqual({ hook: 1 });
  });
  it('a peer may fly with one, not two', () => {
    expect(isGear({ hook: 1, horn: 1 })).toBe(true);
    expect(isGear({ horn: 1, turbo: 1 })).toBe(false);
  });
});

describe('the gear key', () => {
  it('works once, then waits its cooldown', () => {
    const w = world({ turbo: 1 }), A = tune(T, { turbo: 1 }).active!;
    press(w); expect(used(w)).toBe(true);
    press(w); expect(used(w)).toBe(false);
    run(w, A.wait + 0.1); press(w); expect(used(w)).toBe(true);
  });
  it('does nothing without an active item, or for a crashed copter', () => {
    const w = world({}); press(w); expect(used(w)).toBe(false);
    const dead = world({ turbo: 1 }); dead.copters[0]!.dead = 0.5; press(dead); expect(used(dead)).toBe(false);
  });
  it('turbo: climbs faster while it lasts, tired or not, then no more', () => {
    const TT = tune(T, { turbo: 1 }), A = TT.active!;
    const vy = (wait: number, stamina = 100) => fly({ y: 500, wait, stamina }, { up: true }, 30, testLevel(), TT).c.vy;
    expect(vy(A.wait)).toBeLessThan(vy(0) - 20);
    expect(vy(A.wait, 0)).toBeLessThan(0);
    expect(vy(A.wait - A.time)).toBe(vy(0));
  });
  it('horn: the pterodactyl keeps away for a while; not spent without one about', () => {
    const w = world({ horn: 1 }, PTERO), A = tune(T, { horn: 1 }).active!;
    expect(pteroBox(w)).toBeDefined();
    press(w); expect(pteroBox(w)).toBeUndefined();
    run(w, A.time + 0.1); expect(pteroBox(w)).toBeDefined();
    const none = world({ horn: 1 }); press(none); expect(used(none)).toBe(false);
  });
  it('whistle: those waiting lose no patience while it lasts; riders do; not spent with nobody waiting', () => {
    const w = world({ whistle: 1 }), p = w.passengers[0]!, A = tune(T, { whistle: 1 }).active!;
    press(w); const v = p.value;
    run(w, A.time - 0.2); expect(p.value).toBe(v);
    run(w, 1); expect(p.value).toBeLessThan(v);
    const ride = world({ whistle: 1 }); press(ride); Object.assign(ride.passengers[0]!, { state: 'riding', copter: 0 });
    const before = ride.passengers[0]!.value; run(ride, 0.5); expect(ride.passengers[0]!.value).toBeLessThan(before);
    const nobody = world({ whistle: 1 }); nobody.passengers = []; nobody.nextFare = 99; press(nobody); expect(used(nobody)).toBe(false);
    for (const state of ['riding', 'swimming'] as const) { const q = world({ whistle: 1 }); q.nextFare = 99; Object.assign(q.passengers[0]!, { state, copter: state === 'riding' ? 0 : null, air: 5 }); q.passengers.length = 1; press(q); expect(used(q), state).toBe(false); }
  });
});

describe('the ones that always work', () => {
  it('pontoons: float higher and leave the water sooner', () => {
    const pool = testLevel({ water: [{ x: 0, y: 600, w: 2000, h: 300 }] });
    const out = (gear: Gear) => {
      const TT = tune(T, gear), c = fly({ y: 560 }, {}, seconds(8), pool, TT).c, rest = c.y;
      let n = 0; for (; c.y + H / 2 > 590 && n < 600; n++) Object.assign(c, fly(c, { up: true }, 1, pool, TT).c);
      return { rest, n };
    };
    const plain = out({}), fit = out({ pontoons: 1 });
    expect(fit.rest).toBeLessThan(plain.rest - 8);
    expect(fit.n).toBeLessThan(plain.n * 0.8);
  });
  it('sling: scoops the stone up in passing, carries it lighter and throws it farther', () => {
    const grab = (gear: Gear, up: number) => { const w = world(gear, STONE); Object.assign(w.copters[0]!, { y: restY - up, vy: 0 }); stepWorld(w, { 0: input({ drop: true }) }, hostSystems([0])); return w; };
    expect(grab({}, 40).stone!.heldBy).toBeNull();
    expect(grab({ sling: 1 }, 40).stone!.heldBy).toBe(0);
    expect(grab({ sling: 1 }, 200).stone!.heldBy).toBeNull();
    const under = world({ sling: 1 }, STONE); Object.assign(under.stone!, { y: 400 }); Object.assign(under.copters[0]!, { x: 1000, y: 400, vy: 0 }); // only from above
    stepWorld(under, { 0: input({ drop: true }) }, hostSystems([0])); expect(under.stone!.heldBy).toBeNull();
    const carry = (gear: Gear) => { const w = world(gear, STONE); w.stone!.heldBy = 0; w.stone!.resting = false; run(w, 0.05); const load = w.copters[0]!.load; stepWorld(w, { 0: input({ drop: true, right: true }) }, hostSystems([0])); return { load, vx: w.stone!.vx }; };
    expect(carry({ sling: 1 }).load).toBeLessThan(carry({}).load);
    expect(carry({ sling: 1 }).vx).toBeGreaterThan(carry({}).vx);
  });
  describe('fruit pouch', () => {
    const touch = (gear: Gear, over: object) => {
      const w = world(gear), c = w.copters[0]!; Object.assign(c, over);
      w.fruit = { x: c.x, y: c.y, vy: 0, resting: false }; stepWorld(w, {}, hostSystems([0]));
      return w;
    };
    it('starts a level with a fruit, and eats it when stamina runs low', () => {
      const c = newCopter(0, 'a', testLevel().start, tune(T, { pouch: 1 }));
      expect([c.pouch, newCopter(0, 'a', testLevel().start, T).pouch]).toEqual([1, 0]);
      const r = fly({ y: 500, pouch: 1, stamina: T.snackAt + 1 }, { up: true }, seconds(0.5));
      expect(r.c.pouch).toBe(0);
      expect(r.c.stamina).toBeGreaterThan(Math.min(T.stamina.max, T.snackAt + T.tree.fruitRefill) - 5);
      expect(r.count('snack')).toBe(1);
      expect(fly({ y: 500, pouch: 1 }, { up: true }, 30).c.pouch).toBe(1);
    });
    it('keeps a fruit more than half of which would be wasted on a rested pilot; a tired one, a full pouch or none eats at once', () => {
      expect(touch({ pouch: 1 }, { pouch: 0, stamina: 90 }).copters[0]!).toMatchObject({ pouch: 1 });
      expect(touch({ pouch: 1 }, { pouch: 0, stamina: 90 }).copters[0]!.stamina).toBeLessThanOrEqual(90);
      for (const [gear, over] of [[{ pouch: 1 }, { pouch: 0, stamina: 40 }], [{ pouch: 1 }, { pouch: 1, stamina: 70 }], [{}, { stamina: 70 }]] as const)
        expect(touch(gear, over).events.some(e => e.type === 'fruitEaten')).toBe(true);
      expect(touch({ pouch: 1 }, { pouch: 0, stamina: T.stamina.max - T.tree.fruitRefill / 2 - 1 }).copters[0]!.pouch).toBe(0);
      expect(touch({ pouch: 1 }, { pouch: 0, stamina: T.stamina.max - T.tree.fruitRefill / 2 + 1 }).copters[0]!.pouch).toBe(1);
    });
  });
});

describe('in co-op', () => {
  const joined = (gear: Gear, lv: Level) => {
    const p = pair([lv]); p.guest.ready({}); p.run(3);
    p.host.world.gear[1] = gear; p.guest.gear = gear; p.run(6);
    return { ...p, own: () => p.guest.world.copters.find(c => c.id === 1)!, seen: () => p.host.world.copters.find(c => c.id === 1)! };
  };
  it('a guest\'s horn scares the pterodactyl off for both, and both see it blown', () => {
    const p = joined({ horn: 1 }, PTERO);
    p.run(1, input(), input({ useGear: true })); p.run(6);
    for (const s of [p.host, p.guest]) expect(s.world.ptero!.out).toBeGreaterThan(1);
    expect(using(p.seen(), tune(T, { horn: 1 }), 'horn')).toBe(true);
    const out = p.host.world.ptero!.out;
    p.run(1, input(), input({ useGear: true })); p.run(6);
    expect(p.host.world.ptero!.out).toBeLessThan(out); // still cooling down
  });
  it('a guest\'s claim to have used what it does not have does nothing', () => {
    const p = joined({}, PTERO);
    p.b.send({ t: 'flight', level: 0, c: { ...p.own() }, ev: [{ type: 'gearUsed', copter: 1 }] }); p.a.flush(); p.host.tick(input());
    expect(p.host.world.ptero!.out).toBe(0);
  });
  it('a guest\'s whistle calms those the host has waiting', () => {
    const p = joined({ whistle: 1 }, testLevel());
    p.run(1, input(), input({ useGear: true })); p.run(4);
    const v = p.host.world.passengers[0]!.value; p.run(60);
    expect(p.host.world.passengers[0]!.value).toBe(v);
  });
  it('a guest puts a fruit away, and the snack later is counted once', () => {
    const p = joined({ pouch: 1 }, testLevel()); p.own().pouch = 0; Object.assign(p.own(), { x: 1000, y: 400 }); p.run(6);
    p.host.world.fruit = { x: p.seen().x, y: p.seen().y, vy: 0, resting: false }; p.run(10);
    expect([p.own().pouch, p.seen().pouch]).toEqual([1, 1]);
    p.own().stamina = 5; p.run(10);
    expect([p.own().pouch, p.seen().pouch]).toEqual([0, 0]);
    expect(p.host.world.stats.pilots.find(q => q.id === 1)!.fruit).toBe(1);
  });
  it('a peer\'s cooldown and pouch must be sane', () => {
    const c = { ...newCopter(1, 'a', { x: 1, y: 1 }, T) }, msg = (over: object) => decode({ t: 'flight', level: 0, c: { ...c, ...over } });
    expect(msg({})).not.toBeNull();
    for (const over of [{ wait: -1 }, { wait: 1e6 }, { wait: 'x' }, { wait: undefined }, { pouch: 99 }, { pouch: -1 }, { pouch: null }]) expect(msg(over), JSON.stringify(over)).toBeNull();
  });
});

it('every active item has a cooldown longer than its effect, and is told apart by its shelf', () => {
  for (const u of UPGRADES) {
    const A = tune(T, { [u.id]: 1 }).active;
    expect(!!A, u.id).toBe(isActive(u.id));
    if (A) { expect(A.id).toBe(u.id); expect(A.wait).toBeGreaterThan(A.time); expect(u.prices).toHaveLength(1); }
  }
});
