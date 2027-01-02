import { describe, expect, it, vi } from 'vitest';
import NAMES from '../art/NAMES.md?raw';
import LICENSES from '../art/sfx/LICENSES.md?raw';
import { AfterLevel, DEAF } from '../src/app/afterLevel';
import { blinks, drawParty, EYES, FIRE, flameAt, PARTY_FILE, PARTY_WORDS } from '../src/app/party';
import { afterRun, CareerStore, CAREER_2, parseCareer, sinceWords, titleOf, type Career } from '../src/app/career';
import { creditWords, makerRows, PAGES, PASSENGER_NAMES, rolled, SOUND_MAKERS } from '../src/app/credits';
import { Ending, PRIZE, totalRows, WAIT, type EndingParts } from '../src/app/ending';
import { flownAt, folk, greeting, LANDS, LEGS, shotsOf, THE_END, viewAt } from '../src/app/flightHome';
import { castOf, CAST, PILOT_SPRITES } from '../src/app/look';
import { describe as say, PILOT_NAMES, step, swaps, type Screen } from '../src/app/menu';
import { trackOf } from '../src/app/music';
import { FONT, textWidth } from '../src/app/pixelFont';
import { redToBlue, woodToGold } from '../src/app/pilotMarks';
import { PurseStore } from '../src/app/purse';
import { COUNT_UP } from '../src/app/results';
import { seatsFor } from '../src/app/seats';
import { spoken, using } from '../src/app/using';
import { boards, hintOf } from '../src/app/titleScene';
import { testLevel } from '../src/core/level';
import { newStats, pilotStats } from '../src/core/stats';
import { newWorld } from '../src/core/world';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { GuestSession, HostSession, PairSession } from '../src/net/session';
import { T } from './helpers';
import { pair } from './pair';

const { readFileSync } = (globalThis as any).process.getBuiltinModule('node:fs'); // as page.test.ts
const memory = () => { const m = new Map<string, string>(); return { m, of: () => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }) }; };
const START = parseCareer(null), career = (over: Partial<Career> = {}): Career => ({ ...START, ...over });
const run = (over = {}, id = 0) => { const s = newStats(); Object.assign(pilotStats(s, id), { delivered: 6, perfectLandings: 4, crashes: 2, fruit: 3 }, over); return Object.assign(s, { time: 95.5, rescued: 1, drowned: 1, fell: 2 }); };

