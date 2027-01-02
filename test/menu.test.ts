import { describe, expect, it } from 'vitest';
import { FLY_HINT, STONE_HINT } from '../src/app/hints';
import { SURE, wordLine } from '../src/app/pause';
import { LEVEL_CODES, levelByCode } from '../src/level/codes';
import { CARD_SLIDE, cardOffset, fmtTime } from '../src/app/cards';
import { FLIGHT_ROWS, levelLines, PAY_ROWS } from '../src/app/results';
import { ITEMS, SHELVES } from '../src/core/upgrades';
import { newStats, pilotStats } from '../src/core/stats';
import { NET } from '../src/net/session';
import { CONTROLS, CONTROLS_ITEMS, LOOKS_LIKE_ROOM, LOOKS_LIKE_WORD, NEEDS_HTTPS, NOT_A_WORD, ONLINE_ITEMS, SHARED, startItems, describe as say, hitItem, itemRects, keyAction, menuKey, padLines, PILOT_NAMES, PILOTS, step, TITLE, TITLE_ITEMS, type Action, type Screen } from '../src/app/menu';
import { begin, PAD_ACTIONS } from '../src/app/gamepad';
import { KEY_SETS } from '../src/app/keyboard';
import { LOOK, newLook, PILOT_SPRITES, pilotSprite, stepLook } from '../src/app/look';
import { newCopter } from '../src/core/copter';
import { TUNING } from '../src/core/tuning';
import { FONT, inkCells, textWidth } from '../src/app/pixelFont';
import type { Manifest } from '../src/app/sprites';
import { CONTROL_X, DITHER_ROWS, hop, PAD_READY, panX, scenicLevel, SKY, skyAt, titleFlight, waitingAt, WAKE } from '../src/app/titleScene';
import { testLevel } from '../src/core/level';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { newRoomCode, roomCodeFrom } from '../src/net/roomCode';
import manifest from '../public/sprites/manifest.json';

const names = import.meta.glob<string>('../art/NAMES.md', { eager: true, query: '?raw', import: 'default' });
const CODE = 'ABC234';
const run = (sc: Screen, ...as: Action[]) => as.reduce<{ screen: Screen; effect?: unknown }>((r, a) => step(r.screen, a, () => CODE), { screen: sc });
const centre = (sc: Screen, i: number) => { const r = itemRects(sc)[i]!; return [r.x + r.w / 2, r.y + r.h / 2] as const; };

describe('menu keys', () => {
  it('Up/W, Down/S, Left/A, Right/D move; Enter or Space chooses; Esc goes back; other keys are not the menu\'s', () => {
    expect(['ArrowUp', 'KeyW', 'ArrowDown', 'KeyS', 'ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD', 'Enter', 'Space', 'Escape'].map(keyAction))
      .toEqual(['up', 'up', 'down', 'down', 'left', 'left', 'right', 'right', 'ok', 'ok', 'back']);
    expect(keyAction('KeyQ')).toBeNull();
  });
});

describe('a held key in the menu', () => {
  it('bug: Enter held on Host ran on past the pilots and opened a room; it now chooses once, while arrows go on', () => {
    for (const k of ['Enter', 'NumpadEnter', 'Space']) { expect(menuKey(k, false, true), k).toBeNull(); expect(menuKey(k, false, false), k).toBe('ok'); }
    expect(menuKey('ArrowDown', false, true)).toBe('down');
  });
});

/** The title with the cursor on an item. */
const on = (go: typeof TITLE_ITEMS[number]['go']): Screen => ({ s: 'title', cursor: TITLE_ITEMS.findIndex(i => i.go === go) });
describe('title menu', () => {
  it('offers play alone, online, two here, a race and settings', () => expect(TITLE_ITEMS.map(i => i.label)).toEqual(['Play alone', 'Online co-op', 'Two players, one computer', 'Race', 'Settings']));
  it('the cursor wraps both ways', () => {
    expect(run(TITLE, 'up').screen).toEqual({ s: 'title', cursor: 4 });
    expect(run(TITLE, 'down', 'down', 'down', 'down', 'down').screen).toEqual(TITLE);
  });
  it('Esc on the title does nothing', () => expect(run(TITLE, 'back').screen).toEqual(TITLE));
  it('every item opens its screen, and Esc there comes back to that item', () => {
    const opens = { solo: 'start', online: 'online', pair: 'start', race: 'course', controls: 'controls' } as const;
    for (const { go } of TITLE_ITEMS) { const sc = run(on(go), 'ok').screen; expect(sc.s, go).toBe(opens[go]); expect(run(sc, 'back').screen).toEqual(on(go)); }
  });
});

