import { describe, expect, it } from 'vitest';
import { caveByNumber, padCentre, testLevel } from '../src/core/level';
import { pteroAt } from '../src/core/ptero';
import { newStats, pilotStats, totals } from '../src/core/stats';
import { decode, PROTOCOL } from '../src/net/protocol';
import { GuestSession, HostSession, NET } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { newRoomCode } from '../src/net/roomCode';
import { H, input, seconds, T, W } from './helpers';
import { pair as joined } from './pair';

const levels = [testLevel(), testLevel({ name: 'second' })];

const pair = (lv = levels) => joined(lv);

describe('joining', () => {
  it('a guest who joins gets copter 1 and the host\'s level', () => {
    const { host, guest } = pair();
    expect(host.world.copters.map(c => [c.id, c.pilot])).toEqual([[0, 'hero-b'], [1, 'heroine-c']]);
    expect(guest.welcomed).toBe(true);
    expect(guest.ownId).toBe(1);
  });
  it('the host opens a fare for each copter', () => {
    const lv = [testLevel({ fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'light' }], beats: [0.1, 0.2] })];
    const { host, run } = pair(lv); run(1);
    expect(host.world.passengers).toHaveLength(2);
  });
});

describe('a new level', () => {
  it('starts clean: a fruit lying on the last level is gone, for the host and the guest', () => {
    const { host, guest, run } = pair();
    host.world.fruit = { x: 500, y: 800, vy: 0, resting: true };
    host.world.done = true;
    expect(host.next()).toBe(true);
    expect(host.world.fruit).toBeNull();
    run(seconds(0.5));
    expect(guest.levelIndex).toBe(1);
    expect(guest.world.fruit).toBeNull();
  });
});

