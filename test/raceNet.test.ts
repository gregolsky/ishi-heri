import { describe, expect, it } from 'vitest';
import { testLevel } from '../src/core/level';
import { COUNTDOWN, gateAt, LAST, passes, raceClock } from '../src/core/race';
import { copterById, newWorld, type World } from '../src/core/world';
import { decode, flightOf, PROTOCOL, snapshotOf, type Message } from '../src/net/protocol';
import { GuestSession, HostSession, NET } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { course, input, seconds, T } from './helpers';
import { pair } from './pair';

/** A race over the wire. */
const own = (w: World) => copterById(w, 1)!;
const started = () => { const p = pair([course()]); p.run(seconds(COUNTDOWN) + 6); return p; };
/** Takes a copter through its next `n` gates, a tick at each. */
const through = (p: ReturnType<typeof started>, who: 'host' | 'guest', n: number) => {
  for (let i = 0; i < n; i++) {
    const w = p[who].world, c = copterById(w, who === 'host' ? 0 : 1)!, g = gateAt(w.level.race!, c.passed)!;
    Object.assign(c, { x: g.x, y: 500, vx: 0, vy: 0, ground: false }); p.run(1);
  }
};

/** One side ticks and hears; the other's tab sleeps: it hears, but does not tick. */
const only = (p: ReturnType<typeof started>, who: 'host' | 'guest', n: number) => { for (let i = 0; i < n; i++) { p[who].tick(input()); p.a.flush(); p.b.flush(); } };
const result = (w: World) => copterById(w, 1) && (({ passed, finish, crashes }) => ({ passed, finish, crashes }))(own(w));
/** The same page's line breaks and comes back, as player `user`. */
const back = (p: ReturnType<typeof started>, user = p.b.user) => { p.b.leave(); p.b.user = user; p.b.connect(); p.a.flush(); p.b.flush(); p.a.flush(); };