describe('where to start', () => {
  const at = (mode: 'solo' | 'host' | 'pair', reached: number, ...as: Action[]) => as.reduce<ReturnType<typeof step>>((r, a) => step(r.screen, a, () => CODE, true, reached), { screen: { s: 'start', mode, cursor: 0, reached } });
  it('without progress: level 1 or a word; with it, Continue comes first and is chosen already', () => {
    expect(startItems(0).map(i => i.go)).toEqual(['new', 'word']);
    const [go, anew] = startItems(12); expect(go).toEqual({ label: 'Continue: level 13', sub: LEVELS[12]!.name, go: 'continue' }); expect(anew!.sub).toBe('Level 1. You lose your nuggets and gear');
    expect(step(TITLE, 'ok', undefined, true, 12).screen).toEqual({ s: 'start', mode: 'solo', cursor: 0, reached: 12 });
  });
  it('alone, for the host and for two here alike: the level goes along to the game', () => {
    expect(at('solo', 12, 'ok', 'ok').effect).toEqual({ t: 'solo', pilot: 'hero-b', level: 12 });
    expect(at('solo', 12, 'down', 'ok', 'ok').effect).toEqual({ t: 'solo', pilot: 'hero-b', level: 0, fresh: true });
    expect(at('host', 12, 'ok', 'ok').effect).toEqual({ t: 'host', pilot: 'hero-b', code: CODE, level: 12 });
    expect(at('pair', 12, 'ok', { by: 'Space' }, { by: 'Enter' }, { by: 'Space' }, { by: 'Enter' }).effect).toMatchObject({ t: 'pair', level: 12 });
    for (const mode of ['solo', 'host', 'pair'] as const) expect(at(mode, 0, 'down', 'ok', { submit: ' flint ' }).screen).toMatchObject({ level: 9, word: true });
  });
  it('only New game starts from nothing: not Continue, even at level 1, nor a level code, nor a race', () => {
    for (const mode of ['solo', 'host'] as const) expect(at(mode, 12, 'down', 'ok', 'ok').effect, mode).toMatchObject({ level: 0, fresh: true });
    expect(at('pair', 12, 'down', 'ok', { by: 'Space' }, { by: 'Enter' }, { by: 'Space' }, { by: 'Enter' }).effect).toMatchObject({ t: 'pair', level: 0, fresh: true });
    const first: Screen = { s: 'start', mode: 'solo', cursor: 0, reached: 0, last: 0 }, go = step(first, 'ok', undefined, true, 0, { level: 0, pilot: 'hero-b' }).screen;
    expect(go).toMatchObject({ level: 0 }); expect(go).not.toHaveProperty('fresh'); expect(step(go, 'back', undefined, true, 0, { level: 0, pilot: 'hero-b' }).screen).toEqual(first);
    for (const sc of [at('solo', 12, 'ok').screen, at('solo', 0, 'down', 'ok', { submit: 'flint' }).screen, run(on('race'), 'ok', 'ok', 'ok').screen]) expect(sc).not.toHaveProperty('fresh');
  });
  it('Esc goes one step back, to the item that led there', () => {
    for (const mode of ['solo', 'host', 'pair'] as const) {
      const out = (sc: Screen) => step(sc, sc.s === 'pair' ? { by: 'Escape' } : 'back', undefined, true, 12).screen;
      expect(out(at(mode, 12, 'ok').screen)).toEqual({ s: 'start', mode, cursor: 0, reached: 12 }); expect(out(at(mode, 12, 'down', 'ok').screen)).toEqual({ s: 'start', mode, cursor: 1, reached: 12 });
      const word = at(mode, 12, 'up', 'ok').screen; expect(word).toEqual({ s: 'code', mode, error: null }); expect(out(word)).toEqual({ s: 'start', mode, cursor: 2, reached: 12 });
      expect(out(at(mode, 12, 'up', 'ok', { submit: 'flint' }).screen)).toEqual(word);
      expect(out(at(mode, 12).screen)).toEqual(mode === 'host' ? { s: 'online', cursor: 0 } : on(mode));
    }
  });
});