describe('the guest\'s copter', () => {
  it('the guest flies its own copter and the host sees it move', () => {
    const { host, guest, run } = pair(); run(30, input(), input({ up: true }));
    const onHost = host.world.copters.find(c => c.id === 1)!, own = guest.world.copters.find(c => c.id === 1)!;
    expect(own.vy).toBeLessThan(0);
    expect(onHost.y).toBeLessThan(T.copter.h + 900); // it moved off the start
    expect(Math.abs(onHost.y - own.y)).toBeLessThan(40);
  });
  it('the host\'s snapshots never overwrite the guest\'s own flight', () => {
    const { guest, run } = pair(); run(10);
    const own = guest.world.copters.find(c => c.id === 1)!; own.x = 1234; run(3);
    expect(own.x).toBeCloseTo(1234, 0);
  });
  it('the guest sees the host\'s copter and passengers', () => {
    const { guest, run } = pair(); run(10, input({ up: true }));
    expect(guest.world.copters.find(c => c.id === 0)!.vy).toBeLessThan(0);
    expect(guest.world.passengers).toHaveLength(2); // co-op: one waiting passenger per copter
  });
  it('the guest can board a passenger by parking at their cave', () => {
    const { host, guest, run } = pair(); run(3);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 });
    run(seconds(3.5));
    expect(host.world.passengers[0]).toMatchObject({ state: 'riding', copter: 1 });
    expect(guest.world.passengers[0]).toMatchObject({ state: 'riding', copter: 1 });
    expect(guest.world.copters.find(c => c.id === 1)!.load).toBe(T.weight.normal);
  });
  it('a guest crash drops their rider on the host', () => {
    const { host, guest, run } = pair(); run(3);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 });
    run(seconds(3.5));
    Object.assign(guest.world.copters.find(c => c.id === 1)!, { y: 200, vy: T.crashSpeed * 2, ground: false });
    run(seconds(3));
    expect(host.world.passengers[0]!.state).not.toBe('riding');
  });
  it('a guest\'s hard landing costs their rider\'s tip on the host', () => {
    const { host, guest, run } = pair(); run(3);
    const own = guest.world.copters.find(c => c.id === 1)!;
    Object.assign(own, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 });
    run(seconds(3.5));
    const before = host.world.passengers[0]!.value;
    Object.assign(own, { y: 900 - H / 2 - 3, vy: (T.softLanding + T.crashSpeed) / 2, ground: false });
    run(2);
    expect(host.world.passengers[0]!.value).toBeLessThan(before - T.fare.hardLandingCost + 1);
  });
  it('the guest picks up the stone with drop', () => {
    const lv = [testLevel({ stone: { x: 1200, y: 900 } })];
    const { host, guest, run } = pair(lv); run(3);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, { x: 1200 - W / 2 - 10, y: 900 - H / 2, ground: true, vx: 0, vy: 0 });
    run(3); run(1, input(), input({ drop: true })); run(3);
    expect(host.world.stone!.heldBy).toBe(1);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, { y: 400, ground: false }); run(3);
    run(1, input(), input({ drop: true, right: true })); run(3);
    expect(host.world.stone).toMatchObject({ heldBy: null });
    expect(host.world.stone!.vx).toBeGreaterThan(0); // the guest's lean throws it too
  });
  it('a pterodactyl hit on the host reaches the guest\'s copter', () => {
    const path = { points: [{ x: 200, y: 400 }, { x: 1800, y: 400 }], speed: 100 };
    const { guest, run } = pair([testLevel({ ptero: path })]); run(2);
    const own = guest.world.copters.find(c => c.id === 1)!;
    Object.assign(own, pteroAt(path, guest.world.t, T), { vx: 0, vy: 0, ground: false, hurt: 0 });
    run(6);
    expect(own.stamina).toBeLessThan(T.stamina.max);
  });
  // Bug: the guest's flight messages overwrote the protection the host gives after a hit, so one touch
  // was counted again on every message until the guest heard about the hit.
  it('bug: one pterodactyl touch shoves the guest once, not once per network message', () => {
    const path = { points: [{ x: 200, y: 400 }, { x: 1800, y: 400 }], speed: 100 };
    const { guest, run } = pair([testLevel({ ptero: path })]); run(2);
    const own = guest.world.copters.find(c => c.id === 1)!;
    let hits = 0;
    for (let i = 0; i < 20; i++) {
      Object.assign(own, pteroAt(path, guest.world.t + T.dt, T), { vx: 0, vy: 0, ground: false });
      run(1);
      hits += guest.world.events.filter(e => e.type === 'pteroHit' && e.copter === 1).length;
    }
    expect(hits).toBe(1);
    run(seconds(T.invulnerableTime + 0.5));
    for (let i = 0; i < 20; i++) {
      Object.assign(own, pteroAt(path, guest.world.t + T.dt, T), { vx: 0, vy: 0, ground: false });
      run(1);
      hits += guest.world.events.filter(e => e.type === 'pteroHit' && e.copter === 1).length;
    }
    expect(hits).toBe(2); // once the protection runs out, a new touch counts
  });
  it('a passenger knocked into the water swims on the guest\'s screen too', () => {
    const lv = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 400, h: 40 }], caves: [{ n: 1, x: 320, w: 360, floor: 600 }, { n: 2, x: 1560, w: 360, floor: 900 }], water: [{ x: 700, y: 800, w: 400, h: 100 }], start: { x: 1400, y: 849 } });
    const { host, guest, run } = pair([lv]); run(3);
    const p = host.world.passengers[0]!;
    Object.assign(p, { state: 'swimming', x: 800, y: 800, air: 5 });
    run(seconds(0.5));
    expect(guest.world.passengers[0]).toMatchObject({ state: 'swimming', x: 800, y: 800 });
    expect(guest.world.passengers[0]!.air).toBeLessThan(5);
  });
  it('when the guest leaves, their copter goes and their rider walks home', () => {
    const { a, b, host, guest, run } = pair(); run(3);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 });
    run(seconds(3.5));
    b.leave(); a.flush(); host.tick(input());
    expect(host.world.copters.map(c => c.id)).toEqual([0]);
    expect(host.world.passengers[0]!.state).toBe('walking');
  });
});