describe('a race over the internet', () => {
  it('both stand on their own starts and count their own gates; each sees the other\'s', () => {
    const p = pair([course()]); p.run(4);
    for (const w of [p.host.world, p.guest.world]) expect([0, 1].map(id => copterById(w, id)!.y)).toEqual([850, 650]);
    p.run(seconds(COUNTDOWN)); through(p, 'guest', 3); through(p, 'host', 1); p.run(4);
    for (const w of [p.host.world, p.guest.world]) expect([0, 1].map(id => copterById(w, id)!.passed)).toEqual([1, 3]);
  });
  it('the guest finishes by its own clock, and the race ends for both', () => {
    const p = started(), n = passes(course().race!);
    through(p, 'guest', n); const t = own(p.guest.world).finish;
    expect(t).toBeGreaterThan(0); p.run(4);
    expect(own(p.host.world).finish).toBeCloseTo(t, 6); expect(p.host.world.done).toBe(false);
    through(p, 'host', n); p.run(4);
    expect([p.host.world.done, p.guest.world.done]).toEqual([true, true]);
  });
  it('a guest who crashes comes back at its last gate', () => {
    const p = started(); through(p, 'guest', 2); Object.assign(own(p.guest.world), { dead: 0.1, x: 2500 }); p.run(12);
    expect(Math.abs(own(p.guest.world).x - 1820)).toBeLessThan(2); expect(Math.abs(own(p.host.world).x - 1820)).toBeLessThan(2);
  });
  it('once both are ready the same course starts again from nothing, and a late report from the old race does not count', () => {
    const p = started(), n = passes(course().race!);
    through(p, 'guest', n); through(p, 'host', n); p.run(4);
    const late: Message = { t: 'flight', level: 0, c: flightOf(own(p.guest.world)) };
    p.host.ready({}); expect(p.host.world.done).toBe(true); // not without the other
    p.guest.ready({}); p.b.flush(); p.a.flush(); p.run(1);
    expect(p.host.world.done).toBe(false); expect(p.host.intro).toBeGreaterThan(NET.titleCard - 0.1);
    p.b.send(late); p.a.flush(); expect(own(p.host.world)).toMatchObject({ passed: 0, finish: 0 });
    p.host.skipIntro(); p.run(8);
    expect(own(p.guest.world)).toMatchObject({ passed: 0, finish: 0, y: 650 }); expect(raceClock(p.guest.world)).toBeLessThan(0);
  });
  it('a guest whose clock runs a little ahead of the host\'s keeps its own time, so both screens show the same', () => {
    const p = started(); p.host.world.t = 60 + COUNTDOWN;
    p.b.send({ t: 'flight', level: 0, c: { ...flightOf(own(p.guest.world)), passed: 9, finish: 60.04 } }); p.a.flush();
    expect(own(p.host.world).finish).toBe(60.04);
  });
  it('what the guest claims stays within reason, and a refused gate does not freeze its copter', () => {
    const p = started(), say = (over: object) => { p.b.send({ t: 'flight', level: 0, c: { ...flightOf(own(p.guest.world)), ...over } }); p.a.flush(); return own(p.host.world); };
    expect(say({ passed: 3 }).passed).toBe(3);
    expect(say({ passed: 1, x: 1234 })).toMatchObject({ passed: 3, x: 1234 });
    expect(say({ passed: 3, finish: 1 }).finish).toBe(0);
    p.host.world.t = 60 + COUNTDOWN;
    expect(say({ passed: 1000, finish: 2 })).toMatchObject({ passed: 9, finish: 50 });
    expect(say({ passed: 9, finish: 55 }).finish).toBe(50); // said once
  });
  it('the numbers are checked', () => {
    const p = started(), c = flightOf(own(p.guest.world)), ok = (over: object) => decode({ t: 'flight', level: 0, c: { ...c, ...over } }) !== null;
    expect(ok({})).toBe(true);
    expect(ok({ passed: 9, finish: 5400 })).toBe(true); // bug: a race over an hour long had every report refused
    for (const bad of [{ passed: -1 }, { passed: 1.5 }, { passed: 1001 }, { passed: '1' }, { finish: -1 }, { finish: NaN }, { finish: 1e7 }, { finish: null }]) expect(ok(bad), JSON.stringify(bad)).toBe(false);
  });
  it('the guest\'s clock is its own after "go": neither a host asleep nor a delay that changes moves it, but a guest who slept catches up', () => {
    const p = started(), t = () => raceClock(p.guest.world), alone = (n: number) => { for (let i = 0; i < n; i++) { p.guest.tick(input()); p.b.flush(); } };
    let was = t(); alone(seconds(5)); p.run(6); // bug: the host's stopped clock pulled it back
    expect(t() - was).toBeCloseTo(5.1, 1);
    p.host.world.t = p.guest.world.t + 0.4; was = t(); p.run(6); // a snapshot that came faster than the ones before
    expect(t() - was).toBeCloseTo(0.1, 6);
    for (let i = 0; i < seconds(8); i++) { p.host.tick(input()); p.a.flush(); p.b.flush(); }
    p.guest.tick(input()); expect(t()).toBeGreaterThan(raceClock(p.host.world) - NET.clockSlack - 0.1);
  });
  it('after a silence the guest takes the host\'s count when it is further, and so both finish', () => {
    const p = started(), n = passes(course().race!); through(p, 'guest', 5); p.run(4);
    p.guest.world.copters.find(c => c.id === 1)!.passed = 0; // what a second welcome leaves
    p.run(6); expect([own(p.host.world).passed, own(p.guest.world).passed]).toEqual([5, 5]);
    through(p, 'guest', n - 5); through(p, 'host', n); p.run(6);
    expect([p.host.world.done, p.guest.world.done]).toEqual([true, true]);
    expect(own(p.guest.world).finish).toBe(own(p.host.world).finish);
  });
  it('a finish that came too late counts on neither screen', () => {
    const p = started(), n = passes(course().race!);
    through(p, 'host', n); through(p, 'guest', n - 1); p.run(seconds(LAST) - n); p.host.world.t += 1;
    p.host.tick(input()); expect(p.host.world.done).toBe(true); // the guest has not heard yet
    const g = gateAt(course().race!, n - 1)!; Object.assign(own(p.guest.world), { x: g.x, y: 500, vx: 0, vy: 0, ground: false }); p.guest.tick(input());
    expect(own(p.guest.world).finish).toBeGreaterThan(0); p.run(6);
    for (const w of [p.host.world, p.guest.world]) expect(own(w)).toMatchObject({ passed: n - 1, finish: 0 });
  });
  it('a guest who leaves the results lets a waiting host race again alone; a host who leaves tells a waiting guest', () => {
    const over = () => { const p = started(), n = passes(course().race!); through(p, 'guest', n); through(p, 'host', n); p.run(4); return p; };
    const p = over(); p.host.ready({}); expect(p.host.world.done).toBe(true);
    p.b.leave(); p.a.flush(); expect(p.host.world.done).toBe(false); expect(p.host.world.copters).toHaveLength(1);
    const q = over(); q.guest.ready({}); q.a.leave(); q.b.flush(); expect(q.guest.stranded).toBe(true);
  });
  it('nobody races with workshop upgrades, whatever they own', () => {
    const [a, b] = memoryPair(), host = new HostSession([course()], 'a', T, a, 0, { plates: 1 }), guest = new GuestSession([course()], 'b', T, b, { plates: 2 });
    a.connect(); for (let i = 0; i < 200; i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); }
    for (const s of [host, guest]) { expect(Object.values(s.world.gear).every(x => !Object.keys(x).length)).toBe(true); expect(s.world.copters.map(c => c.plates)).toEqual([0, 0]); }
  });
});