describe('online co-op', () => {
  it('invites or joins; Esc comes back to the item', () => {
    const online = run(on('online'), 'ok').screen; expect(ONLINE_ITEMS.map(i => i.label)).toEqual(['Invite a friend', 'Join with a room code']);
    expect(run(online, 'ok').screen).toMatchObject({ s: 'start', mode: 'host' });
    const join = run(online, 'down', 'ok').screen; expect(join).toEqual({ s: 'pilot', mode: 'join', cursor: 0 }); expect(run(join, 'back').screen).toEqual({ s: 'online', cursor: 1 });
  });
  it('on a plain http page both say co-op needs https or localhost, and moving on takes that away', () => {
    for (const cursor of [0, 1]) {
      const r = step({ s: 'online', cursor }, 'ok', () => CODE, false); expect(r).toEqual({ screen: { s: 'online', cursor, error: NEEDS_HTTPS } });
      expect(say(r.screen)).toContain('https'); expect(step(r.screen, 'down', undefined, false).screen).not.toHaveProperty('error');
    }
    expect(step({ s: 'online', cursor: 1 }, { click: 0 }, () => CODE, false).screen).toHaveProperty('error');
    expect(step(TITLE, { invite: CODE }, undefined, false).screen).toMatchObject({ s: 'online', error: NEEDS_HTTPS });
  });
});

describe('an invite link', () => {
  const pilot = run(TITLE, { invite: CODE }).screen;
  it('asks for a pilot, headed Join a friend, then connects with nothing to type', () => {
    expect(pilot).toEqual({ s: 'pilot', mode: 'join', cursor: 0, invited: CODE }); expect(say(pilot)).toMatch(/^Join a friend\./);
    const r = run(pilot, 'right', 'ok'); expect(r).toEqual({ screen: { s: 'join', pilot: 'hero-c', error: null, invited: CODE, connecting: CODE }, effect: { t: 'join', pilot: 'hero-c', code: CODE } });
    expect(run(r.screen, 'back')).toEqual({ screen: { ...pilot, cursor: 1 }, effect: { t: 'leave' } }); expect(run(pilot, 'back').screen).toEqual(TITLE);
  });
  it('leaves a room that is open or being knocked at, but not that same one', () => {
    const host: Screen = { s: 'host', pilot: 'hero-b', code: 'XYZ789', cursor: 0 }, join: Screen = { s: 'join', pilot: 'hero-b', error: null, connecting: 'XYZ789' };
    for (const sc of [host, join]) { expect(run(sc, { invite: CODE })).toEqual({ screen: pilot, effect: { t: 'leave' } }); expect(run(sc, { invite: 'XYZ789' })).toEqual({ screen: sc }); }
    expect(run({ s: 'join', pilot: 'hero-b', error: null }, { invite: CODE }).effect).toBeUndefined();
  });
});

describe('race', () => {
  const title = on('race');
  it('first the course, then alone or with a friend, then the pilot; the course goes along', () => {
    expect(run(title, 'ok').screen).toEqual({ s: 'course', cursor: 0 });
    const last = run(title, 'ok', 'up');
    expect(last.screen).toEqual({ s: 'course', cursor: RACES.length - 1 });
    expect(run(title, 'ok', 'ok', 'ok').screen).toEqual({ s: 'pilot', mode: 'solo', cursor: 0, course: 0 });
    expect(run(title, 'ok', 'ok', 'ok', 'right', 'ok').effect).toEqual({ t: 'solo', pilot: 'hero-c', course: 0 });
    const r = run(title, 'ok', 'ok', 'down', 'ok', 'ok');
    expect(r.screen).toEqual({ s: 'host', pilot: 'hero-b', code: CODE, cursor: 0, course: 0 });
    expect(r.effect).toEqual({ t: 'host', pilot: 'hero-b', code: CODE, course: 0 });
  });
  it('Esc goes back one step at a time', () => {
    const pilot: Screen = { s: 'pilot', mode: 'host', cursor: 2, course: 0 };
    expect(run({ s: 'host', pilot: 'heroine-b', code: CODE, cursor: 0, course: 0 }, 'back').screen).toEqual(pilot);
    expect(run(pilot, 'back').screen).toEqual({ s: 'race', course: 0, cursor: 1 });
    expect(run(pilot, 'back', 'back').screen).toEqual({ s: 'course', cursor: 0 });
    expect(run(pilot, 'back', 'back', 'back').screen).toEqual(title);
  });
  it('a friend needs https; the clock does not', () => {
    const r = step({ s: 'race', course: 0, cursor: 1 }, 'ok', undefined, false);
    expect(r.screen).toMatchObject({ s: 'race', error: NEEDS_HTTPS }); expect(say(r.screen)).toContain('https');
    expect(step({ s: 'race', course: 0, cursor: 0 }, 'ok', undefined, false).screen.s).toBe('pilot');
  });
  it('the mouse and the screen reader reach every course', () => {
    const sc: Screen = { s: 'course', cursor: 0 };
    RACES.forEach((c, i) => { expect(hitItem(sc, ...centre(sc, i))).toBe(i); expect(say({ s: 'course', cursor: i })).toContain(c.name); });
    expect(run(sc, { click: 0 }).screen).toEqual({ s: 'race', course: 0, cursor: 0 });
  });
});