describe('levels', () => {
  it('after a level is cleared the next one starts, for the guest too', () => {
    const { host, guest, run } = pair(); run(3);
    Object.assign(host.world.copters[0]!, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 }); run(seconds(3.5));
    Object.assign(host.world.copters[0]!, padCentre(caveByNumber(levels[0]!, 2), H), { ground: true, vx: 0, vy: 0 }); run(seconds(1));
    expect(host.world.done).toBe(false); // co-op flies twice the passengers: the guest's fare is still open
    const own = () => guest.world.copters.find(c => c.id === 1)!;
    Object.assign(own(), padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 }); run(seconds(3.5));
    Object.assign(own(), padCentre(caveByNumber(levels[0]!, 2), H), { ground: true, vx: 0, vy: 0 }); run(seconds(1));
    expect(host.world.done).toBe(false); // the last passenger is still walking into their cave
    run(seconds(6));
    expect(host.world.done).toBe(true);
    run(seconds(5));
    expect(host.levelIndex).toBe(0); // the stats screen waits for the host's Continue
    expect(guest.world.stats.pilots.map(p => p.delivered)).toEqual([1, 1]); // and the guest sees the same stats
    expect(host.next()).toBe(true);
    run(3);
    expect(host.levelIndex).toBe(1);
    expect(guest.levelIndex).toBe(1);
    expect(guest.world.level.name).toBe('second');
  });
});

describe('untrusted messages', () => {
  it('garbage and malformed messages are dropped', () => {
    expect(decode('hi')).toBeNull();
    expect(decode({ t: 'flight', c: { x: 'left' } })).toBeNull();
    expect(decode({ t: 'nope' })).toBeNull();
    expect(decode({ t: 'toString' })).toBeNull();
    expect(decode({ t: 'hello', v: PROTOCOL, pilot: 'x'.repeat(500) })).toBeNull();
  });
  it('a guest event may only be a flight event', () => {
    const c = { x: 1, y: 1, vx: 0, vy: 0, ang: 0, stamina: 1, ground: true, dead: 0, hurt: 0, crashes: 0, unwind: 0, soak: 0, plates: 0, pouch: 0, wait: 0, passed: 0, finish: 0 };
    expect(decode({ t: 'flight', level: 0, c, ev: [{ type: 'levelClear', copter: 1 }] })).toBeNull();
    expect(decode({ t: 'flight', level: 0, c, ev: [{ type: 'crash', copter: 1 }] })).not.toBeNull();
  });
  it('broken JSON from the wire does not stop the host', () => {
    const { b, host, run } = pair();
    b.sendRaw('{not json'); b.sendRaw(JSON.stringify({ t: 'flight', c: null }));
    expect(() => run(3)).not.toThrow();
    expect(host.world.copters).toHaveLength(2);
  });
  it('a guest cannot report events for the host\'s copter', () => {
    const { b, host, run } = pair(); run(1);
    Object.assign(host.world.copters[0]!, padCentre(caveByNumber(levels[0]!, 1), H), { ground: true, vx: 0, vy: 0 }); run(seconds(3.5));
    const c = { x: 1, y: 1, vx: 0, vy: 0, ang: 0, stamina: 1, ground: true, dead: 0, hurt: 0, crashes: 0, unwind: 0, soak: 0, plates: 0, pouch: 0, wait: 0, passed: 0, finish: 0 };
    const before = host.world.passengers[0]!.value;
    b.send({ t: 'flight', level: 0, c, ev: [{ type: 'hardLanding', copter: 0 }] }); run(1);
    expect(host.world.passengers[0]!.value).toBeGreaterThan(before - T.fare.hardLandingCost);
  });
});