describe('a race both fly from the same "go"', () => {
  it('bug: a guest whose host slept through its countdown raced on alone, and kept the head start', () => {
    const p = pair([course()]); only(p, 'guest', seconds(COUNTDOWN) + 6);
    for (const x of [600, 1800]) { Object.assign(own(p.guest.world), { x, y: 500, vx: 0, vy: 0, ground: false }); only(p, 'guest', 1); }
    expect(own(p.guest.world).passed).toBe(2); p.run(6);
    expect(own(p.guest.world)).toMatchObject({ passed: 0, finish: 0, y: 650 }); expect(raceClock(p.guest.world)).toBeLessThan(0);
    p.run(seconds(COUNTDOWN) + 6);
    expect(result(p.host.world)).toMatchObject({ passed: 0 }); expect(Math.abs(p.guest.world.t - p.host.world.t)).toBeLessThan(0.2);
  });
  it('snapshots that were only late, or a little behind, do not restart it', () => {
    const p = pair([course()]); p.run(seconds(COUNTDOWN) - 60); const w = p.guest.world;
    for (let i = 0; i < seconds(3); i++) { p.host.tick(input()); p.guest.tick(input()); } // the line stands still, then all of it comes at once
    p.b.flush(); p.run(6); expect(p.guest.world).toBe(w); expect(Math.abs(w.t - p.host.world.t)).toBeLessThan(0.2);
    const q = pair([course()]); q.run(seconds(COUNTDOWN) - 30); const v = q.guest.world; only(q, 'guest', 50); q.run(6);
    expect(q.guest.world).toBe(v);
  });
  it('until "go" the guest\'s clock is the host\'s, back as well as forth', () => {
    const p = pair([course()]); p.run(seconds(1)); only(p, 'guest', 20); expect(p.guest.world.t).toBeGreaterThan(p.host.world.t + 0.3);
    p.run(6); expect(Math.abs(p.guest.world.t - p.host.world.t)).toBeLessThan(0.1);
  });
  it('a silent host does not restart it over and over, nor does a guest who comes back after "go"', () => {
    const p = pair([course()]); p.run(seconds(1)); const w = p.guest.world; only(p, 'guest', seconds(8)); expect(p.guest.world).toBe(w);
    const q = started(); q.run(60); back(q); const v = q.guest.world; q.run(30); expect(q.guest.world).toBe(v);
  });
});