describe('pilot select', () => {
  const solo: Screen = { s: 'pilot', mode: 'solo', cursor: 0 };
  it('offers the four pilots, each with a breathing front sprite', () => {
    expect(PILOTS.map(pilotSprite)).toEqual(PILOT_SPRITES);
    for (const id of PILOT_SPRITES) expect((manifest as unknown as Manifest).sprites[id]!.anims.idle!.frames.length).toBeGreaterThan(1);
  });
  it('each has the name from art/NAMES.md, which the screen reader says too', () => {
    const doc = Object.values(names)[0]!;
    PILOTS.forEach((p, i) => {
      expect(doc.split(`### ${p}-3h`)[1]!.match(/★ \| \*\*(\w+)\*\*/)![1], p).toBe(PILOT_NAMES[i]);
      expect(say({ s: 'pilot', mode: 'solo', cursor: i })).toContain(PILOT_NAMES[i]);
    });
  });
  it('Left/Right wrap; Up/Down do nothing', () => {
    expect(run(solo, 'left').screen).toMatchObject({ cursor: 3 });
    expect(run(solo, 'right', 'right', 'right', 'right').screen).toMatchObject({ cursor: 0 });
    expect(run(solo, 'up').screen).toEqual(solo);
  });
  it('alone: choosing starts the game with that pilot', () => expect(run(solo, 'right', 'ok').effect).toEqual({ t: 'solo', pilot: 'hero-c' }));
  it('host: choosing opens a room and shows its code', () => {
    const r = run({ s: 'pilot', mode: 'host', cursor: 2 }, 'ok');
    expect(r.screen).toEqual({ s: 'host', pilot: 'heroine-b', code: CODE, cursor: 0 });
    expect(r.effect).toEqual({ t: 'host', pilot: 'heroine-b', code: CODE });
  });
  it('join: choosing asks for the room code', () => expect(run({ s: 'pilot', mode: 'join', cursor: 1 }, 'ok').screen).toEqual({ s: 'join', pilot: 'hero-c', error: null }));
  it('the same pilot can be chosen on both machines: nothing here knows about the other player', () => {
    expect(run({ s: 'pilot', mode: 'host', cursor: 0 }, 'ok').effect).toMatchObject({ pilot: 'hero-b' });
    expect(run({ s: 'join', pilot: 'hero-b', error: null }, { submit: CODE }).effect).toMatchObject({ pilot: 'hero-b' });
  });
});

describe('host screen', () => {
  const host: Screen = { s: 'host', pilot: 'heroine-c', code: CODE, cursor: 0, level: 4 };
  it('shares the link first; the other item starts alone', () => {
    expect(run(host, 'ok').effect).toEqual({ t: 'share', code: CODE }); expect(run(host, 'down', 'ok').effect).toEqual({ t: 'start' }); expect(run(host, 'down', 'down').screen).toEqual(host);
  });
  it('says what came of it; a cancelled share changes nothing, and an answer that comes late is ignored', () => {
    for (const shared of ['sent', 'copied', 'refused'] as const) { const sc = run(host, { shared }).screen; expect(sc).toEqual({ ...host, shared }); expect(say(sc)).toContain(SHARED[shared]); }
    expect(run(host, { shared: 'cancelled' }).screen).toEqual(host); expect(run(host, { shared: 'copied' }, { shared: 'cancelled' }).screen).toMatchObject({ shared: 'copied' });
    expect(run(TITLE, { shared: 'copied' }).screen).toEqual(TITLE);
  });
  it('Esc closes the room and goes back to pilot select, on the same pilot and level', () => expect(run(host, 'back')).toEqual({ screen: { s: 'pilot', mode: 'host', cursor: 3, level: 4 }, effect: { t: 'leave' } }));
  it('the screen reader hears the code letter by letter', () => expect(say(host)).toContain('A B C 2 3 4'));
});