describe('the totals', () => {
  it('add up each cleared level, and remember the day and the level they began', () => {
    const one = afterRun(START, run(), 0, 70, 12, false, '2026-12-27'), two = afterRun(one, run(), 0, 30, 13, false, '2027-01-02');
    expect(two).toEqual({ delivered: 12, rescued: 2, drowned: 2, fell: 4, perfectLandings: 8, crashes: 4, fruit: 6, nuggets: 100, time: 191, since: '2026-12-27', from: 12, gold: false, wood: false });
    expect(sinceWords(two)).toBe('Cleared levels since 27 Dec 2026, from level 12 on');
    expect(sinceWords({ ...two, from: 1 })).toBe('Cleared levels since 27 Dec 2026'); expect(sinceWords(START)).toBe('Nothing counted yet');
  });
  it('the last level gives the golden copter, and later levels do not take it', () => {
    const won = afterRun(START, run(), 0, 0, 35, true, '2026-12-27'); expect(won.gold).toBe(true); expect(afterRun(won, run(), 0, 0, 1, false, '2026-12-28').gold).toBe(true);
  });
  it('nonsense from the other browser adds nothing, and no level more than it could', () => {
    const c = afterRun(START, Object.assign(run({ delivered: NaN, crashes: -5, fruit: 1e300 }), { time: Infinity, fell: 'x' as unknown as number }), 0, 5, 1, false, '2026-12-27');
    expect(c).toMatchObject({ delivered: 0, crashes: 0, fruit: 10_000, fell: 0, nuggets: 5 }); expect(Number.isFinite(c.time)).toBe(true);
  });
  it('a damaged save keeps what is good of it', () => {
    for (const text of [null, '', '{', 'null', '[]', '7', '{"v":2,"delivered":5}']) expect(parseCareer(text)).toEqual(START);
    expect(parseCareer('{"v":1,"delivered":5,"crashes":"x","time":-3,"since":"2026-99-01","from":-2,"gold":1}')).toEqual(career({ delivered: 5 }));
  });
  it('the level it began at never moves, whichever build saved it last', () => {
    const { m, of } = memory(), from = () => new CareerStore(of).get().from;
    for (const was of [1, 28, 29, 35]) for (let i = 0; i < 3; i++) {
      m.set('ugh2.career', JSON.stringify({ v: 1, delivered: 5, since: '2026-12-27', from: i ? from() : was })); // an old build's text
      new CareerStore(of).add(run(), 0, 9, 3, false); expect(from()).toBe(was);
    }
  });
  it('are kept, for each pilot apart; without storage they last for the visit', () => {
    const { m, of } = memory(), a = new CareerStore(of), b = new CareerStore(of, CAREER_2);
    a.add(run(), 0, 9, 3, false); expect(b.get()).toEqual(START); expect(new CareerStore(of).get()).toMatchObject({ delivered: 6, nuggets: 9, from: 3 }); expect([...m.keys()]).toEqual(['ugh2.career']);
    const none = new CareerStore(() => { throw new Error('no storage'); }); none.add(run(), 0, 9, 3, false); none.add(run(), 0, 9, 4, false); expect(none.get().delivered).toBe(12);
  });
  it('the golden copter is flown once won, and can be changed for the wooden one and back', () => {
    const c = new CareerStore(memory().of); expect(c.golden).toBeNull(); c.swap(); expect(c.golden).toBeNull();
    c.add(run(), 0, 0, 35, true); expect(c.golden).toBe(true); c.swap(); expect(c.golden).toBe(false); c.swap(); expect(c.golden).toBe(true);
  });
  it('a title for every pilot', () => {
    const of = (o: Partial<Career>) => titleOf(career({ delivered: 100, crashes: 10, fell: 1, ...o }));
    expect([titleOf(START), of({ crashes: 0, fell: 0 }), of({ perfectLandings: 80 }), of({ crashes: 50 }), of({ fruit: 50 }), of({ rescued: 30 }), of({ fell: 0 }), of({})])
      .toEqual(['Fresh from the cave', 'Stone-cold legend!', 'Feather-foot ace', 'Friend of every rock', 'Flying fruit bat', 'Hero of the lake', 'Safe as a cave', 'Trusty sky cabbie']);
  });
  it('fit their screen, for two as well', () => {
    const big = career({ delivered: 9_999_999, nuggets: 9_999_999, time: 9_999_999, since: '2026-12-27', from: 12 }), rows = totalRows([big, big]);
    expect(rows.at(-1)!.values[0]).toBe('2777h 46m'); expect(totalRows([career({ time: 95.5 })]).at(-1)!.values).toEqual(['1:35']);
    for (const { label, values } of rows) { expect(80 + textWidth(label, 3)).toBeLessThan(620 - textWidth(values[0]!, 3)); expect(textWidth(values[1]!, 3)).toBeLessThan(220); }
    for (const l of ['Stone-cold legend!', 'Friend of every rock']) expect(textWidth(l, 2)).toBeLessThanOrEqual(240);
    expect(textWidth(`Fuwari: ${sinceWords(big)}`, 2)).toBeLessThan(840);
  });
});

/** Seconds of the flight home before the last leg. */
const AWAY = LEGS.slice(0, -1).reduce((n, l) => n + l.time, 0);

