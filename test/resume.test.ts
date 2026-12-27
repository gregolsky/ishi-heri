import { describe, expect, it } from 'vitest';
import { describe as say, itemLabels, itemSubs, PILOTS, startItems, step, TITLE, titleFor, titleItems, TITLE_ITEMS, type Action, type Resume, type Screen } from '../src/app/menu';
import { Progress } from '../src/app/progress';
import { LEVELS } from '../src/level/levels';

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
    expect(startItems(20, 3).map(i => i.label)).toEqual(['Continue: level 4', 'Furthest: level 21', 'Start anew', 'Enter a level word']);
    expect(startItems(20, 20).map(i => i.label)).toEqual(['Continue: level 21', 'Start anew', 'Enter a level word']);
    expect(startItems(0, null).map(i => i.label)).toEqual(['Start', 'Enter a level word']);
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
  it('a screen reader hears the furthest line too', () => expect(say({ s: 'start', mode: 'solo', cursor: 1, reached: 20, last: 3 })).toContain(`Furthest: level 21, 2 of 4. ${LEVELS[20]!.name}.`));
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
