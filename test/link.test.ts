import { describe, expect, it, vi } from 'vitest';
import { AfterLevel } from '../src/app/afterLevel';
import { noticeOf } from '../src/app/cards';
import { menuItems, stepPause } from '../src/app/pause';
import { PurseStore } from '../src/app/purse';
import { levelLines } from '../src/app/results';
import { caveByNumber, padCentre, testLevel } from '../src/core/level';
import { fareCount } from '../src/core/passengers';
import { newStats, pilotStats } from '../src/core/stats';
import { copterById, type World } from '../src/core/world';
import { decode, PROTOCOL, snapshotOf, type Message } from '../src/net/protocol';
import { GuestSession, HostSession, NET } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { H, input, seconds, T } from './helpers';
import { pair } from './pair';

/** The line between the players: silence, coming back, other versions, bad objects; and the ways out of a level. */

const levels = [testLevel(), testLevel({ name: 'second' })];
const parked = (cave: number) => ({ ...padCentre(caveByNumber(levels[0]!, cave), H), ground: true, vx: 0, vy: 0 });
const joined = () => { const p = pair(levels); p.run(3); return p; };
const wire = (m: unknown) => JSON.parse(JSON.stringify(m)) as Message;
type Pair = ReturnType<typeof pair>;
/** One side's tab sleeps: it hears, but does not tick. */
const only = (p: Pair, who: 'host' | 'guest', n: number, each = () => {}) => { for (let i = 0; i < n; i++) { p[who].tick(input()); each(); p.a.flush(); p.b.flush(); } };

describe('silence', () => {
  it('the guest is told after 3 s without the host, and no longer once it is back', () => {
    const p = joined();
    only(p, 'guest', seconds(2.8)); expect(p.guest.away).toBe(false);
    only(p, 'guest', seconds(0.4)); expect(p.guest.away).toBe(true);
    expect(p.guest.stranded).toBe(false);
    p.run(seconds(1.5)); expect(p.guest.away).toBe(false);
  });
  it('short hiccups never show, and one lone message does not blink the notice off', () => {
    const p = joined();
    for (let k = 0; k < 5; k++) { only(p, 'guest', seconds(2.5)); p.run(6); expect(p.guest.away).toBe(false); }
    only(p, 'guest', seconds(4)); let off = 0;
    for (let k = 0; k < 4; k++) { p.run(3); only(p, 'guest', seconds(2), () => { off += +!p.guest.away; }); }
    expect(off).toBe(0);
  });
  it('bug: a sleeping guest with a rider aboard held the level for ever; after 30 s the host carries on, and the guest is let back in when it wakes', () => {
    const p = joined();
    Object.assign(copterById(p.guest.world, 1)!, parked(1)); p.run(seconds(4));
    expect(p.host.world.passengers.some(q => q.copter === 1 && q.state === 'riding')).toBe(true);
    only(p, 'host', seconds(4)); expect(p.host.away).toBe(true); expect(p.host.world.copters).toHaveLength(2);
    only(p, 'host', seconds(27)); expect(p.host.world.copters).toHaveLength(1);
    expect(p.host.away).toBe(false);
    only(p, 'host', seconds(60)); expect(p.host.world.copters).toHaveLength(1);
    p.run(seconds(4)); // it wakes
    expect(p.host.world.copters).toHaveLength(2);
    expect([p.guest.away, p.guest.stranded]).toEqual([false, false]);
    expect(p.guest.world.t).toBeCloseTo(p.host.world.t, 0);
  });
  it('bug: a host in the workshop waited for ever for a guest who sleeps', () => {
    const p = joined(); p.host.world.done = true; p.run(6); p.host.ready({});
    only(p, 'host', seconds(31)); expect(p.host.levelIndex).toBe(1);
    p.run(seconds(4)); expect(p.guest.levelIndex).toBe(1);
  });
  it('bug: a second tab took the seat and the first froze without a word; it is told, and does not grab the seat back', () => {
    const p = joined(); let told = 0;
    const second = (m: Message) => { Object.assign(p.b, { id: 'tab2' }); p.b.send(m); p.a.flush(); Object.assign(p.b, { id: 'b' }); };
    const send = p.a.send.bind(p.a); p.a.send = (m: Message, to?: string) => { if (to !== 'tab2') send(m); }; // what the host tells the second tab
    second({ t: 'hello', v: PROTOCOL, pilot: 'hero-c', gear: {} });
    for (let i = 0; i < seconds(5); i++) { p.run(1); second({ t: 'drop', level: 0, dir: 0 }); told += +p.guest.away; }
    expect(told).toBeGreaterThan(0);
    expect(copterById(p.host.world, 1)!.pilot).toBe('hero-c');
  });
});