describe('join screen', () => {
  it('inside the code box only Escape is the menu\'s: Enter and Space reach the Go button, letters the box', () => {
    for (const k of ['Enter', 'Space', 'KeyS', 'ArrowDown']) expect(menuKey(k, true)).toBeNull();
    expect(menuKey('Escape', true)).toBe('back');
    expect(menuKey('Enter', false)).toBe('ok');
  });
  const join: Screen = { s: 'join', pilot: 'hero-b', error: null };
  it('a valid code joins with it', () => expect(run(join, { submit: CODE }).effect).toEqual({ t: 'join', pilot: 'hero-b', code: CODE }));
  it('a pasted code is tidied: case, spaces and dashes', () => expect(run(join, { submit: ' abc-234 ' }).effect).toMatchObject({ code: CODE }));
  it('a bad code stays here with an error, which the next good code clears', () => {
    const bad = run(join, { submit: 'ABC23' });
    expect(bad.effect).toBeUndefined();
    expect(bad.screen).toMatchObject({ s: 'join', error: expect.stringContaining('6') });
    expect(say(bad.screen)).toContain('6');
    expect(run(bad.screen, { submit: CODE }).screen).toMatchObject({ error: null });
  });
  it('Esc goes back to pilot select on the same pilot', () => expect(run({ ...join, pilot: 'heroine-b' }, 'back').screen).toEqual({ s: 'pilot', mode: 'join', cursor: 2 }));
  it('a valid code waits on the join screen, connecting, until welcomed; Esc stops joining', () => {
    const c = run(join, { submit: CODE });
    expect(c.screen).toEqual({ ...join, connecting: CODE });
    expect(say(c.screen)).toMatch(/^Connecting/);
    expect(run(c.screen, { submit: 'XYZ789' })).toEqual({ screen: c.screen }); // no second room meanwhile
    expect(run(c.screen, 'back')).toEqual({ screen: { s: 'pilot', mode: 'join', cursor: 0 }, effect: { t: 'leave' } });
  });
  it('a submit anywhere but the join screen is ignored', () => expect(run(TITLE, { submit: CODE })).toEqual({ screen: TITLE }));
});

describe('level codes', () => {
  it('one word per level, all different, 4 to 7 plain letters', () => {
    expect(LEVEL_CODES).toHaveLength(LEVELS.length);
    expect(new Set(LEVEL_CODES).size).toBe(LEVEL_CODES.length);
    for (const w of LEVEL_CODES) expect(w).toMatch(/^[A-Z]{4,7}$/);
  });
  it('a word opens its level, in any case, with spaces around ignored', () => {
    expect(levelByCode(LEVEL_CODES[6]!)).toBe(6);
    expect(levelByCode(' mammoth ')).toBe(LEVEL_CODES.indexOf('MAMMOTH'));
    expect(levelByCode('Quartz')).toBe(LEVELS.length - 1);
    // a word keeps opening its map when levels are slotted in or moved (the weather levels, 2026-12-22; the caves, 2026-12-31, moved last 2027-01-02)
    const file = (w: string) => LEVEL_FILES[levelByCode(w)!]!.split('/').pop();
    expect([file('GRUNT'), file('MAMMOTH'), file('ANTLER'), file('CLAM'), file('MOSSY'), file('TARPIT')])
      .toEqual(['01-first-flight.tmj', '07-stone-and-tree.tmj', '13-crosswind.tmj', '19-frozen-lake.tmj', '25-rush-hour.tmj', '30-caldera.tmj']);
    // every word from before the caves, in the order of the 35 maps there were
    const before = 'GRUNT PEBBLE EMBER TUSK FERN CLUB THUNDER MAMMOTH SPEAR FLINT BOULDER DRUM TORCH MONSOON ANTLER GECKO CHISEL BISON NUGGET SLATE DUSTER CLAM HEARTH TOTEM WOOLLY OCHRE BONFIRE FROST MOSSY GOURD SABRE DODO GRAVEL CINDER TARPIT'.split(' ');
    expect(before.map(file)).toEqual(LEVEL_FILES.map(f => f.split('/').pop()!).filter(f => !/^3[1-7]-/.test(f)));
    expect(LEVEL_CODES.filter(w => !before.includes(w)).map(w => LEVELS[levelByCode(w)!]!.biome)).toEqual(Array(7).fill('caves'));
  });
  it('anything else is not a word', () => {
    for (const w of ['', 'UGH', 'MAMMOTHS', 'GR UNT']) expect(levelByCode(w)).toBeNull();
  });
  it('a wrong word says so and stays put', () => {
    const bad = run({ s: 'code', mode: 'solo', error: null }, { submit: 'zzz' });
    expect(bad).toEqual({ screen: { s: 'code', mode: 'solo', error: NOT_A_WORD } });
    expect(say(bad.screen)).toBe(NOT_A_WORD);
  });
  it('a room code typed here, or a level code on the join screen, is sent to the right place', () => {
    const word = run({ s: 'code', mode: 'solo', error: null }, { submit: '3jrta8' }); expect(word.screen).toMatchObject({ s: 'code', error: LOOKS_LIKE_ROOM }); expect(LOOKS_LIKE_ROOM).toContain('Online co-op');
    for (const w of ['thunder', 'pebble']) { const room = run({ s: 'join', pilot: 'hero-b', error: null }, { submit: w }); expect(room).toEqual({ screen: { s: 'join', pilot: 'hero-b', error: LOOKS_LIKE_WORD } }); }
  });
  it('the word cannot be drawn with a letter the font lacks', () => {
    for (const ch of LEVEL_CODES.join('') + NOT_A_WORD.toUpperCase()) expect(FONT[ch], ch).toBeDefined();
  });
});

