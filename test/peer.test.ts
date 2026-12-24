import { describe, expect, it } from 'vitest';
import type { Copter } from '../src/core/copter';
import type { GameEvent } from '../src/core/events';
import { caveByNumber, padCentre, testLevel } from '../src/core/level';
import { copterById, type World } from '../src/core/world';
import { decode, flightOf, MAX_EVENTS, PROTOCOL, snapshotOf, type GuestEvent, type Message } from '../src/net/protocol';
import { H, input, seconds, T, W } from './helpers';
import { pair } from './pair';

/** The other browser may be buggy, slow, gone or hostile: what each side accepts from it. */

const levels = [testLevel(), testLevel({ name: 'second' })];
const parked = (cave: number) => ({ ...padCentre(caveByNumber(levels[0]!, cave), H), ground: true, vx: 0, vy: 0 });
const own = (w: World) => copterById(w, 1)!;
const joined = (lv = levels) => { const p = pair(lv); p.run(3); return p; };
/** What the guest's browser would send now, with `over` tampered in. */
const flight = (c: Copter, over: object = {}, level = 0, ev?: GuestEvent[]): Message => ({ t: 'flight', level, c: { ...flightOf(c), ...over }, ...(ev ? { ev } : {}) });
const snap = (w: World, over: object = {}, events: GameEvent[] = []): Message => ({ t: 'snap', s: { ...snapshotOf(w, 0, 0, events), ...over } });

describe('events count once', () => {
  it('bug: the guest\'s hard landing came back from the host and was sent again, over and over', () => {
    const { host, guest, run } = joined();
    Object.assign(own(guest.world), parked(1)); run(seconds(3.5));
    const before = host.world.passengers[0]!.value;
    Object.assign(own(guest.world), { y: 900 - H / 2 - 3, vy: (T.softLanding + T.crashSpeed) / 2, ground: false });
    let heard = 0;
    for (let i = 0; i < 60; i++) { run(1); heard += guest.world.events.filter(e => e.type === 'hardLanding').length; }
    expect(heard).toBe(1);
    expect(host.world.stats.pilots.find(p => p.id === 1)!.hardLandings).toBe(1);
    expect(host.world.passengers[0]!.value).toBeGreaterThan(before - T.fare.hardLandingCost - 2);
  });
  it('the guest tells of an event at once, on whichever tick it falls', () => {
    for (const late of [0, 1]) {
      const { a, host, guest } = joined(); for (let i = 0; i < late; i++) guest.tick(input());
      Object.assign(own(guest.world), { y: 900 - H / 2 - 3, vy: (T.softLanding + T.crashSpeed) / 2, ground: false });
      for (let i = 0; i < 10 && !guest.world.events.some(e => e.type === 'hardLanding'); i++) guest.tick(input());
      a.flush(); host.tick(input()); expect(host.world.events.filter(e => e.type === 'hardLanding' && e.copter === 1)).toHaveLength(1);
    }
  });
  it('the host\'s own landings do reach the guest', () => {
    const { host, guest, run } = joined(); let heard = 0;
    Object.assign(host.world.copters[0]!, { y: 900 - H / 2 - 3, vy: (T.softLanding + T.crashSpeed) / 2, ground: false });
    for (let i = 0; i < 12; i++) { run(1); heard += guest.world.events.filter(e => e.type === 'hardLanding' && e.copter === 0).length; }
    expect(heard).toBe(1);
  });
  it('bug: a hit queued in the level just left does not land in the next one', () => {
    const { a, b, host, guest } = joined();
    a.send(snap(host.world, {}, [{ type: 'pteroHit', copter: 1, dir: 1 }])); a.send(snap(host.world, { level: 1 })); b.flush();
    guest.tick(input()); expect(guest.levelIndex).toBe(1); expect(own(guest.world).hurt).toBe(0);
  });
  it('a fruit the guest ate fills its own copter\'s stamina, once', () => {
    const { host, guest, run } = joined();
    Object.assign(own(guest.world), { x: 500, y: 400, vx: 0, vy: 0, ground: false, stamina: 10 }); run(2);
    host.world.fruit = { x: 500, y: 400, vy: 0, resting: false };
    run(12);
    expect(host.world.fruit).toBeNull();
    expect(own(guest.world).stamina).toBeCloseTo(Math.min(T.stamina.max, 10 + T.tree.fruitRefill), 0);
  });
});