describe('the flight home', () => {
  const shots = shotsOf(LEVELS);
  it('passes every land once and ends where the first flight began, within 25 to 40 s', () => {
    expect(shots.map(s => s.level)).toEqual(LEGS.map(l => l.level)); expect(new Set(shots.map(s => LEVELS[s.map]!.biome)).size).toBe(6);
    expect(shots[0]!.map).toBe(LEVELS.length - 1); expect(shots.at(-1)).toMatchObject({ map: 0, home: true });
    const total = shots.slice(0, -1).reduce((n, s) => n + s.time, THE_END); expect(total).toBeGreaterThanOrEqual(25); expect(total).toBeLessThanOrEqual(40);
  });
  it('no copter flies through rock or out of the picture, alone or with a second one', () => {
    for (const shot of shots) for (const n of [1, 2]) for (let i = 0; i < n; i++) for (let t = 0; t <= shot.time; t += 0.05) {
      const c = flownAt(shot, i, n, t), v = viewAt(shot, t), level = LEVELS[shot.map]!, feet = c.y + T.copter.h / 2, where = `${shot.level} ${i}/${n} ${t.toFixed(2)}`;
      expect(level.solids.some(s => c.x + T.copter.w / 2 > s.x && c.x - T.copter.w / 2 < s.x + s.w && feet > s.y + 1 && feet - T.copter.h < s.y + s.h), where).toBe(false);
      expect(v.x >= 0 && v.y >= 0 && v.x + v.w <= level.width && v.y + v.h <= level.height, where).toBe(true);
      if (!shot.home || t > 1.6) { expect(c.x - v.x, where).toBeGreaterThan(60); expect(c.x - v.x, where).toBeLessThan(v.w - 40); }
      expect(feet - v.y, where).toBeGreaterThan(150); expect(feet - v.y, where).toBeLessThan(v.h);
    }
  });
  it('at home they land side by side on the ground and stay', () => {
    const home = shots.at(-1)!, floor = LEVELS[0]!.caves[0]!.floor;
    for (const n of [1, 2]) for (let i = 0; i < n; i++) for (const t of [LANDS, 100]) expect(flownAt(home, i, n, t)).toMatchObject({ y: floor - T.copter.h / 2, vx: 0, vy: 0, ground: true });
    expect(Math.abs(flownAt(home, 0, 2, 20).x - flownAt(home, 1, 2, 20).x)).toBeGreaterThan(T.copter.drawn);
  });
  it('everybody stands on rock, is somebody else, and the whole cast is at home', () => {
    for (const shot of shots) for (const n of [1, 2]) {
      const them = folk(shot, LEVELS[shot.map]!, n);
      for (const p of them) expect(LEVELS[shot.map]!.solids.some(s => s.y === p.y && p.x >= s.x && p.x <= s.x + s.w), `${shot.level} ${p.x}`).toBe(true);
      expect(new Set(them.map(castOf)).size).toBe(them.length);
    }
    expect(folk(shots.at(-1)!, LEVELS[0]!, 1)).toHaveLength(12);
  });
  it('they bow and hop by turns, and only cheer once a copter is down', () => {
    const all = Array.from({ length: 64 }, (_, i) => i / 10); expect(all.some(t => greeting(1, t, false).bow !== null)).toBe(true); expect(all.some(t => greeting(1, t, false).up > 0)).toBe(true);
    expect(all.every(t => greeting(1, t, true).bow === null)).toBe(true);
  });
});

