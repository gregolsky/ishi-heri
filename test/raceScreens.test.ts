import { describe, expect, it, vi } from 'vitest';
import { aim } from '../src/app/camera';
import { AfterRace, raceRows, raceTitle } from '../src/app/afterRace';
import { itemRect } from '../src/app/pause';
import { route } from '../src/app/route';
import { nextMark, ordinal, raceTime } from '../src/app/raceHud';
import { parseTimes, TimesStore } from '../src/app/raceTimes';
import { newWorld } from '../src/core/world';
import type { Session } from '../src/net/session';
import { course, T } from './helpers';

const world = (n = 2) => newWorld(course(), ['a', 'b'].slice(0, n), T);
const memory = (text: string | null = null) => { const m = { text }; return { m, store: new TimesStore(() => ({ getItem: () => m.text, setItem: (_: string, v: string) => { m.text = v; } })) }; };

describe('race times', () => {
  it('read as minutes, seconds and hundredths, never rounded up to a time nobody flew', () => {
    expect([0, 9.999, 72.345, 600].map(raceTime)).toEqual(['0:00.00', '0:09.99', '1:12.34', '10:00.00']);
  });
  it('the best is kept per course; a slower one changes nothing', () => {
    const { m, store } = memory();
    expect(store.best('a')).toBeNull();
    expect(store.offer('a', 70)).toBe(true); expect(store.offer('a', 71)).toBe(false); expect(store.offer('b', 80)).toBe(true); expect(store.offer('a', 69.5)).toBe(true);
    expect(new TimesStore(() => ({ getItem: () => m.text, setItem: () => {} })).best('a')).toBe(69.5); expect(store.best('b')).toBe(80);
  });
  it('a broken save or none at all is a fresh start, and bad entries are dropped', () => {
    for (const t of [null, '', '{', '[]', '{"v":2,"best":{"a":1}}', '{"v":1,"best":[5]}', '{"v":1,"best":null}']) expect(parseTimes(t)).toEqual({});
    expect(parseTimes('{"v":1,"best":{"a":70,"b":"x","c":-1,"d":null}}')).toEqual({ a: 70 });
    const refused = new TimesStore(() => { throw new Error('no storage'); });
    expect(refused.offer('a', 70)).toBe(true); expect(refused.best('a')).toBe(70);
  });
  it('bug: where the save can be read but not written, a new best was announced and lost', () => {
    const m = { text: '{"v":1,"best":{"a":80,"b":50}}' }, store = new TimesStore(() => ({ getItem: () => m.text, setItem: () => { throw new Error('full'); } }));
    expect(store.offer('a', 70)).toBe(true); expect([store.best('a'), store.best('b')]).toEqual([70, 50]); expect(store.offer('a', 75)).toBe(false);
    m.text = '{"v":1,"best":{"a":60}}'; expect(store.best('a')).toBe(60); // another tab wrote
  });
});