describe('versions', () => {
  it('a hello or welcome with another number, or none, is seen as another version, whatever else it holds', () => {
    for (const m of [{ t: 'hello', pilot: 'x', gear: {} }, { t: 'hello', v: PROTOCOL + 1 }, { t: 'welcome', id: 1, level: 0 }]) expect(decode(m)).toEqual({ t: 'otherVersion' });
    expect(decode({ t: 'otherVersion' })).toBeNull();
    expect(decode({ t: 'hello', v: PROTOCOL, pilot: 'x' })).toBeNull();
  });
  it('an older guest: the host is told, and it does not join', () => {
    const [a, b] = memoryPair(), host = new HostSession(levels, 'hero-b', T, a);
    b.sendRaw(JSON.stringify({ t: 'hello', pilot: 'hero-c', gear: {} })); a.flush();
    expect(host.otherVersion).toBe(true); expect(host.world.copters).toHaveLength(1);
    b.leave(); a.flush(); expect(host.otherVersion).toBe(false);
  });
  it('a build from before the races (number 1) is told on screen, in the menu and in the game', () => {
    const [a, b] = memoryPair(), host = new HostSession(levels, 'hero-b', T, a);
    b.sendRaw(JSON.stringify({ t: 'hello', v: 1, pilot: 'hero-c', gear: {} })); a.flush();
    expect(host.world.copters).toHaveLength(1); expect(noticeOf(host)).toBe('Another version: both reload the page');
    const [c, d] = memoryPair(), guest = new GuestSession(levels, 'hero-c', T, d);
    c.sendRaw(JSON.stringify({ t: 'welcome', v: 1, id: 1, level: 0 })); d.flush();
    expect(guest.welcomed).toBe(false); expect(noticeOf(guest)).toBe('Another version: both reload the page');
  });
  it('each side tells the other its number, so both are told', () => {
    const [a, b] = memoryPair(), guest = new GuestSession(levels, 'hero-c', T, b);
    a.sendRaw(JSON.stringify({ t: 'welcome', v: PROTOCOL + 1, somethingNew: 1 })); b.flush();
    expect(guest.otherVersion).toBe(true); expect(guest.welcomed).toBe(false);
    const heard: Message[] = [], [c, d] = memoryPair(); new HostSession(levels, 'hero-b', T, c); d.onMessage(m => heard.push(m));
    d.sendRaw(JSON.stringify({ t: 'hello', v: PROTOCOL + 1 })); c.flush(); d.flush();
    expect(heard).toEqual([{ t: 'welcome', v: PROTOCOL, id: 1, level: 0 }]);
  });
});

describe('one bad object', () => {
  it('bug: a stone out of range had every snapshot refused; now only the stone is missing, and the console says so', () => {
    const { a, b, host, guest } = joined(), warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = { ...snapshotOf(host.world, 0, 0, []), score: 77, stone: { x: 0, y: 2e6, vx: 0, vy: 0, heldBy: null, resting: false, gone: 0, home: { x: 0, y: 0 } } };
    a.send({ t: 'snap', s }); b.flush();
    expect(guest.world.score).toBe(77); expect(guest.world.stone).toBeNull();
    expect(warn).toHaveBeenCalled(); warn.mockRestore();
  });
});

describe('numbers from the host', () => {
  const snap = (w: World, over: object, passenger: object = {}) => {
    const m = wire({ t: 'snap', s: { ...snapshotOf(w, 0, 0, []), ...over } }) as Extract<Message, { t: 'snap' }>;
    Object.assign(m.s.passengers[0]!, passenger);
    return decode(m);
  };
  it('a title card lasts seconds, ids are whole numbers from 0, the guest is never the host', () => {
    const w = joined().host.world;
    expect(snap(w, {})).not.toBeNull();
    for (const intro of [1e6, 6, -1]) expect(snap(w, { intro })).toBeNull();
    for (const id of [-1, 0.5]) expect(snap(w, {}, { id })).toBeNull();
    expect(snap(w, { copters: [{ ...w.copters[0], id: 0.5 }] })).toBeNull();
    for (const load of [-1, -0.1, 11, NaN]) expect(snap(w, { copters: [{ ...w.copters[0], load }] })).toBeNull(); // bug: -1 is a weight of nothing, an endless lift, and the guest's page hung
    for (const id of [0, 2, 0.5]) expect(decode({ t: 'welcome', v: PROTOCOL, id, level: 0 })).toBeNull();
  });
});