describe('a host that sends nonsense', () => {
  it('a level number that does not exist is ignored, not a crash', () => {
    const { a, guest, run } = pair(); run(3);
    a.send({ t: 'welcome', v: PROTOCOL, id: 1, level: 99 });
    a.send({ t: 'welcome', v: PROTOCOL, id: 1, level: 0.5 });
    expect(() => run(3)).not.toThrow();
    expect(guest.levelIndex).toBe(0);
  });
  it('a snapshot for a level that does not exist is ignored', () => {
    const { a, guest, host, run } = pair(); run(3);
    const s = JSON.parse(JSON.stringify({ t: 'snap', s: { ...host.world, level: -1, events: [] } }));
    a.send(s);
    expect(() => run(1)).not.toThrow();
    expect(guest.levelIndex).toBe(0);
  });
  it('a pterodactyl hit must say which way it pushes', () => {
    const snap = (events: unknown[]) => ({ t: 'snap', s: { t: 0, level: 0, intro: 0, score: 0, delivered: 0, done: false, failing: 0, nextFare: 0, skipped: 0, mayLose: 0, stats: newStats(), copters: [], passengers: [], stone: null, fruit: null, ptero: null, gear: {}, events } });
    expect(decode(snap([{ type: 'pteroHit', copter: 1 }]))).toBeNull();
    expect(decode(snap([{ type: 'pteroHit', copter: 1, dir: 5 }]))).toBeNull();
    expect(decode(snap([{ type: 'pteroHit', copter: 1, dir: -1 }]))).not.toBeNull();
    expect(decode(snap([{ type: 'madeUp' }]))).toBeNull();
  });
});

