import { describe, expect, it } from 'vitest';
import { Files, type Loaded } from '../src/app/files';
import { flown, HEADING, placed, stateOf, STOPS } from '../src/app/journey';
import { Ahead } from '../src/app/levelFiles';
import { textWidth } from '../src/app/pixelFont';
import { isFailed } from '../src/core/goal';
import { overlaps } from '../src/core/geom';
import { testLevel } from '../src/core/level';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { decode } from '../src/net/protocol';
import { GuestSession, HostSession, NET, PairSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { input, seconds, T } from './helpers';

const levels = [testLevel(), testLevel({ name: 'second' })];
const run = (s: HostSession, secs: number) => { for (let i = 0; i < seconds(secs); i++) s.tick(input({ up: true })); };

describe('the map', () => {
  it('has a stop for every level, apart from each other', () => {
    expect(STOPS).toHaveLength(LEVELS.length);
    STOPS.forEach(([x, y], i) => STOPS.forEach(([a, b], k) => { if (k !== i) expect(Math.hypot(a - x, b - y), `${i} ${k}`).toBeGreaterThan(18); }));
  });
  it('everything before this level is done, everything after it is to come', () => {
    expect([0, 16, 17, 18, 41].map(i => stateOf(i, 17))).toEqual(['done', 'done', 'current', 'coming', 'coming']);
    expect(stateOf(0, 0)).toBe('current');
  });
  it.each([1, 2])('%i flying: on the screen and under the heading all the way, and off the ring at its end', n => {
    for (const l of LEVELS) expect(textWidth(l.name, 3)).toBeLessThan(HEADING.w);
    STOPS.forEach(([x, y], i) => {
      for (let u = 0; u <= 1; u += 0.05) { const r = placed(i, n, u); expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= 960 && r.y + r.h <= 540, `${i}`).toBe(true); expect(overlaps(r, HEADING), `${i}`).toBe(false); }
      expect(overlaps(placed(i, n, 1), { x: x - 9, y: y - 9, w: 18, h: 18 }), `${i}`).toBe(false);
    });
  });
  it('each flight starts where the last one ended, without a jump; at level 1 the copter is there already', () => {
    for (let i = 1; i < STOPS.length; i++) {
      const from = placed(i, 1, 0), to = placed(i - 1, 1, 1); expect(Math.hypot(from.x - to.x, from.y - to.y)).toBeLessThan(0.01);
      for (let u = 0; u < 1; u += 0.02) { const p = placed(i, 1, u), q = placed(i, 1, u + 0.02); expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(10); }
    }
    expect(placed(0, 1, 0)).toEqual(placed(0, 1, 1));
  });
  it('it has arrived well before the card goes', () => { expect(flown(0)).toBe(0); expect(flown(NET.mapCard - 1)).toBe(1); });
});

describe('which card, and for how long', () => {
  it('a level\'s first is the map, 3.5 s, while the world stands still', () => {
    const s = new HostSession(levels, 'hero-b', T); s.showMap();
    expect([s.mapped, s.intro]).toEqual([true, NET.mapCard]); expect(NET.mapCard).toBe(3.5);
    run(s, NET.mapCard - 0.1); s.showMap(); expect(s.world.t).toBe(0); expect(s.intro).toBeGreaterThan(0);
    run(s, 0.2); expect(s.intro).toBe(0); expect(s.world.t).toBeGreaterThan(0);
  });
  it('a picture that is late changes nothing: the title card, 1.8 s', () => {
    const s = new HostSession(levels, 'hero-b', T); run(s, 0.1); s.showMap();
    expect(s.mapped).toBe(false); run(s, NET.titleCard); expect(s.world.t).toBeGreaterThan(0);
  });
  it('any key skips it', () => { const s = new HostSession(levels, 'hero-b', T); s.showMap(); run(s, 0.1); s.skipIntro(); expect(s.intro).toBe(0); s.showMap(); expect(s.intro).toBe(0); });
  it('a retry and a race keep the title card, the next level has the map again', () => {
    const s = new HostSession(levels, 'hero-b', T); s.showMap(); s.skipIntro();
    s.restart(); s.showMap(); expect([s.mapped, s.intro]).toEqual([false, NET.titleCard]);
    s.world.done = true; s.ready({}); s.showMap(); expect([s.levelIndex, s.mapped, s.intro]).toEqual([1, true, NET.mapCard]);
    const r = new HostSession([RACES[0]!], 'hero-b', T); r.showMap(); expect([r.mapped, r.intro]).toEqual([false, NET.titleCard]);
  });
  it('two at one computer have it too', () => { const s = new PairSession(levels, ['hero-b', 'heroine-c'], T); s.showMap(); expect(s.intro).toBe(NET.mapCard); });
});