const rig = (over: Partial<EndingParts> = {}) => {
  const c = new CareerStore(memory().of), said = vi.fn(), quit = vi.fn(), play = vi.fn(), here = vi.fn((_: number) => ({ ready: true, failed: false, progress: 1 }));
  c.add(run(), 0, 70, 35, true);
  const e = new Ending({ flown: newWorld(LEVELS.at(-1)!, ['hero-b'], T), levels: LEVELS, files: LEVEL_FILES, flyers: [{ id: 0, name: 'Kachi', career: c, won: true }], here, party: () => null, still: false, say: said, play, quit, ...over });
  const go = (s: number) => { for (let t = 0; t < s; t += 0.1) e.update(0.1); };
  return { e, said, quit, play, here, go };
};
describe('the ending', () => {
  it('scene, totals, credits, title: one key each', () => {
    const r = rig(); r.go(1); r.e.key('Enter'); expect(r.e.part).toBe('totals'); expect(r.said).toHaveBeenLastCalledWith(expect.stringMatching(/Kachi, .*Passengers delivered: 6.*since .*from level 35/));
    r.go(1); r.e.click(); expect(r.e.part).toBe('credits'); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('A game by gregolsky')); expect(r.quit).not.toHaveBeenCalled();
    r.go(1); r.e.key('Escape'); expect(r.quit).toHaveBeenCalledOnce();
  });
  it('a stray key does nothing: too early, or not a choosing one', () => {
    const r = rig(); r.e.key('Enter'); r.go(DEAF / 2); r.e.key('Space'); expect(r.e.part).toBe('home'); r.go(3); r.e.key('KeyW'); r.e.key('KeyX'); expect(r.e.part).toBe('home');
    r.e.key('Enter'); r.e.key('Enter'); expect(r.e.part).toBe('totals');
  });
  it('plays through by itself to "The end", then waits', () => {
    const r = rig(); expect(r.e.maps).toEqual([LEVELS.length - 1, expect.any(Number)]); r.go(AWAY + LANDS + 1); expect(r.e.maps).toEqual([0, null]); expect(r.play).toHaveBeenCalledWith('level-clear');
    r.go(3); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining(`The end. ${PRIZE}`)); r.go(60); expect(r.e.part).toBe('home');
  });
  it('stands still while the game does', () => { const r = rig(); const was = r.e.maps; for (let i = 0; i < 1000; i++) r.e.update(0); expect(r.e.maps).toEqual(was); });
  it('a land whose pictures do not come is left out; without home the totals follow', () => {
    const away = rig({ here: map => ({ ready: map === 0, failed: map !== 0, progress: 0 }) }); away.go(6); expect(away.e.maps).toEqual([0, null]);
    const none = rig({ here: () => ({ ready: false, failed: true, progress: 0 }) }); none.go(7); expect(none.e.part).toBe('totals');
    const slow = rig({ here: () => ({ ready: false, failed: false, progress: 0 }) }), next = slow.e.maps![1]; slow.go(5 + WAIT - 0.5); expect(slow.e.maps![1]).toBe(next); slow.go(1); expect(slow.e.maps![1]).not.toBe(next);
    slow.go(4 * WAIT); expect(slow.e.part).toBe('totals');
  });
  it('without motion home shows them landed at once', () => { const r = rig({ still: true }); r.go(AWAY + 1); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('The end')); });
  it('each pilot here hears their own totals', () => {
    const [a, b] = [new CareerStore(memory().of), new CareerStore(memory().of)]; a.add(run({ delivered: 4 }), 0, 1, 1, false); b.add(run({ delivered: 9 }, 1), 1, 1, 1, false);
    const r = rig({ flyers: [{ id: 0, name: 'Kachi', career: a, won: false }, { id: 1, name: 'Piko', career: b, won: false }] }); r.go(1); r.e.key('Enter');
    expect(r.said).toHaveBeenLastCalledWith(expect.stringMatching(/Kachi, .*delivered: 4.*Piko, .*delivered: 9/));
  });
  it('plays the first level\'s music', () => { expect(rig().e.track).toBe(trackOf(LEVELS[0]!)); });
  it('with touch no key is read out', () => { using.touch = true; try { const r = rig(); r.go(1); r.e.click(); r.go(1); r.e.click(); for (const [t] of r.said.mock.calls) expect(spoken(t as string)).not.toContain('Enter'); } finally { using.touch = false; } });
});