describe('what a guest may send', () => {
  it('bug: numbers no game makes are refused (a stone thrown at a billion px/s froze the host)', () => {
    const { guest } = joined(), c = own(guest.world);
    expect(decode(flight(c))).not.toBeNull();
    for (const over of [{ x: 1e7 }, { vx: 1e9 }, { vy: -1e9 }, { ang: 1e4 }, { stamina: 1e9 }, { stamina: -1 }, { hurt: 1e6 }, { dead: 1e6 }, { crashes: -1 }, { soak: 99 }, { soak: -5 }, { plates: 1e6 }, { x: NaN }, { x: Infinity }, { x: '1' }, { ground: 1 }])
      expect(decode(flight(c, over)), JSON.stringify(over)).toBeNull();
    expect(decode({ ...flight(c), ev: Array(9).fill({ type: 'crash', copter: 1 }) })).toBeNull();
  });
  it('bug: a flight report could overwrite what the host owns', () => {
    const { b, host, guest, run } = joined(), before = { ...own(host.world) };
    b.send(flight(own(guest.world), { id: 0, pilot: 'x', load: -0.9 })); run(1);
    expect(own(host.world)).toMatchObject({ id: 1, pilot: before.pilot, load: before.load });
  });
  it('the host sees the guest\'s bumpers go', () => {
    const { host, guest, run } = joined();
    own(guest.world).plates = 1; run(3);
    expect(own(host.world).plates).toBe(1);
  });
  it('bug: messages from the level just left are ignored in the next one', () => {
    const { a, b, host, guest } = joined(), old = own(guest.world);
    b.send(flight(old, { x: 777 }, 0, [{ type: 'crash', copter: 1 }])); a.flush(); // queued for a tick that never comes
    host.world.done = true; host.next(); b.send({ t: 'loaded', level: 1 }); a.flush(); host.skipIntro();
    b.send(flight(old, { x: 777 })); b.send({ t: 'drop', level: 0, dir: 1 }); b.send({ t: 'ready', level: 0, gear: {} }); a.flush();
    host.tick(input());
    expect(own(host.world).x).toBe(levels[1]!.start.x);
    expect(host.world.stats.pilots.find(p => p.id === 1)!.crashes).toBe(0);
    host.world.done = true; host.ready({});
    expect(host.levelIndex).toBe(1);
  });
  it('a flood of events is cut to the newest', () => {
    const { a, b, host, guest } = joined();
    for (let i = 0; i < 50; i++) b.send(flight(own(guest.world), {}, 0, Array(8).fill({ type: 'landed', copter: 1 })));
    a.flush(); host.tick(input());
    expect(host.world.events.filter(e => e.type === 'landed' && e.copter === 1)).toHaveLength(MAX_EVENTS);
  });
  it('the guest\'s stone: both leans at once drop it, left throws it left', () => {
    for (const [lean, sign] of [[{ left: true, right: true }, 0], [{ left: true }, -1], [{}, 0]] as const) {
      const { host, guest, run } = joined([testLevel({ stone: { x: 1200, y: 900 } })]);
      Object.assign(own(guest.world), { x: 1200 - W / 2 - 10, y: 900 - H / 2, ground: true, vx: 0, vy: 0 });
      run(3); run(1, input(), input({ drop: true })); run(3);
      Object.assign(own(guest.world), { y: 400, vx: 0, ground: false }); run(3);
      run(1, input(), input({ drop: true, ...lean })); run(2);
      expect(host.world.stone!.heldBy).toBeNull();
      expect(Math.sign(Math.round(host.world.stone!.vx))).toBe(sign);
    }
  });
});

