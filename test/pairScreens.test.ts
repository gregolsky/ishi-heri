import { describe, expect, it, vi } from 'vitest';
import { AfterLevel, DEAF } from '../src/app/afterLevel';
import { AfterRace, raceRows, raceTitle } from '../src/app/afterRace';
import { pairBoxes } from '../src/app/debugRender';
import { CONTROLS, describe as say, hitItem, itemRects, PILOT_NAMES, PILOTS, RACE_ITEMS, step, TITLE_ITEMS, type Action, type Screen } from '../src/app/menu';
import { FAILED_ITEMS } from '../src/app/failed';
import { NEXT_TILE } from '../src/app/workshop';
import { textWidth } from '../src/app/pixelFont';
import { PurseStore } from '../src/app/purse';
import { TimesStore } from '../src/app/raceTimes';
import { COUNT_UP } from '../src/app/results';
import { asked, caps, missing, MOUSE, seatsFor, stepShared, takeSeat, whoPressed, withoutPads, type Seats } from '../src/app/seats';
import { newWorld } from '../src/core/world';
import { testLevel } from '../src/core/level';
import { pilotStats } from '../src/core/stats';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { PairSession } from '../src/net/session';
import { course, T } from './helpers';

const press = (sc: Screen, ...codes: string[]) => codes.reduce<ReturnType<typeof step>>((r, by) => step(r.screen, { by }), { screen: sc });
const title: Screen = { s: 'title', cursor: TITLE_ITEMS.findIndex(i => i.go === 'pair') };
const start = step(title, 'ok').screen, pick = step(start, 'ok').screen;

describe('seats', () => {
  it('the keyboard is shared until a pad is pressed; then the pad flies pilot 2 and the keyboard is pilot 1\'s; two pads fly one each', () => {
    expect([seatsFor([]), seatsFor([3]), seatsFor([3, 2])]).toEqual([[[0], [1]], [[0, 1], [3]], [[2], [3]]]);
    const one = takeSeat([[0], [1]], 'Pad0Drop'); expect(one).toEqual([[0, 1], [2]]);
    expect(takeSeat(one, 'Pad0Up')).toBe(one); expect(takeSeat(one, 'KeyW')).toBe(one); expect(takeSeat(one, 'Pad1Up')).toEqual([[2], [3]]);
  });
  it('a lost pad gives its keys back to the keyboard', () => {
    const s: Seats = [[2], [3]]; expect(withoutPads(s, () => true)).toBe(s); expect(withoutPads(s, i => i === 1)).toEqual([[0, 1], [3]]); expect(withoutPads(s, () => false)).toEqual([[0], [1]]);
  });
  it('knows whose key it is', () => expect(['KeyW', 'Space', 'Enter', 'NumpadEnter', 'Escape', 'KeyX', 'Pad0Menu'].map(c => whoPressed([[0], [1]], c))).toEqual([0, 0, 1, 1, -1, -1, -1]));
  it('names each pilot\'s keys', () => {
    expect(caps([0]).map(c => c.label)).toEqual(['W', 'A', 'D', 'S', 'Space', 'Shift']); expect(caps([1]).map(c => c.label)).toEqual(['Up', 'Left', 'Right', 'Down', 'Enter', 'Shift']);
    expect(caps([0, 1])[0]).toEqual({ label: 'Pedal', codes: ['KeyW', 'ArrowUp'] }); expect(caps([2])[4]).toEqual({ label: 'Stone', codes: ['Pad0Drop'] });
    expect(CONTROLS).toHaveLength(6);
  });
});