const finish = (session: ConstructorParameters<typeof AfterLevel>[0], levels: number, crew?: ConstructorParameters<typeof AfterLevel>[5]) => {
  const careers = [new CareerStore(memory().of), new CareerStore(memory().of)] as const, quit = vi.fn(), open = vi.fn(() => rig({ quit }).e);
  const after = new AfterLevel(session, new PurseStore(memory().of), levels, () => {}, quit, crew, undefined, { careers, open });
  return { after, careers, quit, open, on: () => { after.update(0.1); after.update(COUNT_UP); } };
};
// user, 2027-01-02: a last picture, all four pilots partying in the cave
describe('the party', () => {
  const party = () => ({}) as CanvasImageSource;
  it('comes by itself after the landing, once, and waits; then totals, credits, title', () => {
    const r = rig({ party }); r.go(AWAY + LANDS + 1); expect(r.e.part).toBe('home'); expect(r.play).toHaveBeenCalledWith('level-clear'); r.go(THE_END - LANDS);
    expect(r.e.part).toBe('party'); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining(`${PARTY_WORDS} The end. ${PRIZE}`)); expect(r.said.mock.calls.filter(([t]) => String(t).includes('The end'))).toHaveLength(1);
    r.go(60); for (const part of ['party', 'totals', 'credits']) { expect(r.e.part).toBe(part); expect(r.quit).not.toHaveBeenCalled(); r.e.key('Enter'); r.go(1); } expect(r.quit).toHaveBeenCalledOnce();
  });
  it('is not missed by skipping the flight, nor when home\'s own pictures do not come', () => {
    const r = rig({ party }); r.go(1); r.e.key('Enter'); r.e.key('Enter'); expect(r.e.part).toBe('party');
    const none = rig({ party, here: () => ({ ready: false, failed: true, progress: 0 }) }); none.go(7); expect(none.e.part).toBe('party');
  });
  it('a picture that is late does not come: "The end" stays at home, then the totals', () => {
    let here = false; const r = rig({ party: () => here ? party() : null }); r.go(AWAY + THE_END + 1); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('The end.')); here = true; r.go(5); expect(r.e.part).toBe('home');
    r.e.key('Enter'); expect(r.e.part).toBe('totals');
  });
  it('without motion home is still seen as long as with it', () => { const r = rig({ party, still: true }); r.go(AWAY + THE_END - 1); expect(r.e.part).toBe('home'); r.go(2); expect(r.e.part).toBe('party'); });
  it('without motion nothing in it moves, with it the fire does', () => {
    const drawn = (still: boolean, t: number) => {
      const calls: string[] = [], g = new Proxy({} as Record<string, unknown>, { get: (o, k) => k in o ? o[k as string] : (...a: unknown[]) => { calls.push(`${String(k)} ${a.join()}`); return { addColorStop: () => {} }; }, set: (o, k, v) => { o[k as string] = v; return true; } });
      drawParty(g as unknown as CanvasRenderingContext2D, party(), still ? null : t); return calls;
    };
    expect(drawn(true, 1)).toHaveLength(1); expect(drawn(false, 1)).not.toEqual(drawn(false, 1.5));
  });
  it('words name all four; no flame burns twice running; the four blink each in their own time', () => {
    for (const n of PILOT_NAMES) expect(PARTY_WORDS).toContain(n);
    for (let k = 0; k < 40; k++) { const [a, b] = [k, k + 1].map(i => flameAt((i + 0.5) / FIRE.fps)); expect(a).not.toBe(b); expect(a).toBeLessThanOrEqual(FIRE.n); }
    expect(EYES).toHaveLength(4); expect(new Set(EYES.map(e => e.every)).size).toBe(4);
    for (let i = 0; i < 4; i++) { const shut = Array.from({ length: 600 }, (_, k) => blinks(i, k / 20)).filter(Boolean).length; expect(shut).toBeGreaterThan(5); expect(shut).toBeLessThan(60); }
  });
  it('the file holds the picture and its strip of small ones', () => {
    const b = readFileSync(`public/${PARTY_FILE}`); expect(b.length).toBeLessThan(330_000);
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([960, 540 + FIRE.h]); for (const e of EYES) { expect(e.from).toBeGreaterThanOrEqual(FIRE.n * FIRE.w); expect(e.from + e.w).toBeLessThanOrEqual(960); expect(e.h).toBeLessThanOrEqual(FIRE.h); }
  });
});

