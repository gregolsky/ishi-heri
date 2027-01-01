import { describe, expect, it } from 'vitest';
import { describe as say, itemLabels, itemSubs, PILOTS, startItems, step, TITLE, titleFor, titleItems, TITLE_ITEMS, type Action, type Resume, type Screen } from '../src/app/menu';
import { Progress, PROGRESS_KEY } from '../src/app/progress';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';

// user, 2026-12-27: "we want to save last played level" and "allow to continue from main menu"
const box = (text: string | null = null) => { let t = text; return { storage: () => ({ getItem: () => t, setItem: (_: string, v: string) => { t = v; } }) }; };
const LAST = LEVELS.length - 1;

describe('the last level played', () => {
  it('starting a level saves it, with the pilot; clearing one makes the next the last; the furthest never goes down', () => {
    const b = box(), p = new Progress(b.storage);
    expect([p.last, p.reached, p.pilot]).toEqual([null, 0, PILOTS[0]]);
    p.played(0, 'heroine-c'); expect([p.last, p.pilot]).toEqual([0, 'heroine-c']);
    p.cleared(0); p.cleared(1); p.cleared(2); expect([p.last, p.reached]).toEqual([3, 3]);
    p.played(1); expect([p.last, p.reached, p.pilot]).toEqual([1, 3, 'heroine-c']); // a replay; two pilots save no pilot
    p.cleared(1); expect([p.last, p.reached]).toEqual([2, 3]);
    expect(new Progress(b.storage).last).toBe(2); // the browser closed
    p.cleared(LAST); expect([p.last, p.reached]).toEqual([LAST, LAST]);
  });
  it('an older save without it continues at the furthest; nothing saved, nothing to continue', () => {
    expect(new Progress(box('{"v":1,"reached":7}').storage).last).toBe(7);
    expect(new Progress(box('{"v":1,"reached":0}').storage).last).toBeNull();
  });
  it('what is saved is checked: whole levels in range, a pilot the game has; anything else is ignored', () => {
    for (const last of ['"3"', '-1', '2.5', '1e999', 'null', '[]']) expect(new Progress(box(`{"v":1,"reached":5,"last":${last}}`).storage).last, last).toBe(5);
    expect(new Progress(box('{"v":1,"last":999}').storage).last).toBe(LAST);
    for (const pilot of ['"nobody"', '7', 'null', '"__proto__"']) expect(new Progress(box(`{"v":1,"last":2,"pilot":${pilot}}`).storage).pilot, pilot).toBe(PILOTS[0]);
    const p = new Progress(box().storage); p.played(2, 'nobody'); expect(p.pilot).toBe(PILOTS[0]);
  });
  it('a refused or full store is no crash: it lasts until the page closes', () => {
    const refused = new Progress(() => { throw new Error('refused'); }); refused.played(4, 'hero-c'); expect([refused.last, refused.pilot]).toEqual([4, 'hero-c']);
    const full = new Progress(() => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } })); full.cleared(2); expect([full.last, full.reached]).toEqual([3, 3]);
  });
});