describe('what two have to agree on', () => {
  const s = { cursor: 1, by: null };
  it('one alone only asks, however often; the other agrees', () => {
    const a = stepShared(s, 3, 'ok', 0); expect(a).toEqual({ cursor: 1, by: 0 }); expect(stepShared(a, 3, 'ok', 0).pick).toBeUndefined(); expect(stepShared(a, 3, 'ok', 1).pick).toBe(1);
    expect(stepShared(s, 3, 'ok', -1)).toBe(s);
  });
  it('moving on withdraws the question; an item for one is chosen at once', () => { expect(stepShared({ cursor: 1, by: 0 }, 3, 'down', 1)).toEqual({ cursor: 2, by: null }); expect(stepShared({ cursor: 0, by: null }, 3, 'ok', 1, 0).pick).toBe(0); });
  it('the mouse asks and a key agrees', () => { const a = stepShared(s, 3, 'ok', MOUSE); expect(stepShared(a, 3, 'ok', MOUSE).pick).toBeUndefined(); expect(stepShared(a, 3, 'ok', 0).pick).toBe(1); });
  it('says who is missing', () => { expect(missing(0, [[0], [1]])).toBe('Pilot 2: Enter'); expect(asked(['Continue', 'Restart level'], { cursor: 1, by: 1 }, [[0], [1]])).toEqual(['Continue', 'Restart? Pilot 1: Space']); });
});

describe('two players, one computer: the menu', () => {
  it('is in the title and the race menu', () => {
    expect(TITLE_ITEMS[title.cursor]!.label).toBe('Two players, one computer'); expect(pick).toMatchObject({ s: 'pair', at: [0, 2], trying: false });
    const race = step({ s: 'race', course: 3, cursor: RACE_ITEMS.findIndex(i => i.go === 'pair') }, 'ok').screen; expect(race).toMatchObject({ s: 'pair', course: 3 });
    expect(step(race, { by: 'Escape' }).screen).toEqual({ s: 'race', course: 3, cursor: 2 }); expect(step(pick, { by: 'Escape' }).screen).toEqual(start);
  });
  it('both choose at once, never the same pilot', () => {
    let sc = pick; const all = ['KeyD', 'ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD', 'KeyD', 'ArrowLeft', 'ArrowLeft'];
    for (const by of [...all, ...all, ...all]) { sc = step(sc, { by }).screen; if (sc.s !== 'pair') throw new Error(); expect(sc.at[0]).not.toBe(sc.at[1]); }
    expect(press(pick, 'KeyD', 'KeyD').screen).toMatchObject({ at: [3, 2] }); // over the other's
  });
  it('a chosen pilot stays; when both have chosen, the keys are tried, and both stones start the game', () => {
    const one = press(pick, 'Space', 'KeyD'); expect(one.screen).toMatchObject({ at: [0, 2], ready: [true, false] });
    const both = press(one.screen, 'Enter'); expect(both.screen).toMatchObject({ trying: true, ready: [false, false] }); expect(both.effect).toBeUndefined();
    const half = press(both.screen, 'KeyW', 'KeyD', 'ArrowUp', 'Space', 'Space'); expect(half.effect).toBeUndefined();
    expect(press(half.screen, 'Enter').effect).toEqual({ t: 'pair', pilots: [PILOTS[0], PILOTS[2]], seats: [[0], [1]], level: 0, fresh: true });
    expect(press(half.screen, 'Escape').screen).toMatchObject({ s: 'pair', trying: false, ready: [false, false], at: [0, 2] });
  });
  it('a pad takes pilot 2 with its first press, which chooses nothing yet', () => {
    const p = press(press(pick, 'Enter').screen, 'Pad0Drop'); expect(p.screen).toMatchObject({ seats: [[0, 1], [2]], ready: [false, false], at: [0, 2] });
    expect(press(p.screen, 'Pad0Drop', 'Enter', 'Enter', 'Pad0Drop').effect).toMatchObject({ seats: [[0, 1], [2]] });
  });
  it('a click does nothing there, and a screen reader hears who has what', () => { expect(hitItem(pick, 480, 300)).toBeNull(); expect(say(pick)).toContain('Pilot 1, Kachi'); });
  it('title and race items do not overlap and stay above the hint', () => {
    for (const sc of [title, { s: 'race', course: 0, cursor: 0 } as Screen]) { const r = itemRects(sc); r.slice(1).forEach((b, i) => expect(b.y).toBeGreaterThanOrEqual(r[i]!.y + r[i]!.h)); expect(r.at(-1)!.y + r.at(-1)!.h).toBeLessThan(490); }
  });
  it('every key works the title as before', () => { for (const a of ['up', 'down', 'ok'] as Action[]) expect(step(title, a).screen).not.toBe(title); });
});