describe('who is on the other end', () => {
  it('a stranger\'s messages move nothing, and a stranger leaving takes nobody away', () => {
    const { a, b, host, guest, run } = joined(), x = own(host.world).x;
    Object.assign(b, { id: 'stranger' });
    b.send(flight(own(guest.world), { x: 5 })); b.leave(); a.flush();
    expect(own(host.world).x).toBe(x);
    Object.assign(a, { id: 'stranger' });
    a.send(snap(host.world, { score: 999 })); a.send({ t: 'welcome', v: PROTOCOL, id: 1, level: 1 }); a.leave(); b.flush();
    expect(guest.world.score).not.toBe(999);
    expect([guest.levelIndex, guest.stranded]).toEqual([0, false]);
    Object.assign(a, { id: 'a' }); Object.assign(b, { id: 'b' }); run(1);
    expect(host.world.copters).toHaveLength(2);
  });
  it('bug: a guest who reloads before the old connection times out gets a copter again', () => {
    const { a, b, host, guest } = joined();
    Object.assign(own(host.world), { x: 5 });
    Object.assign(b, { id: 'b2' });
    b.send({ t: 'hello', v: PROTOCOL, pilot: 'hero-c', gear: { plates: 1 } }); a.flush();
    expect(host.world.copters.map(c => [c.id, c.pilot])).toEqual([[0, 'hero-b'], [1, 'hero-c']]);
    expect(own(host.world)).toMatchObject({ x: levels[0]!.start.x, plates: 1 });
    b.send(flight(own(guest.world), { x: 321 })); a.flush();
    expect(own(host.world).x).toBe(321);
    b.send({ t: 'hello', v: PROTOCOL, pilot: 'hero-c', gear: {} }); a.flush(); // said twice: still the same guest
    expect(own(host.world).x).toBe(321);
    Object.assign(b, { id: 'b' }); b.leave(); // the old connection times out at last
    expect(host.world.copters).toHaveLength(2);
  });
  it('a guest not yet welcomed takes no snapshot and sends nothing', () => {
    const { a, b, host, guest } = joined(); guest.welcomed = false; a.flush();
    a.send(snap(host.world, { score: 999 })); b.flush();
    expect(guest.world.score).not.toBe(999);
    const x = own(host.world).x; own(guest.world).x = 5;
    guest.tick(input()); guest.tick(input()); a.flush();
    expect(own(host.world).x).toBe(x);
  });
});

describe('what a host may send', () => {
  it('bug: a passenger of a cave this level does not have is refused (it stopped the guest\'s screen)', () => {
    const { a, b, host, guest } = joined(), p = host.world.passengers[0]!;
    for (const over of [{ from: 99 }, { to: 99 }, { to: 1.5 }]) {
      a.send(snap(host.world, { score: 999, passengers: [{ ...p, ...over }] })); b.flush();
      expect(guest.world.score).not.toBe(999);
    }
    a.send(snap(host.world, { score: 999 })); b.flush();
    expect(guest.world.score).toBe(999);
  });
  it('lists longer than the game makes are refused', () => {
    const { host } = joined(), p = host.world.passengers[0]!, hit = { type: 'levelClear' } as const;
    expect(decode(snap(host.world, { passengers: Array(32).fill(p) }, Array(MAX_EVENTS).fill(hit)))).not.toBeNull();
    expect(decode(snap(host.world, { passengers: Array(33).fill(p) }))).toBeNull();
    expect(decode(snap(host.world, {}, Array(MAX_EVENTS + 1).fill(hit)))).toBeNull();
    expect(decode(snap(host.world, { copters: Array(5).fill(host.world.copters[0]) }))).toBeNull();
    expect(decode(snap(host.world, { t: 1e300 }))).toBeNull();
  });
  it('hits that pile up while the guest\'s tab sleeps do not all land', () => {
    const { a, b, host, guest } = joined();
    Object.assign(own(guest.world), { x: 500, y: 300, vx: 0, vy: 0, ground: false });
    for (let i = 0; i < 500; i++) a.send(snap(host.world, {}, [{ type: 'pteroHit', copter: 1, dir: 1 }]));
    b.flush(); guest.tick(input());
    expect(guest.world.events.filter(e => e.type === 'pteroHit')).toHaveLength(MAX_EVENTS);
    expect(Math.abs(own(guest.world).vx)).toBeLessThanOrEqual(T.ptero.knockback); // bug: each of them shoved, into the nearest wall
    expect(own(guest.world).stamina).toBeGreaterThanOrEqual(T.stamina.max - T.ptero.stamina - 1);
  });
});

describe('a guest who joins late', () => {
  it('bug: passengers due at takeoff popped up on the pad mid-level; now they walk out of the cave', () => {
    const p = pair([testLevel({ fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'light' }], beats: [0.1, 0.2] })]);
    p.b.leave(); p.a.flush();
    for (let i = 0; i < 30; i++) p.host.tick(input());
    expect(p.host.world.passengers.map(q => q.state)).toEqual(['waiting']);
    p.b.send({ t: 'hello', v: PROTOCOL, pilot: 'x', gear: {} }); p.a.flush(); p.host.tick(input());
    expect(p.host.world.passengers.map(q => q.state)).toEqual(['waiting', 'emerging']);
  });
  it('bug: joining behind the results reopened the cleared level\'s fares', () => {
    const p = joined(); p.b.leave(); p.a.flush();
    p.host.world.done = true; p.host.world.passengers = []; p.host.world.nextFare = 1;
    p.b.send({ t: 'hello', v: PROTOCOL, pilot: 'x', gear: {} }); p.a.flush();
    for (let i = 0; i < seconds(20); i++) p.host.tick(input());
    expect(p.host.world.passengers).toEqual([]);
  });
});