// 2026-12-31: seven cave levels came in before the volcano, so every volcano level's index went up by seven
describe('a save from before the caves', () => {
  /** The 35 levels as they stood then. */
  const OLD = LEVEL_FILES.filter(f => !/\/24[c-i]-/.test(f)), nameOld = (i: number) => LEVELS[LEVEL_FILES.indexOf(OLD[i]!)]!.name;
  const OLD_KEY = 'ugh2.progress', text = (save: object) => JSON.stringify({ v: 1, ...save });
  /** Storage with the old key, the new one, or both. */
  const open = (old: object | null, now?: string) => {
    const m = new Map<string, string>(); if (old) m.set(OLD_KEY, text(old)); if (now !== undefined) m.set(PROGRESS_KEY, now);
    const storage = () => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } });
    return { m, storage, p: new Progress(storage), again: () => { const q = new Progress(storage); return [q.reached, q.last]; } };
  };
  it('every level is still the same one by name, the last played and the furthest, played alone or by two', () => {
    expect(OLD).toHaveLength(35);
    OLD.forEach((_, i) => {
      if (i === 28) return; // the next test
      const { p } = open({ reached: i, last: i, pilot: 'hero-c', two: true, pair: ['hero-c', 'heroine-b'] });
      expect([LEVELS[p.reached]!.name, LEVELS[p.last!]!.name, p.two, p.pair, p.pilot], OLD[i]).toEqual([nameOld(i), nameOld(i), true, ['hero-c', 'heroine-b'], 'hero-c']);
      if (i) expect(LEVELS[open({ reached: i }).p.last!]!.name).toBe(nameOld(i)); // older still: no last level
    });
  });
  it('who had only just cleared the winter gets the caves next, not Rush Hour', () => {
    for (const save of [{ reached: 28, last: 28 }, { reached: 28 }]) expect(open(save).again(), JSON.stringify(save)).toEqual([28, 28]);
    expect(LEVELS[28]!.name).toBe('Glow Cave');
    expect(open({ reached: 28, last: 3 }).again()).toEqual([28, 3]);
    expect(LEVELS[open({ reached: 29, last: 28 }).p.last!]!.name).toBe('Rush Hour'); // been past it: a replay
  });
  it('the furthest and the last move each by itself: a replay of the plains stays there', () => {
    expect(open({ reached: 30, last: 2 }).again()).toEqual([37, 2]);
  });
  it('once only, and the old key is never written', () => {
    const { m, p, again } = open({ reached: 30, last: 29 }), was = m.get(OLD_KEY);
    expect([again(), again()]).toEqual([[37, 36], [37, 36]]);
    p.played(36, 'hero-b'); for (let i = 0; i < 3; i++) { expect(again()).toEqual([37, 36]); p.played(p.last!); }
    expect(m.get(OLD_KEY)).toBe(was);
  });
  it('an old build still open, writing after the new one, moves nothing', () => {
    const { m, p, again } = open({ reached: 30, last: 29 }); p.played(36);
    for (const old of [{ reached: 37, last: 36 }, { reached: 5, last: 5 }]) { m.set(OLD_KEY, text(old)); expect([again(), [p.reached, p.last]]).toEqual([[37, 36], [37, 36]]); }
  });
  it('with both keys the new one counts; a broken new one falls back to the old, and two broken ones start afresh', () => {
    expect(open({ reached: 33, last: 31 }, text({ reached: 29, last: 28 })).again()).toEqual([29, 28]);
    for (const bad of ['', '{', 'null', '7', '{"v":2,"reached":3}']) { expect(open({ reached: 30, last: 29 }, bad).again(), bad).toEqual([37, 36]); expect(open(null, bad).again(), bad).toEqual([0, null]); }
  });
  it('one the caves\' first builds wrote under the old key (`caves`) is not moved', () => expect(open({ reached: 30, last: 29, caves: true }).again()).toEqual([30, 29]));
  it('a save of this version means what it says: in the caves and past them', () => {
    const { p, again } = open(null); p.cleared(27); expect(again()).toEqual([28, 28]); expect(LEVELS[28]!.biome).toBe('caves');
    p.cleared(34); expect(again()).toEqual([35, 35]); expect(LEVELS[35]!.name).toBe('Rush Hour');
  });
  it('who had finished the game still has: the last level is the furthest, and the caves can be played without losing it', () => {
    const { p, again } = open({ reached: 34, last: 34 }); expect(again()).toEqual([LAST, LAST]);
    p.played(28); p.cleared(28); expect(again()).toEqual([LAST, 29]);
  });
  it('garbage and saves of a later game are no crash, and nothing leaves the list of levels', () => {
    for (const mark of [1, 'yes', null, {}]) expect(open({ reached: 34, caves: mark }).p.reached, String(mark)).toBe(LAST);
    expect(open({ reached: 1e300, last: 999 }).again()).toEqual([LAST, LAST]);
    expect(open({ reached: '30', last: -1 }).again()).toEqual([0, null]);
    expect(open({ v: 2, reached: 30, last: 30 }).again()).toEqual([0, null]);
  });
});