const rig = (levels = 3) => {
  const s = new PairSession(Array.from({ length: levels }, (_, i) => testLevel({ name: `L${i}` })), ['hero-b', 'heroine-b'], T), box = new Map<string, string>();
  const store = (key: string) => new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }), key);
  const a = store('a'), b = store('b'), said = vi.fn(), quit = vi.fn(), after = new AfterLevel(s, a, levels, said, quit, { seats: () => [[0], [1]], names: ['Kachi', 'Fuwari'], purse: b });
  const clear = (earned = [30, 50]) => { earned.forEach((n, id) => { pilotStats(s.world.stats, id).nuggets = n; }); s.world.done = true; after.update(0); after.update(COUNT_UP + 0.1); };
  const keys = (...codes: string[]) => codes.forEach(c => after.key(c));
  return { s, a, b, after, said, quit, clear, keys };
};

describe('after a level, for two', () => {
  it('pays each into their own purse, once', () => { const r = rig(); r.clear([4, 6]); r.after.update(1); expect([r.a.get().nuggets, r.b.get().nuggets]).toEqual([4, 6]); });
  it('goes to the workshop once both have pressed their own stone', () => {
    const r = rig(); r.clear(); r.keys('Space', 'Space'); r.keys('KeyX'); expect(r.said).not.toHaveBeenLastCalledWith(expect.stringContaining('Workshop'));
    r.keys('Enter'); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('Kachi: Workshop'));
  });
  it('leaves only if both want to', () => {
    const r = rig(); r.clear(); r.keys('Escape', 'Space', 'Space'); expect(r.quit).not.toHaveBeenCalled(); r.keys('Escape', 'Escape', 'Space'); expect(r.quit).not.toHaveBeenCalled(); r.keys('Enter'); expect(r.quit).toHaveBeenCalledOnce();
  });
  it('the workshop by turns: left pilot first, each with their own keys and purse, then the next level', () => {
    const r = rig(); r.a.set({ nuggets: 500, gear: {} }); r.b.set({ nuggets: 900, gear: {} }); r.clear([0, 0]); r.keys('Space', 'Enter');
    r.keys('Space'); expect(r.a.get().nuggets).toBe(500); // half a second deaf
    r.after.update(DEAF); r.keys('Enter'); expect([r.a.get().nuggets, r.b.get().nuggets]).toEqual([500, 900]);
    r.keys('Space'); expect(r.a.get().nuggets).toBeLessThan(500); expect(r.b.get().nuggets).toBe(900);
    r.keys('Escape', 'Space'); expect(r.s.levelIndex).toBe(0); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('Fuwari: Workshop'));
    r.keys('Enter'); expect(r.b.get().nuggets).toBe(900); r.after.update(DEAF); r.keys('Space'); expect(r.b.get().nuggets).toBe(900);
    r.keys('Enter'); expect(r.b.get().nuggets).toBeLessThan(900); r.keys('Escape', 'Enter');
    expect(r.s.levelIndex).toBe(1); expect([Object.keys(r.s.world.gear[0]!), Object.keys(r.s.world.gear[1]!)]).toEqual([[expect.any(String)], [expect.any(String)]]);
  });
  it('the workshop opens for each on what their own purse can buy', () => {
    const r = rig(); r.b.set({ nuggets: 30, gear: {} }); r.clear([0, 0]); r.keys('Space', 'Enter'); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('Next level.'));
    r.after.update(DEAF); r.keys('Space'); expect(r.said).toHaveBeenLastCalledWith(expect.stringMatching(/Fuwari: Workshop.*Reed snorkels/));
  });
  it('a failed level: both try again, or both leave', () => {
    const fail = () => { const r = rig(); r.s.world.done = true; r.s.world.failing = 1; r.s.world.stats.drowned = 99; r.s.world.mayLose = 0; r.after.update(0); return r; };
    const r = fail(), w = r.s.world; r.keys('Space', 'Enter'); expect(r.s.world).toBe(w); r.after.update(DEAF); r.keys('Space', 'Space'); expect(r.s.world).toBe(w); r.keys('Enter'); expect(r.s.world).not.toBe(w); expect(r.s.levelIndex).toBe(0);
    const q = fail(); q.after.update(DEAF); q.keys('ArrowDown', 'Enter'); expect(q.quit).not.toHaveBeenCalled(); q.keys('Space'); expect(q.quit).toHaveBeenCalledOnce();
  });
  it('either pilot tapping on keeps the failed screen and the race results still, at most 2 s', () => {
    const r = rig(); r.s.world.done = true; r.s.world.failing = 1; r.s.world.stats.drowned = 99; r.s.world.mayLose = 0; r.after.update(0); const first = r.said.mock.lastCall;
    for (let i = 0; i < 6; i++) { r.after.update(0.3); r.keys(i % 2 ? 'ArrowUp' : 'KeyD'); expect(r.said.mock.lastCall).toEqual(first); }
    r.after.update(0.3); r.keys('KeyW'); expect(r.said).toHaveBeenLastCalledWith(expect.stringContaining('Leave'));
    const s = new PairSession([course()], ['hero-b', 'heroine-b'], T), say = vi.fn(), a = new AfterRace(s, new TimesStore(() => ({ getItem: () => null, setItem: () => {} })), 'c', say, () => {}, { seats: () => [[0], [1]], names: ['Kachi', 'Fuwari'] });
    s.world.done = true; a.update(0); say.mockClear(); for (let i = 0; i < 6; i++) { a.update(0.3); a.key(i % 2 ? 'ArrowUp' : 'KeyD'); } expect(say).not.toHaveBeenCalled();
    a.update(0.3); a.key('KeyW'); expect(say).toHaveBeenLastCalledWith(expect.stringContaining('Leave'));
  });
  it('the last level ends the game when both have seen it', () => { const r = rig(1); r.clear(); r.keys('Space'); expect(r.quit).not.toHaveBeenCalled(); r.keys('Enter'); expect(r.quit).toHaveBeenCalledOnce(); });
});