describe('a guest who comes back', () => {
  const earned = (p: Pair) => pilotStats(p.host.world.stats, 1).nuggets;
  const back = (p: Pair, user: string) => { p.b.leave(); p.b.user = user; p.b.send({ t: 'hello', v: PROTOCOL, pilot: 'hero-c', gear: {} }); p.a.flush(); };
  it('mid-level the same player keeps what they earned; a different friend starts from nothing', () => {
    const p = joined(); pilotStats(p.host.world.stats, 1).nuggets = 9;
    back(p, p.b.user); expect(earned(p)).toBe(9);
    back(p, 'friend'); expect(earned(p)).toBe(0);
  });
  it('behind the results: nothing twice for one who saw the end, but the pay of one who was away for it', () => {
    const p = joined(); pilotStats(p.host.world.stats, 1).nuggets = 9; p.host.world.done = true; p.run(6);
    back(p, p.b.user); expect(earned(p)).toBe(0);
    const q = joined(); pilotStats(q.host.world.stats, 1).nuggets = 9; q.b.leave(); q.host.world.done = true; only(q, 'host', 6);
    back(q, q.b.user); expect(earned(q)).toBe(9);
  });
  it('paid for one level, it is still owed the next, if it was away for that end', () => {
    const p = joined(); p.host.world.done = true; p.run(6); p.host.ready({}); p.guest.ready({}); p.run(6); expect(p.host.levelIndex).toBe(1);
    p.host.skipIntro(); p.run(6); pilotStats(p.host.world.stats, 1).nuggets = 5; p.b.leave(); p.host.world.done = true; only(p, 'host', 6);
    back(p, p.b.user); expect(earned(p)).toBe(5);
  });
  it('a guest who was ready and left does not make the next one ready', () => {
    const p = joined(); p.host.world.done = true; p.run(6); p.guest.ready({}); p.a.flush(); back(p, 'friend'); p.b.flush();
    p.host.ready({}); expect(p.host.world.done).toBe(true); p.guest.ready({}); p.a.flush(); expect(p.host.levelIndex).toBe(1);
  });
  it('by its own purse: a dropped line mid-level costs nothing', () => {
    const p = joined(), purse = new PurseStore(() => { throw new Error('none'); }), after = new AfterLevel(p.guest, purse, 2, () => {}, () => {});
    pilotStats(p.host.world.stats, 1).nuggets = 9;
    p.a.leave(); p.b.leave(); p.a.connect(); p.a.flush(); p.b.flush(); p.run(3);
    expect(p.guest.stranded).toBe(false);
    p.host.world.done = true; p.run(6); after.update(0.1);
    expect(purse.get().nuggets).toBe(9);
  });
});

describe('the fares at the end', () => {
  it('the total stands still once the level is over, and never falls below what was flown', () => {
    const p = joined(), w = p.host.world; w.nextFare = 2; w.done = true;
    expect(fareCount(w)).toBe(2); p.b.leave(); expect(fareCount(w)).toBe(2);
    const alone = new HostSession(levels, 'hero-b', T).world; alone.nextFare = 1; alone.done = true;
    alone.copters.push({ ...alone.copters[0]!, id: 1 }); expect(fareCount(alone)).toBe(1);
    const q = joined(); q.host.world.nextFare = 2; q.b.leave(); expect(fareCount(q.host.world)).toBe(2); // mid-level, both copies already out
  });
  it('one line says how many passengers were lost, and how; none when none were', () => {
    const s = Object.assign(newStats(), { drowned: 1 }); pilotStats(s, 0).delivered = 3;
    expect(levelLines(s, 6)[2]).toBe('3 passengers lost: 1 drowned, 2 flooded in');
    expect(levelLines(s, 4)[2]).toBe('1 passenger lost: 1 drowned');
    s.drowned = 0; expect(levelLines(s, 3)).toHaveLength(2); expect(levelLines(s, 4)[2]).toBe('1 passenger lost: 1 flooded in');
  });
});

describe('the Esc menu', () => {
  it('offers a restart only when alone; the arrows go round; Esc and Continue close it', () => {
    expect(menuItems(true)).toEqual(['Continue', 'Restart level', 'Leave', 'Sound', 'Music']);
    expect(menuItems(false)).toEqual(['Continue', 'Leave', 'Sound', 'Music']);
    expect(stepPause(0, 'up', false)).toEqual({ cursor: 3 });
    expect(stepPause(1, 'down', true)).toEqual({ cursor: 2 });
    expect(stepPause(1, 'back', true)).toEqual({ cursor: 1, pick: 'Continue' });
    expect(stepPause(1, 'ok', true)).toEqual({ cursor: 1, pick: 'Restart level' });
    expect(stepPause(1, 'ok', false, true)).toEqual({ cursor: 1, pick: 'Leave' });
  });
  it('Leave asks once more; moving on or Esc takes it back', () => {
    expect(stepPause(1, 'ok', false)).toEqual({ cursor: 1, sure: true });
    expect(stepPause(1, 'up', false, true)).toEqual({ cursor: 0 });
    expect(stepPause(1, 'back', false, true)).toEqual({ cursor: 1, pick: 'Continue' });
    expect(stepPause(1, 'ok', true, true)).toEqual({ cursor: 1, pick: 'Restart level' });
  });
  it('restarting a solo level starts it afresh, card and all; a co-op host cannot', () => {
    const solo = new HostSession(levels, 'hero-b', T, undefined, 1, { hook: 1 }); solo.skipIntro();
    for (let i = 0; i < 60; i++) solo.tick(input({ up: true }));
    solo.restart(); expect([solo.levelIndex, solo.world.t, solo.intro]).toEqual([1, 0, NET.titleCard]); expect(solo.world.gear[0]).toEqual({ hook: 1 });
    const { host, guest } = joined(), w = host.world; host.restart(); expect(host.world).toBe(w);
    expect([solo.solo, host.solo, guest.solo]).toEqual([true, false, false]);
  });
});