describe('Continue on the title', () => {
  const resume: Resume = { level: 12, pilot: 'heroine-b' };
  const run = (sc: Screen, ...as: Action[]) => as.reduce<ReturnType<typeof step>>((r, a) => step(r.screen, a, () => 'ABC234', true, 20, resume), { screen: sc });
  it('is the first item, chosen on opening, and one press flies alone with the pilot of last time, no pilot screen', () => {
    const sc = titleFor(resume);
    expect(itemLabels(sc)).toEqual(['Continue: level 13', ...TITLE_ITEMS.map(i => i.label)]);
    expect(itemSubs(sc)[0]).toBe(LEVELS[12]!.name);
    expect(run(sc, 'ok').effect).toEqual({ t: 'solo', pilot: 'heroine-b', level: 12 });
    expect(run(sc, { click: 0 }).effect).toEqual({ t: 'solo', pilot: 'heroine-b', level: 12 });
  });
  it('with nothing saved the menu is as before', () => { expect(titleFor(undefined)).toBe(TITLE); expect(titleItems({})).toBe(TITLE_ITEMS); });
  it('the other items still lead where they did, and back comes to them', () => {
    for (const [i, { go }] of TITLE_ITEMS.entries()) { const sc = run(titleFor(resume), ...Array<Action>(i + 1).fill('down'), 'ok').screen; expect(run(sc, 'back').screen, go).toEqual({ s: 'title', cursor: i + 1, resume }); }
  });
  it('an invite link still opens the join screen', () => expect(run(titleFor(resume), { invite: 'ABC234' }).screen).toMatchObject({ s: 'pilot', mode: 'join', invited: 'ABC234' }));
  it('a screen reader hears it with the level\'s name', () => expect(say(titleFor(resume))).toBe(`Continue: level 13, ${LEVELS[12]!.name}, 1 of 6. Up and Down to move, Enter to choose.`));
});

describe('Play alone: Continue, and the furthest when it is higher', () => {
  const resume: Resume = { level: 3, pilot: 'hero-b' };
  it('two lines when a replay is behind the furthest, one when they are the same', () => {
    expect(startItems(20, 3).map(i => i.label)).toEqual(['Continue: level 4', 'Highest level: 21', 'New game', 'Enter a level code']);
    expect(startItems(20, 20).map(i => i.label)).toEqual(['Continue: level 21', 'New game', 'Enter a level code']);
    expect(startItems(0, null).map(i => i.label)).toEqual(['Start', 'Enter a level code']);
  });
  it('each goes to its level, and back from the pilots lands on it again; two at one computer resume the same way', () => {
    expect(step(step(titleFor(resume), 'down', undefined, true, 20, resume).screen, 'ok', undefined, true, 20, resume).screen).toEqual({ s: 'start', mode: 'solo', cursor: 0, reached: 20, last: 3 });
    for (const mode of ['solo', 'pair'] as const) {
      const at = (cursor: number) => ({ s: 'start', mode, cursor, reached: 20, last: 3 }) as Screen;
      for (const [cursor, level] of [[0, 3], [1, 20], [2, 0]] as const) {
        const pilots = step(at(cursor), 'ok', undefined, true, 20, resume).screen;
        expect(pilots, `${mode} ${cursor}`).toMatchObject({ level });
        expect(step(pilots, mode === 'pair' ? { by: 'Escape' } : 'back', undefined, true, 20, resume).screen).toEqual(at(cursor));
      }
    }
  });
  it('a screen reader hears the furthest line too', () => expect(say({ s: 'start', mode: 'solo', cursor: 1, reached: 20, last: 3 })).toContain(`Highest level: 21, 2 of 4. ${LEVELS[20]!.name}.`));
});

describe('on a phone', () => {
  it('four items on Play alone sit in two columns, every small line fits its tile, in two lines if need be', async () => {
    const { using } = await import('../src/app/using'), { itemRects } = await import('../src/app/menu'), { inTwo } = await import('../src/app/titleScene'), { textWidth } = await import('../src/app/pixelFont');
    using.touch = true;
    try {
      const sc: Screen = { s: 'start', mode: 'solo', cursor: 0, reached: 20, last: 3 }, rects = itemRects(sc), subs = itemSubs(sc);
      expect(new Set(rects.map(r => r.x)).size).toBe(2);
      rects.forEach((r, i) => { const lines = inTwo(subs[i]!, r.w - 16); expect(lines.length).toBeLessThanOrEqual(2); for (const l of lines) expect(textWidth(l, 2), l).toBeLessThanOrEqual(r.w - 16); });
    } finally { using.touch = false; }
  });
});