describe('room codes', () => {
  it('only codes newRoomCode could make are valid: 6 of its letters', () => {
    expect(roomCodeFrom(newRoomCode())).not.toBeNull();
    for (const bad of ['ABC23', 'ABC2345', 'ABC23O', 'ABC231', 'ABCI34', 'ABC 2!4']) expect(roomCodeFrom(bad)).toBeNull();
  });
});

describe('mouse', () => {
  it('a click on a title item chooses it', () => expect(run(TITLE, { click: 4 }).screen).toEqual({ s: 'controls', cursor: 0 }));
  it('a click on a pilot picks and confirms it', () => expect(run({ s: 'pilot', mode: 'solo', cursor: 0 }, { click: 2 }).effect).toEqual({ t: 'solo', pilot: 'heroine-b' }));
  it('the host screen\'s second item starts alone; the controls screen\'s goes back', () => {
    expect(run({ s: 'host', pilot: 'hero-b', code: CODE, cursor: 0 }, { click: 1 }).effect).toEqual({ t: 'start' });
    expect(run({ s: 'controls', cursor: 1 }, { click: 0 }).screen).toEqual(on('controls'));
  });
  it('finds the item under the pointer on every screen, and none off the items', () => {
    const screens: Screen[] = [TITLE, { s: 'title', cursor: 0, resume: { level: 12, pilot: 'hero-c' } }, { s: 'start', mode: 'solo', cursor: 0, reached: 20, last: 3 }, { s: 'pilot', mode: 'solo', cursor: 0 }, { s: 'host', pilot: 'hero-b', code: CODE, cursor: 0 }, { s: 'controls', cursor: 0 }, { s: 'online', cursor: 0 }, { s: 'start', mode: 'solo', cursor: 0, reached: 3 }, { s: 'race', course: 0, cursor: 0 }];
    for (const sc of screens) itemRects(sc).forEach((_, i) => expect(hitItem(sc, ...centre(sc, i))).toBe(i));
    expect(hitItem(TITLE, 5, 5)).toBeNull();
    expect(itemRects({ s: 'join', pilot: 'hero-b', error: null })).toEqual([]);
  });
  it('items do not overlap', () => {
    for (const sc of [TITLE, { s: 'title', cursor: 0, resume: { level: 12, pilot: 'hero-c' } }, { s: 'start', mode: 'solo', cursor: 0, reached: 20, last: 3 }, { s: 'online', cursor: 0 }, { s: 'start', mode: 'solo', cursor: 0, reached: 3 }, { s: 'race', course: 0, cursor: 0 }, { s: 'host', pilot: 'hero-b', code: CODE, cursor: 0 }] as Screen[]) {
      const r = itemRects(sc); for (let i = 1; i < r.length; i++) expect(r[i]!.y, sc.s).toBeGreaterThanOrEqual(r[i - 1]!.y + r[i - 1]!.h);
    }
  });
});