describe('after a race, for two', () => {
  const names = ['Kachi', 'Fuwari'] as const;
  const race = (a: number, b: number, late?: Record<number, number>) => {
    const s = new PairSession([course()], ['hero-b', 'heroine-b'], T); s.skipIntro(); const [p, q] = s.world.copters; p!.finish = a; q!.finish = b; if (late) s.world.late = late;
    const m = { text: null as string | null }, times = new TimesStore(() => ({ getItem: () => m.text, setItem: (_, t) => { m.text = t; } })), quit = vi.fn();
    const after = new AfterRace(s, times, 'c', () => {}, quit, { seats: () => [[0], [1]], names }); s.world.done = true; after.update(0); after.update(DEAF); return { s, times, quit, after };
  };
  it('names both, says who won and which seconds were added', () => {
    const w = newWorld(course(), ['a', 'b'], T); w.copters[0]!.finish = 80; w.copters[1]!.finish = 70; w.late = { 0: 4.5 };
    const rows = raceRows(w, 0, names); expect(rows.map(r => [r.who, r.time])).toEqual([['2 Fuwari', '1:10.00'], ['1 Kachi', '1:20.00 (+4.5 s)']]); expect(raceTitle(rows, names)).toBe('Fuwari wins!');
    w.copters[1]!.finish = 80; expect(raceTitle(raceRows(w, 0, names), names)).toBe('Draw');
  });
  it('the better time is the best here, but none with added seconds', () => { expect(race(80, 70).times.best('c')).toBe(70); expect(race(80, 70, { 1: 3 }).times.best('c')).toBe(80); expect(race(0, 70, { 1: 3 }).times.best('c')).toBeNull(); });
  it('races again, or leaves, when both agree', () => {
    const r = race(80, 70), w = r.s.world; r.after.key('Enter'); r.after.key('Enter'); expect(r.s.world).toBe(w); r.after.key('Space'); expect(r.s.world).not.toBe(w);
    const q = race(80, 70); q.after.key('Escape'); q.after.key('Space'); expect(q.quit).not.toHaveBeenCalled(); q.after.key('Enter'); expect(q.quit).toHaveBeenCalledOnce();
  });
});