describe('race hud', () => {
  it('places', () => expect([1, 2, 3, 4].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th']));
  it('the next gate out of view is pointed at from the edge it lies beyond; in view, nothing', () => {
    const w = world(), c = w.copters[0]!, view = { x: 0, y: 200, w: 960, h: 540 };
    c.passed = 0; expect(nextMark(w, c, view)).toBeNull();
    c.passed = 1; expect(nextMark(w, c, view)).toMatchObject({ dir: 1 });
    expect(nextMark(w, c, { ...view, x: 2500 })).toMatchObject({ dir: -1 });
    c.passed = 9; expect(nextMark(w, c, { ...view, x: 2500 })).toBeNull();
  });
  it('the camera looks ahead along the leg', () => {
    const w = world(), c = w.copters[0]!;
    c.passed = 1; let v = 0; for (let i = 0; i < 300; i++) v = aim(v, w, c); expect(v).toBeGreaterThan(150);
    c.passed = 3; const next = aim(v, w, c); expect(next).toBeLessThan(v); expect(v - next).toBeLessThan(25); // swings over, does not jump
    for (let i = 0; i < 300; i++) v = aim(v, w, c); expect(v).toBeLessThan(-150);
  });
});

describe('after a race', () => {
  const session = (n = 2) => { const w = world(n); return { world: w, ownId: 0, levelIndex: 0, stranded: false, solo: n < 2, get ownTime() { return w.copters[0]!.finish; }, ready: vi.fn() } as unknown as Session & { ready: ReturnType<typeof vi.fn> }; };
  const setup = (n = 2, saved: string | null = null) => { const s = session(n), { store } = memory(saved), say = vi.fn(), quit = vi.fn(); return { s, store, say, quit, after: new AfterRace(s, store, 'course', say, quit) }; };
  it('lists everyone in order with time and crashes; who did not finish says so', () => {
    const w = world(); Object.assign(w.copters[1]!, { passed: 9, finish: 70, crashes: 2 }); w.copters[0]!.passed = 5;
    expect(raceRows(w, 0)).toEqual([{ place: '1st', who: 'Friend', time: '1:10.00', crashes: 2, own: false }, { place: '2nd', who: 'You', time: 'not finished', crashes: 0, own: true }]);
  });
  it('the best time is kept as soon as the pilot finishes, not only when the race is over', () => {
    const { s, after, store } = setup(); Object.assign(s.world.copters[0]!, { passed: 9, finish: 71 });
    after.update(0.1); expect(store.best('course')).toBe(71); expect(after.on).toBe(false);
  });
  it('only the time the pilot flew is kept, once a race; the next race is a new chance', () => {
    const { s, after, store } = setup(), offer = vi.spyOn(store, 'offer'); let own = 0; Object.defineProperty(s, 'ownTime', { get: () => own });
    s.world.copters[0]!.finish = 5; s.world.done = true; after.update(0.1); expect(store.best('course')).toBeNull(); // bug: the host said so
    own = 71; after.update(0.1); after.update(0.1); expect(store.best('course')).toBe(71); expect(offer).toHaveBeenCalledTimes(1);
    Object.assign(s, { world: world() }); own = 70; after.update(0.1); expect(store.best('course')).toBe(70); expect(offer).toHaveBeenCalledTimes(2);
  });
  it('moving waits as long as choosing', () => {
    const { s, after, say } = setup(); s.world.done = true; after.update(0.4); say.mockClear(); after.key('ArrowUp'); after.key('KeyS'); expect(say).not.toHaveBeenCalled();
    after.update(0.4); after.key('ArrowUp'); expect(say).not.toHaveBeenCalled(); // tapping on starts the wait again
    after.update(0.5); after.key('ArrowUp'); expect(say).toHaveBeenLastCalledWith(expect.stringMatching(/^Leave/));
  });
  it('bug: the panel was painted letter by letter every frame; now only when it changes', () => {
    let rects = 0; const ctx = new Proxy({}, { get: (_, k) => k === 'fillRect' ? () => { rects++; } : () => {}, set: () => true }), g = ctx as never;
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const { s, after } = setup(); Object.assign(s.world.copters[0]!, { passed: 9, finish: 70 }); s.world.done = true; after.update(1);
    const painted = () => { const was = rects; after.draw(g); return rects - was; };
    expect(painted()).toBeGreaterThan(100); expect(painted()).toBe(0); after.update(1); expect(painted()).toBe(0);
    after.key('ArrowDown'); expect(painted()).toBeGreaterThan(0); expect(painted()).toBe(0);
    after.key('Enter'); expect(painted()).toBeGreaterThan(0); // Leave? Enter again
    after.key('ArrowUp'); after.key('Enter'); expect(painted()).toBeGreaterThan(0); expect(painted()).toBe(0); after.key('Escape'); expect(painted()).toBeGreaterThan(0); // waiting for the other pilot
    (s as { stranded: boolean }).stranded = true; expect(painted()).toBeGreaterThan(0);
    s.world.copters[1]!.crashes = 3; expect(painted()).toBeGreaterThan(0); expect(painted()).toBe(0);
    vi.unstubAllGlobals();
  });
  it('Enter asks for a rematch once, after a moment in which a held stone key counts for nothing', () => {
    const { s, after, say } = setup(); s.world.copters[0]!.finish = 70; s.world.done = true;
    after.update(0.1); after.key('Enter'); expect(s.ready).not.toHaveBeenCalled();
    expect(say.mock.calls.at(-1)![0]).toMatch(/1st.*1:10\.00/);
    after.update(1); after.key('Enter'); after.key('Enter'); expect(s.ready).toHaveBeenCalledTimes(1);
  });
  it('Leave asks once more, by key or mouse, and moving off it takes the question back; Enter once the host is gone goes at once', () => {
    const a = setup(), enter = () => a.after.key('Enter'); a.s.world.done = true; a.after.update(1); a.after.key('ArrowDown'); enter(); expect(a.quit).not.toHaveBeenCalled(); expect(a.say.mock.calls.at(-1)![0]).toMatch(/^Leave\?.*Enter/);
    a.after.key('ArrowUp'); a.after.key('ArrowDown'); enter(); expect(a.quit).not.toHaveBeenCalled(); enter(); expect(a.quit).toHaveBeenCalledTimes(1); expect(a.s.ready).not.toHaveBeenCalled();
    const m = setup(), r = itemRect('Leave', 1), click = () => m.after.click(r.x + 5, r.y + 5); m.s.world.done = true; m.after.update(1); click(); expect(m.quit).not.toHaveBeenCalled(); click(); expect(m.quit).toHaveBeenCalledTimes(1);
    const b = setup(); b.s.world.done = true; b.after.update(1); (b.s as { stranded: boolean }).stranded = true; b.after.key('Enter'); expect(b.quit).toHaveBeenCalled();
  });
  it('equal times are a draw on both screens', () => {
    for (const me of [0, 1]) {
      const a = setup(); Object.assign(a.s, { ownId: me }); for (const c of a.s.world.copters) Object.assign(c, { passed: 9, finish: 70 }); a.s.world.done = true;
      expect(raceRows(a.s.world, me).map(r => r.place)).toEqual(['1st', '1st']); expect(raceTitle(raceRows(a.s.world, me))).toBe('Draw');
      a.after.update(1); expect(a.say.mock.calls.at(-1)![0]).toMatch(/^Draw\./);
    }
    const row = (own: boolean, place = '1st') => ({ place, who: '', time: '', crashes: 0, own });
    expect([[row(true)], [row(true), row(false, '2nd')], [row(false), row(true, '2nd')]].map(r => raceTitle(r))).toEqual(['Finished!', 'You win!', 'Race over']);
  });
  it('says "New best" only for a new best', () => {
    for (const [saved, text] of [[null, 'New best: 1:10.00'], ['{"v":1,"best":{"course":60}}', 'Best here: 1:00.00'], ['{"v":1,"best":{"course":71}}', 'New best: 1:10.00']] as const) {
      const { s, after, say } = setup(1, saved); Object.assign(s.world.copters[0]!, { passed: 9, finish: 70 }); s.world.done = true;
      after.update(0.1); expect(say.mock.calls.at(-1)![0]).toContain(text);
    }
  });
  it('Esc goes to Leave, and asks once more while waiting for the other pilot; nothing in the first moment, nor for a key held on', () => {
    const a = setup(); a.s.world.done = true; a.after.update(0.1); a.after.key('Escape'); a.after.key('Enter'); expect(a.say).toHaveBeenCalledTimes(1);
    a.after.update(1); a.after.key('Escape'); a.after.key('Escape'); expect(a.quit).not.toHaveBeenCalled(); expect(a.say.mock.calls.at(-1)![0]).toMatch(/^Leave, 2 of 2/); expect(a.s.ready).not.toHaveBeenCalled();
    a.after.key('Enter'); a.after.key('Enter'); expect(a.quit).toHaveBeenCalledTimes(1);
    const b = setup(); b.s.world.done = true; b.after.update(1); b.after.key('Enter'); expect(b.s.ready).toHaveBeenCalled(); b.after.key('Escape'); expect(b.quit).not.toHaveBeenCalled(); expect(b.say.mock.calls.at(-1)![0]).toMatch(/^Leave\?.*Escape/); b.after.key('Escape'); expect(b.quit).toHaveBeenCalledTimes(1);
    const c = setup(); c.s.world.done = true; c.after.update(1); c.after.key('Enter'); c.after.key('Escape'); Object.assign(c.s, { world: world() }); c.s.world.done = true; c.after.update(1); // asked, but the rematch came first
    c.after.key('Enter'); c.after.key('Escape'); expect(c.quit).not.toHaveBeenCalled();
    for (const code of ['Enter', 'Escape']) expect(route({ code, repeat: true, ctrlKey: false, metaKey: false } as never, { pause: false, after: true, intro: false, stranded: false }).go).toBeNull(); // main.ts asks it before this screen
  });
});