describe('controls screen', () => {
  it('lists pedal, lean, unwind and stone keys, also for the screen reader, all drawable in the pixel font', () => {
    expect(CONTROLS.map(c => c[0])).toEqual(['Pedal', 'Lean', 'Down: fall faster', 'Stone: take, drop, throw', 'Use workshop gear', 'Menu']);
    expect(say({ s: 'controls', cursor: 0 })).toContain('throw: Space or Enter.');
    for (const ch of CONTROLS.flat().join('').toUpperCase()) expect(FONT[ch], ch).toBeDefined();
  });
  it('gives each pilot every key of their own set, the right Shift by name', () => {
    const NAME: Record<string, string> = { KeyW: 'W', KeyA: 'A', KeyD: 'D', KeyS: 'S', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
    KEY_SETS.forEach((set, i) => { for (const code of Object.values(set)) expect(CONTROLS.map(c => c[i + 1]).join(' '), code).toContain(NAME[code] ?? code); });
  });
  it('bug: the stone line ran off the right edge; every column ends before the next', () => {
    const ends = [...CONTROL_X.slice(1), 960];
    for (const row of [...CONTROLS, ['Controls', 'Left pilot', 'Right pilot']]) row.forEach((text, i) => expect(CONTROL_X[i]! + textWidth(text, 3), text).toBeLessThan(ends[i]! - 10));
  });
});

describe('pixel font', () => {
  it('every glyph is 7 rows of 5 cells of ink or blank', () => {
    for (const rows of Object.values(FONT)) { expect(rows).toHaveLength(7); for (const r of rows) expect(r).toMatch(/^[#.]{5}$/); }
  });
  it('has every letter and digit, so every label and room code can be drawn', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(FONT[ch]).toBeDefined();
    const labels = [...TITLE_ITEMS.map(i => i.label), ...CONTROLS.flat(), ...PILOT_NAMES, NEEDS_HTTPS, SURE, wordLine(''), ...FLY_HINT, ...STONE_HINT, ...CONTROLS_ITEMS, PAD_READY, WAKE, ...PAD_ACTIONS.map(a => a.ask), 'Axis 1 +', 'Axis 1 -', ...padLines(begin()), 'Ishi-heri', 'Flying Taxi!', 'Waiting for player 2...'];
    for (const ch of labels.join('').toUpperCase()) expect(FONT[ch], ch).toBeDefined();
  });
  it('the gamepad lines fit the screen', () => { for (const l of [PAD_READY, WAKE, ...padLines(begin()), 'Set this gamepad up first: title menu, Controls']) expect(textWidth(l, 2), l).toBeLessThan(940); });
  it('lower case draws as upper case; a missing character as ?', () => {
    expect(inkCells('a')).toEqual(inkCells('A'));
    expect(inkCells('~')).toEqual(inkCells('?'));
  });
  it('letters are 5 cells wide with 1 blank between', () => {
    expect(textWidth('AB', 3)).toBe(11 * 3);
    expect(textWidth('', 3)).toBe(0);
    expect(Math.max(...inkCells('AB').map(c => c[0]))).toBe(10);
  });
});

describe('title scene', () => {
  it('the placeholder sky is flat bands, top to bottom', () => {
    for (let k = 1; k < SKY.length; k++) expect(SKY[k]![0]).toBeGreaterThan(SKY[k - 1]![0]);
    expect(skyAt(0, 30)).toBe(SKY[0]![1]);
    expect(skyAt(1, SKY[1]![0] + 20)).toBe(SKY[1]![1]);
  });
  it('just below each band edge, every other 2×2 cell keeps the upper colour (dither)', () => {
    const y = SKY[3]![0], row = [0, 2, 4, 6].map(x => skyAt(x, y));
    expect(row).toEqual([SKY[2]![1], SKY[3]![1], SKY[2]![1], SKY[3]![1]]);
    expect(skyAt(0, y + DITHER_ROWS * 2)).toBe(SKY[3]![1]);
  });
  it('the copter crosses left to right and comes round again, in the sky', () => {
    const a = titleFlight(0), b = titleFlight(7), c = titleFlight(14);
    expect(a.x).toBeLessThan(0);
    expect(b.x).toBeGreaterThan(a.x);
    expect(c.x).toBeCloseTo(a.x);
    for (let t = 0; t < 14; t += 0.5) expect(titleFlight(t).y).toBeLessThan(250); // above the menu items
  });
  it('the copter flies fast enough to face its way and blur its rotor, slow enough not to look scared', () => {
    expect(titleFlight(3).vx).toBeGreaterThan(60); // look.ts faceSpeed
    expect(titleFlight(3).vx).toBeLessThan(300);
  });
  it('the copter keeps facing right with its rotor blurred, through every wrap, at any frame rate', () => {
    const c = { ...newCopter(0, 'hero-b', { x: 0, y: 0 }, TUNING), ground: false };
    let l = newLook();
    for (let t = 0, k = 0; t < 30; k++) {
      const dt = [1 / 60, 1 / 30, 0.1][k % 3]!;
      t += dt;
      Object.assign(c, titleFlight(t));
      l = stepLook(l, c, [], dt, TUNING);
      expect(l.facing).toBe(1);
      expect(l.turnT).toBe(LOOK.turnTime);
      expect(l.spin).toBe(LOOK.fullSpin);
      expect(l.reaction).toBeNull();
    }
  });
  it('the level behind the menu has tree and water in its bottom-row pan', () => {
    const lv = scenicLevel(LEVELS, 540);
    expect(lv.tree).not.toBeNull();
    expect(lv.water.length).toBeGreaterThan(0);
    expect(lv.height).toBeGreaterThanOrEqual(540);
    for (const o of LEVELS) if (o.tree && o.water.length && o.height <= 540) expect(o.caves.length).toBeLessThanOrEqual(lv.caves.length);
  });
  it('with no scenic level, the first level is the backdrop', () => {
    const plain = [testLevel({ name: 'a' }), testLevel({ name: 'b' })];
    expect(scenicLevel(plain, 540).name).toBe('a');
  });
  it('the camera pans slowly back and forth across the level, never past its ends', () => {
    expect(panX(0, 1000)).toBe(0);
    expect(panX(10, 1000)).toBe(150); // 15 px/s
    expect(panX(1000 / 15, 1000)).toBeCloseTo(1000);
    expect(panX(1000 / 15 + 10, 1000)).toBeCloseTo(850); // on the way back
    expect(panX(2000 / 15, 1000)).toBeCloseTo(0);
    for (let t = 0; t < 300; t += 1.3) { const x = panX(t, 1000); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1000); }
    expect(panX(50, 0)).toBe(0); // a level no wider than the screen stays put
  });
  it('one fare waits at every cave, bound for another cave', () => {
    const lv = scenicLevel(LEVELS, 540), ps = waitingAt(lv);
    expect(ps.map(p => p.from)).toEqual(lv.caves.map(c => c.n));
    for (const p of ps) { expect(p.state).toBe('waiting'); expect(p.to).not.toBe(p.from); expect(p.value).toBe(TUNING.fare.start); } // a fresh fare: not impatient
    expect(new Set(ps.map(p => p.weight)).size).toBeGreaterThan(1);
  });
  it('the chosen pilot hops up, never below the slab', () => {
    for (let t = 0; t < 2; t += 0.05) expect(hop(t)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...[...Array(40)].map((_, i) => hop(i * 0.05)))).toBeGreaterThan(5);
  });
});

describe('game cards', () => {
  it('the title card holds still, then slides off the top in whole pixels', () => {
    expect(cardOffset(NET.titleCard)).toBe(0);
    expect(cardOffset(CARD_SLIDE)).toBe(0);
    const mid = cardOffset(CARD_SLIDE / 2);
    expect(Number.isInteger(mid)).toBe(true);
    expect(mid).toBeGreaterThan(0);
    expect(cardOffset(0)).toBe(540);
    expect(CARD_SLIDE).toBeLessThan(NET.titleCard); // most of the card is held still
  });
  it('time reads as minutes and seconds', () => { expect(fmtTime(65.9)).toBe('1:05'); expect(fmtTime(7)).toBe('0:07'); });
  it('every level name, the results and the workshop can be drawn in the pixel font', () => {
    const text = [...LEVELS.map(l => l.name), ...[...PAY_ROWS, ...FLIGHT_ROWS].map(r => r[0]), ...levelLines(newStats(), 5), 'From baskets', ...SHELVES.flatMap(s => [s.name, ...s.bonuses.map(b => b.line)]), ...ITEMS.flatMap(u => [u.name, u.line]), 'Remember this code to come back.', 'Stone-cold pro!', '+-0123456789'].join('');
    for (const ch of text.toUpperCase()) expect(FONT[ch], ch).toBeDefined();
  });
});