describe('online', () => {
  const room = () => {
    const [a, b] = memoryPair(), host = new HostSession(levels, 'hero-b', T, a), guest = new GuestSession(levels, 'heroine-c', T, b);
    const go = (secs: number, each = () => {}) => { for (let i = 0; i < seconds(secs); i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); each(); } };
    const join = () => { a.connect(); a.flush(); b.flush(); a.flush(); };
    return { a, b, host, guest, go, join };
  };
  it('the guest sees the host\'s map from its first moment to its last, and no longer', () => {
    const { host, guest, go, join } = room(); join(); host.showMap(); guest.showMap();
    let wrong = 0, most = 0;
    go(NET.mapCard + 0.3, () => { if (guest.intro > 0) { if (!guest.mapped) wrong++; most = Math.max(most, Math.abs(guest.intro - host.intro)); } });
    expect(wrong).toBe(0); expect(most).toBeLessThan(0.1); expect(guest.intro).toBe(0);
  });
  it('the next level: the map for both; without it here the title card for both', () => {
    for (const here of [true, false]) {
      const { host, guest, go, join } = room(); join(); go(2.5);
      host.world.done = true; go(0.2); host.ready({}); guest.ready({}); host.loaded = true;
      for (let i = 0; i < 6; i++) { if (here && host.levelIndex === 1) host.showMap(); go(0.05); }
      expect([host.levelIndex, guest.levelIndex, host.mapped, guest.mapped]).toEqual([1, 1, here, here]);
    }
  });
  it('a failed level tried again: the title card for both', () => {
    const { host, guest, go, join } = room(); join(); host.showMap(); go(NET.mapCard + 0.2);
    Object.assign(host.world, { failing: 1, done: true }); go(0.2); expect(isFailed(host.world)).toBe(true);
    host.ready({}); guest.ready({}); for (let i = 0; i < 6; i++) { host.showMap(); go(0.05); }
    expect([host.levelIndex, host.mapped, guest.mapped]).toEqual([0, false, false]); expect(guest.intro).toBeGreaterThan(1);
  });
  it('who joins in the middle of the map sees it from the start, like the host', () => {
    const { host, guest, go, join } = room(); host.showMap(); for (let i = 0; i < seconds(2.5); i++) host.tick(input());
    join(); expect(host.intro).toBe(NET.mapCard); go(0.2); expect([guest.mapped, host.mapped]).toEqual([true, true]); expect(guest.intro).toBeGreaterThan(3);
  });
  it('the message that tells it has always been allowed', () => {
    const { host } = room(); expect(decode({ t: 'snap', s: JSON.parse(JSON.stringify({ ...host.world, level: 0, intro: NET.mapCard, events: [] })) })).not.toBeNull();
  });
});

it('the picture is asked for after the first map\'s own, before the next one\'s, never waited for, and kept', async () => {
  const asked: string[] = [], give = new Map<string, () => void>(), settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const files = new Files(url => new Promise(ok => { asked.push(url); give.set(url, () => ok(new Blob())); }), async url => (url.endsWith('.json') ? { sheets: [], sprites: {} } : { url, close: () => {} }) as Loaded);
  const ahead = new Ahead(files, map => [`${map}.png`], ['map.png']), come = async (u: string) => { give.get(u)!(); await settle(); };
  ahead.wait(0, 1); await come('./sprites/manifest.json'); ahead.wait(0, 1); expect(asked).not.toContain('map.png');
  await come('0.png'); expect(ahead.wait(0, 1)).toBeNull(); expect(asked.slice(-2)).toEqual(['map.png', '1.png']);
  await come('1.png'); expect(ahead.wait(1, 2)).toBeNull(); expect(ahead.idle(1)).toBe(true);
  await come('map.png'); ahead.wait(2, null); expect(files.picture('map.png')).not.toBeNull();
});