describe('room codes', () => {
  it('are 6 easy-to-read characters', () => {
    const code = newRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('the level title card', () => {
  const up = input({ up: true });
  it('holds the world still for NET.titleCard seconds, however hard the pilot pedals, then play starts', () => {
    const host = new HostSession(levels, 'hero-b', T), y0 = host.world.copters[0]!.y;
    for (let i = 0; i < seconds(NET.titleCard) - 1; i++) host.tick(up);
    expect(host.intro).toBeGreaterThan(0);
    expect(host.world.t).toBe(0);
    expect(host.world.copters[0]!.y).toBe(y0);
    for (let i = 0; i < 30; i++) host.tick(up);
    expect(host.intro).toBe(0);
    expect(host.world.copters[0]!.y).toBeLessThan(y0);
  });
  it('any key skips it', () => {
    const host = new HostSession(levels, 'hero-b', T);
    host.skipIntro(); host.tick(up);
    expect(host.world.t).toBeGreaterThan(0);
  });
  it('every new level shows its card again', () => {
    const host = new HostSession(levels, 'hero-b', T);
    host.skipIntro(); host.world.done = true;
    expect(host.next()).toBe(true);
    expect(host.intro).toBe(NET.titleCard);
  });
  it('co-op: the guest\'s copter waits for the host\'s card too', () => {
    const [a, b] = memoryPair();
    const host = new HostSession(levels, 'hero-b', T, a), guest = new GuestSession(levels, 'heroine-c', T, b);
    a.connect(); a.flush(); b.flush(); a.flush();
    const own = () => guest.world.copters.find(c => c.id === 1)!;
    for (let i = 0; i < 6; i++) { host.tick(up); a.flush(); b.flush(); }
    const y0 = own().y;
    for (let i = 0; i < 30; i++) { host.tick(input()); guest.tick(up); a.flush(); b.flush(); }
    expect(guest.intro).toBeGreaterThan(0);
    expect(own().y).toBe(y0);
    host.skipIntro();
    for (let i = 0; i < 30; i++) { host.tick(input()); guest.tick(up); a.flush(); b.flush(); }
    expect(own().y).toBeLessThan(y0);
  });
  it('the guest cannot skip the host\'s card', () => {
    const { guest } = pair();
    guest.intro = 1; guest.skipIntro();
    expect(guest.intro).toBe(1);
  });
});

describe('between levels in co-op', () => {
  const cleared = () => { const p = pair(); p.run(3); p.host.world.done = true; p.run(6); return p; };
  it('the next level starts when both are ready, each with their own upgrades, on both screens', () => {
    const { host, guest, run } = cleared();
    host.ready({ hook: 1 }); run(3);
    expect(host.levelIndex).toBe(0);
    guest.ready({ plates: 2 }); run(6);
    expect([host.levelIndex, guest.levelIndex]).toEqual([1, 1]);
    for (const w of [host.world, guest.world]) expect(w.gear).toEqual({ 0: { hook: 1 }, 1: { plates: 2 } });
    expect(guest.world.copters.find(c => c.id === 1)!.plates).toBe(2);
  });
  it('the guest may be ready first', () => {
    const { host, guest, run } = cleared();
    guest.ready({}); run(3);
    expect(host.levelIndex).toBe(0);
    host.ready({}); expect(host.levelIndex).toBe(1);
  });
  it('a guest who leaves does not hold the host up; a host who leaves strands the guest, who is told', () => {
    const one = cleared();
    one.host.ready({}); one.b.leave(); one.a.flush();
    expect(one.host.levelIndex).toBe(1);
    const two = cleared();
    expect(two.guest.stranded).toBe(false);
    two.a.leave(); two.b.flush();
    expect(two.guest.stranded).toBe(true);
  });
  it('ready before the level is cleared counts for nothing', () => {
    const { host, guest, run } = pair(); run(3);
    guest.ready({ hook: 1 }); run(3);
    host.world.done = true; host.ready({}); run(3);
    expect(host.levelIndex).toBe(0);
  });
  it('another guest starts the level\'s count afresh; the level keeps what the first one did', () => {
    const { a, b, host, run } = pair(); run(3);
    pilotStats(host.world.stats, 1).nuggets = 9;
    const before = totals(host.world.stats).nuggets;
    b.leave(); a.flush(); b.user = 'friend';
    b.send({ t: 'hello', v: PROTOCOL, pilot: 'heroine-c', gear: {} }); a.flush();
    expect(host.world.copters).toHaveLength(2);
    expect(pilotStats(host.world.stats, 1).nuggets).toBe(0);
    expect(totals(host.world.stats).nuggets).toBe(before); // but the level keeps what they did
    b.leave(); a.flush(); b.user = 'third'; b.send({ t: 'hello', v: PROTOCOL, pilot: 'heroine-c', gear: {} }); a.flush();
    expect(host.world.stats.pilots.length).toBeLessThanOrEqual(3); // many guests do not outgrow the message
    expect(totals(host.world.stats).nuggets).toBe(before);
  });
  it('bug: a guest whose line dropped in the workshop came back without what they had just bought', () => {
    const { a, b, host, guest, run } = cleared();
    guest.gear = { hook: 1 }; b.leave(); a.flush(); b.flush();
    a.connect(); for (let i = 0; i < 3; i++) { a.flush(); b.flush(); }
    expect(host.world.gear[1]).toEqual({ hook: 1 });
    run(3);
  });
  it('upgrades from a peer: unknown ones, or levels that do not exist, are refused', () => {
    for (const gear of [{ jetpack: 1 }, { hook: 9 }, { hook: -1 }, null, undefined]) {
      expect(decode({ t: 'hello', v: PROTOCOL, pilot: 'x', gear })).toBeNull();
      expect(decode({ t: 'ready', level: 0, gear })).toBeNull();
    }
    expect(decode({ t: 'ready', level: 0, gear: { hook: 1 } })).not.toBeNull();
    const { host } = pair(), snap = (gear: unknown) => decode({ t: 'snap', s: JSON.parse(JSON.stringify({ ...host.world, gear, level: 0, intro: 0, events: [] })) });
    expect(snap({ 0: { hook: 1 } })).not.toBeNull();
    expect(snap({ 0: { hook: 5 } })).toBeNull();
  });
});

describe('continue after the stats screen', () => {
  it('does nothing before the level is cleared, or after the last level', () => {
    const host = new HostSession(levels, 'hero-b', T);
    expect(host.next()).toBe(false);
    host.world.done = true; expect(host.next()).toBe(true);
    host.world.done = true; expect(host.next()).toBe(false);
    expect(host.levelIndex).toBe(1);
  });
  it('a snapshot whose stats are malformed is dropped', () => {
    const { a, guest, host, run } = pair(); run(3);
    const bad = JSON.parse(JSON.stringify({ t: 'snap', s: { ...host.world, level: 0, intro: 0, events: [], stats: { time: 'x', impatient: 0, pilots: [], dropper: null } } }));
    expect(decode(bad)).toBeNull();
    a.send(bad); run(1);
    expect(guest.world.stats.time).not.toBe('x');
  });
});