describe('the display for two', () => {
  it('keeps to the top, and its parts do not touch, in every level and race', () => {
    for (const lv of [...LEVELS, ...RACES]) {
      const w = newWorld(lv, ['hero-b', 'heroine-b'], T), b = pairBoxes(w);
      expect(b.length).toBeGreaterThanOrEqual(4);
      for (const r of b) { expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.w).toBeLessThanOrEqual(960); expect(r.y + r.h, lv.name).toBeLessThanOrEqual(144); }
      b.forEach((r, i) => b.slice(i + 1).forEach(q => expect(r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h, `${lv.name} ${JSON.stringify([r, q])}`).toBe(false)));
    }
  });
  it('the caps of any two seats fit side by side', () => { for (const s of [[0], [1], [0, 1], [2]]) expect(caps(s).reduce((n, c) => n + textWidth(c.label, 2) + 18, 0), String(s)).toBeLessThan(470); });
});

describe('two players: the longest names and numbers fit', () => {
  const longest = [...PILOT_NAMES].sort((p, q) => q.length - p.length)[0]!, w2 = (text: string) => textWidth(text, 2);
  const agreed = (items: readonly string[]) => items.flatMap((_, cursor) => [0, 1, MOUSE].map(by => asked(items, { cursor, by }, [[0], [1]])[cursor]!));
  it('bug: added seconds ran into the crashes in the race results; an unfinished race has no time to add them to', () => {
    const w = newWorld(course(), ['a', 'b'], T); w.copters[0]!.finish = 754.32; w.late = { 0: 108, 1: 108 };
    const rows = raceRows(w, 0, [longest, longest]); expect(rows.map(r => r.time)).toEqual(['12:34.32 (+108 s)', 'not finished']);
    for (const r of rows) { expect(280 + w2(r.who)).toBeLessThan(420); expect(420 + w2(r.time)).toBeLessThan(750 - w2('12 crashes')); }
    expect(textWidth(raceTitle(rows, [longest, longest]), 5)).toBeLessThan(592);
  });
  it('questions to both fit their cards, highlight and all', () => {
    for (const l of [...agreed(FAILED_ITEMS), ...agreed(['Race again', 'Leave'])]) expect(textWidth(l, 3) + 96, l).toBeLessThan(592);
  });
  it('columns, workshop and pilot screen', () => {
    expect(w2(longest)).toBeLessThan(80); expect(58 + textWidth(`Workshop: ${longest}`, 4)).toBeLessThan(780); expect(16 + w2(`Next: ${longest}`)).toBeLessThan(NEXT_TILE.w - 40);
    expect(w2(`2 ${longest}: Enter when ready`)).toBeLessThan(460); for (const s of ['Space and Enter: to the workshop   Esc: leave', 'A time with added seconds is no best time']) expect(w2(s)).toBeLessThan(592);
    for (const lv of [...LEVELS, ...RACES]) { expect(w2(lv.name)).toBeLessThan(592); expect(textWidth(lv.name, 6), lv.name).toBeLessThan(960); }
  });
  it('the line under the map keeps clear at its longest too', () => {
    for (const lv of LEVELS) { const w = newWorld(lv, ['hero-b', 'heroine-b'], T); w.mayLose = -1; const b = pairBoxes(w), t = b.at(-1)!; for (const r of b.slice(0, -1)) expect(r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h, lv.name).toBe(false); }
  });
});