describe('from the last level to the ending', () => {
  it('only the last level leads there, and the results come first', () => {
    const s = new HostSession([testLevel(), testLevel()], 'hero-b', T), r = finish(s, 2); s.world.done = true; r.on(); r.after.key('Enter'); expect(r.open).not.toHaveBeenCalled();
    const z = new HostSession([testLevel()], 'hero-b', T), l = finish(z, 1); z.world.done = true; l.on(); l.after.key('Enter'); expect(l.open).toHaveBeenCalledOnce(); expect(l.quit).not.toHaveBeenCalled(); expect(l.after.covers).toBe(true);
    l.after.update(1); l.after.key('Enter'); expect(l.after.ending!.part).toBe('totals');
  });
  it('a failed last level counts nothing and leads nowhere', () => {
    const s = new HostSession([testLevel()], 'hero-b', T), r = finish(s, 1); Object.assign(s.world, { done: true, failing: 1 }); Object.assign(s.world.stats, run(), { drowned: 99 }); s.world.mayLose = 0; r.on(); r.after.key('Enter');
    expect(r.open).not.toHaveBeenCalled(); expect(r.careers[0].get()).toEqual(START);
  });
  it('two pilots here: each their own totals, both win the golden copter', () => {
    const s = new PairSession([testLevel()], ['hero-b', 'heroine-b'], T), r = finish(s, 1, { seats: () => [[0], [1]], names: ['Kachi', 'Fuwari'], purse: new PurseStore(memory().of) });
    pilotStats(s.world.stats, 0).delivered = 3; pilotStats(s.world.stats, 1).delivered = 5; s.world.done = true; r.on(); expect(r.careers.map(c => [c.get().delivered, c.golden])).toEqual([[3, true], [5, true]]);
    r.after.key('Space'); expect(r.open).not.toHaveBeenCalled(); r.after.key('Enter'); expect(r.open).toHaveBeenCalledOnce();
  });
  it('a guest counts a level once, and sees the ending to its end though the host leaves', () => {
    const p = pair([testLevel()]); p.run(3); const guest: GuestSession = p.guest, r = finish(guest, 1); pilotStats(p.host.world.stats, 1).delivered = 2; p.host.world.done = true; p.run(6); r.on();
    expect(r.careers[0].get()).toMatchObject({ delivered: 2, gold: true });
    r.after.key('Enter'); Object.assign(guest, { stranded: true, world: newWorld(testLevel(), ['hero-b'], T) }); expect([r.after.on, r.after.covers]).toEqual([true, true]);
    for (const part of ['totals', 'credits']) { r.after.update(1); r.after.key('Enter'); expect(r.after.ending!.part).toBe(part); } expect(r.quit).not.toHaveBeenCalled(); r.after.update(1); r.after.key('Enter'); expect(r.quit).toHaveBeenCalledOnce();
  });
});

describe('the credits', () => {
  it('name the cast as art/NAMES.md does, nobody left out', () => {
    const names = NAMES.normalize('NFD').replace(/\p{M}/gu, '');
    for (const n of [...Object.values(PASSENGER_NAMES), ...PILOT_NAMES]) expect(names, n).toContain(n);
    expect(Object.keys(PASSENGER_NAMES).sort()).toEqual(Object.values(CAST).flat().sort()); expect(PILOT_SPRITES).toHaveLength(PILOT_NAMES.length);
  });
  it('credit every sound that ships under a licence asking for it', () => {
    const shipped = LICENSES.split('## In the game')[1]!.split('\n').filter(l => l.startsWith('|') && l.includes('CC-BY')); expect(shipped.length).toBeGreaterThan(0);
    for (const row of shipped) { const [, , title, author] = row.split('|').map(x => x.trim()); expect(creditWords()).toContain(title); expect(creditWords()).toContain(author); }
  });
  it('can be written in the game\'s letters', () => { for (const t of [creditWords(), PRIZE, ...Object.values(PASSENGER_NAMES)]) for (const ch of t.toUpperCase()) expect(FONT[ch], ch).toBeDefined(); });
  it('roll page by page and stop at the thanks; without motion they change at once', () => {
    expect(rolled(0, false)).toBe(0); expect(rolled(999, false)).toBe(PAGES.length - 1); expect(rolled(5, false) % 1).not.toBe(0);
    for (let t = 0; t < 60; t += 0.7) expect(rolled(t, true) % 1).toBe(0); expect(rolled(999, true)).toBe(PAGES.length - 1);
  });
});