// user, 2026-12-27: "lets allow to continue 2 player local co-op too"
describe('Continue two at one computer', () => {
  const pair = ['hero-c', 'heroine-b'] as const, two: Resume = { level: 11, pilot: 'hero-b', pair, two: true };
  const run = (sc: Screen, r: Resume | undefined, ...as: Action[]) => as.reduce<ReturnType<typeof step>>((x, a) => step(x.screen, a, () => 'ABC234', true, 20, r), { screen: sc });
  it('the save remembers how the last level was played: alone, or two with both pilots in their places; each way keeps the other\'s pilots', () => {
    const b = box(), p = new Progress(b.storage);
    expect([p.two, p.pair]).toEqual([false, undefined]);
    p.played(4, pair); expect([p.last, p.two, p.pair, p.pilot]).toEqual([4, true, pair, PILOTS[0]]);
    p.played(5, 'heroine-c'); expect([p.last, p.two, p.pair, p.pilot]).toEqual([5, false, pair, 'heroine-c']); // alone does not forget the pair
    p.played(6, ['heroine-c', 'hero-b']); expect([p.two, p.pair, p.pilot]).toEqual([true, ['heroine-c', 'hero-b'], 'heroine-c']);
    p.played(7); expect([p.last, p.two]).toEqual([7, false]); // online: as before, no pair
    expect(new Progress(b.storage).pair).toEqual(['heroine-c', 'hero-b']);
    p.cleared(7); expect(p.two).toBe(false);
  });
  it('older saves continue alone; a broken pair is ignored', () => {
    expect(new Progress(box('{"v":1,"reached":3,"last":2,"pilot":"hero-c"}').storage).two).toBe(false);
    for (const bad of ['"x"', '["hero-c"]', '["hero-c","hero-c"]', '["hero-c","nobody"]', '["hero-c",3]', '{"0":"hero-c","1":"hero-b"}', 'null']) {
      const p = new Progress(box(`{"v":1,"last":2,"two":true,"pair":${bad}}`).storage);
      expect([p.two, p.pair], bad).toEqual([false, undefined]);
    }
    expect(new Progress(box('{"v":1,"last":2,"two":"yes","pair":["hero-c","hero-b"]}').storage).two).toBe(false);
    const p = new Progress(box().storage); p.played(2, ['hero-c', 'nobody'] as unknown as readonly [string, string]); expect([p.two, p.pair]).toEqual([false, undefined]);
  });
  it('the title says so in the small line, and it is spoken', () => {
    const sc = titleFor(two);
    expect(itemLabels(sc)[0]).toBe('Continue: level 12');
    expect(itemSubs(sc)[0]).toBe(`${LEVELS[11]!.name}, 2 players`);
    expect(say(sc)).toContain(`Continue: level 12, ${LEVELS[11]!.name}, 2 players, 1 of 6.`);
  });
  it('one press opens the two-player screen at that level with both pilots chosen; each still gets ready with their own key', () => {
    const sc = run(titleFor(two), two, 'ok');
    expect(sc.effect).toBeUndefined();
    expect(sc.screen).toMatchObject({ s: 'pair', level: 11, at: [PILOTS.indexOf('hero-c'), PILOTS.indexOf('heroine-b')], ready: [false, false], trying: false, resumed: true });
  });
  it('Back from it returns to the title on Continue', () => {
    const sc = run(titleFor(two), two, 'ok').screen;
    expect(step(sc, { by: 'Escape' }, undefined, true, 20, two).screen).toEqual(titleFor(two));
  });
  it('"Two players, one computer" picks last time\'s pilots too; alone stays one press', () => {
    const r: Resume = { level: 11, pilot: 'hero-b', pair };
    const start = run(titleFor(r), r, 'down', 'down', 'down', 'ok', 'ok').screen;
    expect(start).toMatchObject({ s: 'pair', at: [PILOTS.indexOf('hero-c'), PILOTS.indexOf('heroine-b')] });
    expect(run(titleFor(r), r, 'ok').effect).toEqual({ t: 'solo', pilot: 'hero-b', level: 11 });
  });
  it('on a phone, where two at one computer cannot be played, Continue flies alone (the title has no two-player item there)', async () => {
    const { resumeFor } = await import('../src/app/progress');
    const b = box(), p = new Progress(b.storage); p.played(4, 'heroine-c'); p.played(4, pair);
    expect(resumeFor(p, false)).toEqual({ level: 4, pilot: 'heroine-c', pair, two: true });
    expect(resumeFor(p, true)).toEqual({ level: 4, pilot: 'heroine-c', pair }); // touch: alone, with the solo pilot
    expect(resumeFor(new Progress(box().storage), false)).toBeUndefined();
  });
});