describe('the result stands', () => {
  const n = passes(course().race!);
  const over = () => { const p = started(); own(p.guest.world).crashes = 2; through(p, 'guest', n); through(p, 'host', n); p.run(4); return { p, was: result(p.host.world) }; };
  it('bug: a guest away for over 30 s, or whose line broke, on the results screen took its finish along', () => {
    for (const away of [(p: ReturnType<typeof started>) => only(p, 'host', seconds(NET.giveUp + 1)), (p: ReturnType<typeof started>) => p.b.leave()]) {
      const { p, was } = over(); expect(was).toMatchObject({ passed: n, crashes: 2 }); expect(was!.finish).toBeGreaterThan(0);
      away(p); expect(result(p.host.world)).toEqual(was);
      back(p); p.run(8);
      for (const w of [p.host.world, p.guest.world]) { expect(w.copters).toHaveLength(2); expect(result(w)).toEqual(was); }
      p.host.ready({}); p.guest.ready({}); p.a.flush(); expect(p.host.world.done).toBe(false); expect(result(p.host.world)).toEqual({ passed: 0, finish: 0, crashes: 0 });
    }
  });
  it('a guest who finished and left while the host still flies has finished', () => {
    const p = started(); own(p.guest.world).crashes = 1; through(p, 'guest', n); p.run(4); const was = result(p.host.world);
    p.b.leave(); p.run(2); expect(result(p.host.world)).toEqual(was); expect(p.host.world.done).toBe(false);
    back(p); p.run(8); for (const w of [p.host.world, p.guest.world]) expect(result(w)).toEqual(was);
    through(p, 'host', n); p.run(4); expect(p.host.world.done).toBe(true); expect(result(p.guest.world)).toEqual(was);
    const q = started(); through(q, 'guest', n); q.run(4); q.b.leave(); only(q, 'host', seconds(LAST) + 6); expect(q.host.world.done).toBe(true);
  });
  it('so does "not finished", with the gates flown', () => {
    const p = started(); through(p, 'host', n); through(p, 'guest', 4); p.run(seconds(LAST) + 6); expect(p.host.world.done).toBe(true);
    p.b.leave(); expect(result(p.host.world)).toMatchObject({ passed: 4, finish: 0 }); back(p); p.run(8);
    for (const w of [p.host.world, p.guest.world]) expect(result(w)).toMatchObject({ passed: 4, finish: 0 });
  });
  it('another player does not inherit it, and one who left half-way does not hold the race up', () => {
    const { p } = over(); back(p, 'friend'); p.run(8); for (const w of [p.host.world, p.guest.world]) { expect(w.copters).toHaveLength(2); expect(result(w)).toMatchObject({ passed: 0, finish: 0 }); }
    const q = started(); through(q, 'guest', 3); q.run(4); q.b.leave(); expect(q.host.world.copters).toHaveLength(1);
  });
});

describe('the time that may be saved as a best', () => {
  const n = passes(course().race!);
  const tell = (p: ReturnType<typeof started>, over: object, done = false) => {
    const s = snapshotOf(p.host.world, 0, 0, []); p.a.send({ t: 'snap', s: { ...s, done, copters: s.copters.map(c => c.id === 1 ? { ...c, ...over } : c) } }); p.b.flush();
  };
  it('is the pilot\'s own, whatever the host makes of it', () => {
    const p = started(); through(p, 'guest', n); const t = own(p.guest.world).finish; expect(p.guest.ownTime).toBe(t);
    tell(p, { passed: n, finish: t + 5 }, true); p.guest.tick(input()); expect(own(p.guest.world).finish).toBe(t + 5); expect(p.guest.ownTime).toBe(t);
    through(p, 'host', n); expect(p.host.ownTime).toBe(p.host.world.copters[0]!.finish); expect(p.host.ownTime).toBeGreaterThan(0);
  });
  it('bug: a tampered host could write one: neither a finish it names nor gates it gives away count', () => {
    for (const [over, done] of [[{ passed: n, finish: 1 }, false], [{ passed: n, finish: 1 }, true], [{ passed: 0, finish: 1 }, true]] as const) {
      const p = started(); tell(p, over, done); p.guest.tick(input()); expect(own(p.guest.world).finish).toBe(1); expect(p.guest.ownTime).toBe(0);
    }
    const p = started(); tell(p, { passed: n - 1 }); through(p, 'guest', 1); expect(own(p.guest.world).finish).toBeGreaterThan(0); expect(p.guest.ownTime).toBe(0);
  });
  it('a rematch starts without one', () => {
    const p = started(); through(p, 'guest', n); through(p, 'host', n); p.run(4); p.host.ready({}); p.guest.ready({}); p.run(6);
    expect([p.host.ownTime, p.guest.ownTime]).toEqual([0, 0]);
  });
});

describe('one list of levels and courses', () => {
  const lv = [testLevel(), testLevel({ name: 'last' }), course(), course({ name: 'other' })];
  it('bug: a level sent during a race, or a course during a level, stopped the guest\'s screen; it is ignored', () => {
    for (const [first, other] of [[course(), testLevel()], [testLevel(), course()]]) {
      const p = pair([first!, other!]); p.run(6);
      p.a.send({ t: 'snap', s: snapshotOf(newWorld(other!, ['a', 'b'], T), 1, 0, []) }); p.a.send({ t: 'welcome', v: PROTOCOL, id: 1, level: 1 }); p.b.flush();
      expect(p.guest.levelIndex).toBe(0); expect(p.guest.world.level).toBe(first);
    }
  });
  it('levels follow each other but never run on into a race; a race is flown again', () => {
    const at = (start: number) => { const s = new HostSession(lv, 'a', T, undefined, start); s.world.done = true; return [s.next(), s.levelIndex]; };
    expect([0, 1, 2, 3].map(at)).toEqual([[true, 1], [false, 1], [true, 2], [true, 3]]);
  });
});