describe('gold', () => {
  const px = (...c: number[][]) => new Uint8ClampedArray(c.flatMap(p => [...p, 255]));
  it('covers wood, darker staying darker; outlines, bone, plants and the pilots\' red and blue are left alone', () => {
    const wood = px([65, 36, 29], [114, 73, 43], [157, 106, 61], [204, 168, 96]), was = [...wood]; woodToGold(wood);
    const light = [0, 4, 8, 12].map(i => wood[i]! + wood[i + 1]! + wood[i + 2]!); expect(light).toEqual([...light].sort((a, b) => a - b)); expect(new Set(light).size).toBe(4); expect([...wood]).not.toEqual(was);
    const kept = px([20, 12, 10], [219, 30, 30], [30, 96, 219], [244, 237, 214], [68, 116, 51], [157, 145, 151]), before = [...kept]; woodToGold(kept); expect([...kept]).toEqual(before);
  });
  it('pilot 2 stays blue under it', () => { const wing = px([219, 30, 30]); redToBlue(wing); const blue = [...wing]; woodToGold(wing); expect([...wing]).toEqual(blue); });
  const pilot: Screen = { s: 'pilot', mode: 'solo', cursor: 0 }, two: Screen = { s: 'pair', seats: seatsFor([]), at: [0, 2], ready: [false, false], trying: false };
  it('is changed for wood where the pilot is chosen, by each for themselves', () => {
    for (const k of ['up', 'down'] as const) expect(step(pilot, k)).toEqual({ screen: pilot, effect: { t: 'copter', who: 0 } });
    expect(step(two, { by: 'KeyW' }).effect).toEqual({ t: 'copter', who: 0 }); expect(step(two, { by: 'ArrowDown' }).effect).toEqual({ t: 'copter', who: 1 });
  });
  it('nothing of it shows before it is won; then the screen, its hint and a screen reader tell', () => {
    expect(swaps(pilot, [null, null])).toBe(false); expect(say(pilot, [null])).toBe(say(pilot)); expect(hintOf(pilot, '', [null])).not.toContain('copter');
    expect(swaps(pilot, [false])).toBe(true); expect(say(pilot, [false])).toContain('Wooden copter'); expect(say(two, [null, true])).toMatch(/Fuwari.*Golden copter/); expect(hintOf(pilot, '', [true])).toContain('Up/Down: copter');
    for (const sc of [pilot, two]) { const hint = hintOf(sc, '', [true, true]); expect(textWidth(hint, 2)).toBeLessThan(930); expect(boards(sc, '', hint, [true, true])[1]!.y + boards(sc, '', hint, [true, true])[1]!.h).toBeLessThan(490); }
  });
});

// user, 2026-12-27: a page thanking the makers of the free sounds, kept in step with art/sfx/LICENSES.md
describe('the thanks for the sounds', () => {
  it('names everyone whose sound ships, as LICENSES.md spells it, and nobody else; read out too', () => {
    const rows = LICENSES.split('## In the game')[1]!.split('\n').filter(l => /^\| [a-z\d-]+ \|/.test(l)).map(l => l.split('|').map(x => x.trim()));
    const shipped = new Set(rows.filter(r => r[4] !== 'ours').map(r => r[3]!.replace(' (account deleted)', '')));
    expect(shipped.size).toBeGreaterThan(10);
    expect([...shipped].sort()).toEqual([...SOUND_MAKERS].sort());
    for (const who of ['Deathstardude', 'jppi_Stu', 'alanmckinney']) expect(SOUND_MAKERS).toContain(who);
    for (const who of SOUND_MAKERS) { expect(creditWords()).toContain(who); expect(makerRows().join(' · ').split(' · ')).toContain(who); }
  });
  it('fits the screen in the game\'s letters, big enough for a phone', () => {
    const rows = makerRows();
    for (const r of rows) { expect(textWidth(r, 3), r).toBeLessThanOrEqual(880); for (const ch of r.toUpperCase()) expect(FONT[ch], ch).toBeDefined(); }
    expect(160 + rows.length * 36).toBeLessThan(540 - 40); // clear of the hint row
  });
});
