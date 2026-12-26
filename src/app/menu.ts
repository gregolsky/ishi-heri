import { levelByCode } from '../level/codes';
import { RACES } from '../level/races';
import { newRoomCode, roomCodeFrom, ROOM_CODE_LENGTH } from '../net/roomCode';
import { begin, isDone, PAD_ACTIONS, type PadMap, type Setup } from './gamepad';
import { ALL_SETS } from './keyboard';
import { seatsFor, stoneKey, takeSeat, whoPressed, type Seats } from './seats';
import type { VolumeStep } from './sound';
import { CREDITS } from './soundData';
import { textHeight, textWidth } from './pixelFont';
import { tiles, using, within } from './using';

/** The title menu as a pure state machine: screens, the actions that move between them, and the effects main.ts carries out. */

/** The pilots by their lobby names (look.ts maps each to its sprite). */
export const PILOTS = ['hero-b', 'hero-c', 'heroine-b', 'heroine-c'];
/** What the player reads and hears (art/NAMES.md), in PILOTS order. */
export const PILOT_NAMES = ['Kachi', 'Mogu', 'Fuwari', 'Piko'];
export const pilotName = (pilot: string) => PILOT_NAMES[PILOTS.indexOf(pilot)] ?? pilot;

export type Mode = 'solo' | 'host' | 'join';
export const TITLE_ITEMS: readonly { label: string; go: Mode | 'pair' | 'race' | 'code' | 'controls' }[] = [
  { label: 'Play alone', go: 'solo' }, { label: 'Two players, one computer', go: 'pair' }, { label: 'Host co-op', go: 'host' }, { label: 'Join a friend', go: 'join' }, { label: 'Race', go: 'race' },
  { label: 'Enter code', go: 'code' }, { label: 'Controls and sound', go: 'controls' },
];
/** How to race: alone, as the host of a room, or two here. */
export const RACE_ITEMS: readonly { label: string; go: Mode | 'pair' }[] = [{ label: 'Against the clock', go: 'solo' }, { label: 'Against a friend', go: 'host' }, { label: 'Two players, one computer', go: 'pair' }];
export const NOT_A_WORD = "That's not a word.";
/** Co-op hashes the room code with the browser's crypto, which only https pages and localhost may use. */
export const NEEDS_HTTPS = 'Co-op needs https or localhost; this page is plain http.';
/** What each key does: the left pilot's key and the right pilot's (KEY_SETS). */
export const CONTROLS: readonly [what: string, left: string, right: string][] = [
  ['Pedal', 'W', 'Up'], ['Lean', 'A D', 'Left Right'], ['Unwind: drop faster', 'S', 'Down'], ['Stone: take, drop, throw', 'Space', 'Enter'],
  ['Use workshop gear', 'Left Shift', 'Right Shift'], ['Menu', 'Esc', 'Esc'],
];
/** The same with the buttons on a touch screen. */
export const CONTROLS_TOUCH: readonly [what: string, how: string][] = [
  ['Pedal', 'Big button, right thumb'], ['Lean', 'Arrows, left thumb'], ['Unwind: drop faster', 'Down arrow'], ['Stone: take, drop, throw', 'Stone button'],
  ['Use workshop gear', 'Button with its picture'], ['Menu', 'Two bars at the top'],
];
export const EITHER_SIDE = 'Alone, use either side or both';
export const CONTROLS_ITEMS = ['Back', 'Set up a gamepad', 'Sound'];
export const SOUND_ITEMS = ['Back', 'Sound louder', 'Sound softer', 'Music louder', 'Music softer', 'All on or off'];
/** What Enter does on each of them; Left and Right work the same volume. */
const SOUND_STEPS: readonly VolumeStep[] = [{ what: 'volume', by: 0 }, { what: 'volume', by: 1 }, { what: 'volume', by: -1 }, { what: 'music', by: 1 }, { what: 'music', by: -1 }, { what: 'volume', by: 0 }];
/** The sounds whose licence asks for a credit, as lines of the sound screen. */
export const CREDIT_LINES = [...CREDITS.map(c => `'${c.title}' by ${c.author}, ${c.url.replace(/^https:\/\/|\/$/g, '')} (${c.licence.slice(-3)})`), 'All changed. CC BY 3.0, 4.0: creativecommons.org/licenses/by/3.0, /by/4.0'];

export type Screen =
  /** `error`: why the chosen item cannot be used here. */
  | { s: 'title'; cursor: number; error?: string }
  | { s: 'controls'; cursor: number }
  | { s: 'sound'; cursor: number }
  /** Setting a gamepad up: each action is asked for once. */
  | { s: 'pad'; setup: Setup }
  /** A level word: the next Play alone or Host co-op starts at its level. */
  | { s: 'code'; error: string | null }
  | { s: 'course'; cursor: number }
  | { s: 'race'; course: number; cursor: number; error?: string }
  /** `course`: which of RACES, if it is a race. */
  | { s: 'pilot'; mode: Mode; cursor: number; course?: number }
  /** Two on this computer choose at once: `at`: each one's pilot, never the same; `ready`: chosen, or while `trying` their keys together, done with that. */
  | { s: 'pair'; seats: Seats; at: readonly [number, number]; ready: readonly [boolean, boolean]; trying: boolean; course?: number }
  | { s: 'host'; pilot: string; code: string; course?: number }
  /** `connecting`: the room code sent, waiting for its host's welcome. */
  | { s: 'join'; pilot: string; error: string | null; connecting?: string };

export type Key = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';
/** `by`: a key itself, where it matters whose it is; 'pad': set a gamepad up; `learnt`: how far that is. */
export type Action = Key | 'pad' | { by: string } | { click: number } | { submit: string } | { learnt: Setup };

export type Effect =
  | { t: 'solo'; pilot: string; course?: number }
  | { t: 'pair'; pilots: [string, string]; seats: Seats; course?: number }
  /** Open a room with this code and wait on the host screen. */
  | { t: 'host'; pilot: string; code: string; course?: number }
  /** Start the hosted game now, with or without player 2. */
  | { t: 'start' }
  /** Close the room opened by 'host', or stop joining one. */
  | { t: 'leave' }
  | { t: 'join'; pilot: string; code: string }
  /** Start the next solo or hosted game at this level (from 0). */
  | { t: 'level'; level: number }
  /** A step louder or softer, or on and off. */
  | { t: 'sound'; step: VolumeStep }
  /** Keep this gamepad's set-up. */
  | { t: 'pad'; id: string; map: PadMap };

export interface Step { screen: Screen; effect?: Effect }

export const TITLE: Screen = { s: 'title', cursor: 0 };
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** Up/Down (W/S) move, Left/Right (A/D) pick, Enter/Space choose, Esc goes back, and the same on a gamepad; any other key is not the menu's. */
export function keyAction(code: string): Key | null {
  if (ALL_SETS.some(s => s.up === code)) return 'up';
  if (ALL_SETS.some(s => s.down === code)) return 'down';
  if (ALL_SETS.some(s => s.left === code)) return 'left';
  if (ALL_SETS.some(s => s.right === code)) return 'right';
  if (code === 'NumpadEnter' || ALL_SETS.some(s => s.drop === code)) return 'ok';
  if (code === 'Escape' || code === 'Pad0Menu' || code === 'Pad1Menu' || code === 'TouchMenu') return 'back';
  return null;
}

/** The menu's key, if it is one: a held Enter or Space chooses once, a held arrow keeps moving. Inside the code box only Escape is (the box types, its button takes Enter and Space). */
export function menuKey(code: string, inBox: boolean, repeat = false): Key | null {
  const key = inBox && code !== 'Escape' ? null : keyAction(code);
  return repeat && key === 'ok' ? null : key;
}

/** `secure`: the page may use the browser's crypto (https or localhost); co-op needs it. */
export function step(sc: Screen, a: Action, roomCode: () => string = newRoomCode, secure = true): Step {
  if (typeof a === 'object' && 'click' in a) return click(sc, a.click, roomCode, secure);
  if (typeof a === 'object' && 'learnt' in a) return { screen: { s: 'pad', setup: a.learnt }, ...(isDone(a.learnt) ? { effect: { t: 'pad', id: a.learnt.id, map: a.learnt.got } } : {}) };
  if (typeof a === 'object' && 'by' in a) return sc.s === 'pair' ? both(sc, a.by) : { screen: sc };
  if (a === 'pad') return { screen: { s: 'pad', setup: begin() } };
  if (typeof a === 'object') return sc.s === 'join' ? submit(sc, a.submit) : sc.s === 'code' ? levelWord(a.submit) : { screen: sc };
  switch (sc.s) {
    case 'title':
      if (a === 'up' || a === 'down') return { screen: { s: 'title', cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), TITLE_ITEMS.length) } };
      if (a === 'ok') {
        const go = TITLE_ITEMS[sc.cursor]!.go;
        if (go === 'race') return { screen: { s: 'course', cursor: 0 } };
        if ((go === 'host' || go === 'join') && !secure) return { screen: { ...sc, error: NEEDS_HTTPS } };
        return { screen: go === 'pair' ? pairAt({}) : go === 'controls' ? { s: 'controls', cursor: 0 } : go === 'code' ? { s: 'code', error: null } : { s: 'pilot', mode: go, cursor: 0 } };
      }
      return { screen: sc };
    case 'course':
      if (a === 'up' || a === 'down') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), RACES.length) } };
      return { screen: a === 'ok' ? { s: 'race', course: sc.cursor, cursor: 0 } : a === 'back' ? titleAt('race') : sc };
    case 'race':
      if (a === 'up' || a === 'down') return { screen: { s: 'race', course: sc.course, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), RACE_ITEMS.length) } };
      if (a === 'ok') { const mode = RACE_ITEMS[sc.cursor]!.go; return mode === 'pair' ? { screen: pairAt({ course: sc.course }) } : { screen: mode === 'host' && !secure ? { ...sc, error: NEEDS_HTTPS } : { s: 'pilot', mode, cursor: 0, course: sc.course } }; }
      return { screen: a === 'back' ? { s: 'course', cursor: sc.course } : sc };
    case 'controls':
      if (a === 'up' || a === 'down') return { screen: { s: 'controls', cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), CONTROLS_ITEMS.length) } };
      if (a === 'ok' && sc.cursor === 1) return step(sc, 'pad');
      if (a === 'ok' && sc.cursor === 2) return { screen: { s: 'sound', cursor: 0 } };
      return { screen: a === 'back' || a === 'ok' ? titleAt('controls') : sc };
    case 'sound':
      if (a === 'up' || a === 'down') return { screen: { s: 'sound', cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), SOUND_ITEMS.length) } };
      if (a === 'back' || (a === 'ok' && sc.cursor === 0)) return { screen: { s: 'controls', cursor: 2 } };
      return { screen: sc, effect: { t: 'sound', step: a === 'ok' ? SOUND_STEPS[sc.cursor]! : { what: SOUND_STEPS[sc.cursor]!.what, by: a === 'right' ? 1 : -1 } } };
    case 'pad': // a set-up under way ignores ok: the pad's own presses are answers
      if (isDone(sc.setup) && (a === 'ok' || a === 'back')) return { screen: TITLE };
      return { screen: a === 'back' ? { s: 'controls', cursor: 1 } : sc };
    case 'pilot': {
      if (a === 'left' || a === 'right') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'left' ? -1 : 1), PILOTS.length) } };
      const race = sc.course === undefined ? {} : { course: sc.course };
      if (a === 'back') return { screen: sc.course === undefined ? titleAt(sc.mode) : { s: 'race', course: sc.course, cursor: RACE_ITEMS.findIndex(i => i.go === sc.mode) } };
      if (a !== 'ok') return { screen: sc };
      const pilot = PILOTS[sc.cursor]!;
      if (sc.mode === 'solo') return { screen: sc, effect: { t: 'solo', pilot, ...race } };
      if (sc.mode === 'join') return { screen: { s: 'join', pilot, error: null } };
      const code = roomCode();
      return { screen: { s: 'host', pilot, code, ...race }, effect: { t: 'host', pilot, code, ...race } };
    }
    case 'pair': return { screen: sc }; // its keys come as `by`
    case 'host':
      if (a === 'ok') return { screen: sc, effect: { t: 'start' } };
      if (a === 'back') return { screen: { ...pilotAt('host', sc.pilot), ...(sc.course === undefined ? {} : { course: sc.course }) }, effect: { t: 'leave' } };
      return { screen: sc };
    case 'join':
      if (a !== 'back') return { screen: sc };
      return sc.connecting ? { screen: pilotAt('join', sc.pilot), effect: { t: 'leave' } } : { screen: pilotAt('join', sc.pilot) };
    case 'code':
      return { screen: a === 'back' ? titleAt('code') : sc };
  }
}

const pairAt = (race: { course?: number }): Screen => ({ s: 'pair', seats: seatsFor([]), at: [0, 2], ready: [false, false], trying: false, ...race });

/** A key on the screen where two choose: each one's own keys move and choose for them; Esc, or a pad's menu button, goes back a step. */
function both(sc: Extract<Screen, { s: 'pair' }>, code: string): Step {
  const seats = takeSeat(sc.seats, code), a = keyAction(code), who = whoPressed(seats, code), race = sc.course === undefined ? {} : { course: sc.course };
  if (seats !== sc.seats) return { screen: { ...sc, seats, ready: [false, false], trying: false } }; // a pad's first press only takes its seat
  if (a === 'back') return { screen: sc.trying ? { ...sc, ready: [false, false], trying: false } : sc.course === undefined ? titleAt('pair') : { s: 'race', course: sc.course, cursor: RACE_ITEMS.findIndex(i => i.go === 'pair') } };
  if (who < 0) return { screen: sc };
  const set = <T>(of: readonly [T, T], v: T): [T, T] => who ? [of[0], v] : [v, of[1]];
  if ((a === 'left' || a === 'right') && !sc.trying && !sc.ready[who]) {
    const by = a === 'left' ? -1 : 1, to = wrap(sc.at[who]! + by, PILOTS.length);
    return { screen: { ...sc, at: set(sc.at, to === sc.at[1 - who] ? wrap(to + by, PILOTS.length) : to) } };
  }
  if (a !== 'ok') return { screen: sc };
  const ready = set(sc.ready, true);
  if (!ready[0] || !ready[1]) return { screen: { ...sc, ready } };
  return sc.trying ? { screen: sc, effect: { t: 'pair', pilots: [PILOTS[sc.at[0]]!, PILOTS[sc.at[1]]!], seats, ...race } } : { screen: { ...sc, ready: [false, false], trying: true } };
}

/** A good word goes back to the title on Play alone, with its level chosen; a wrong one stays put. */
function levelWord(text: string): Step {
  const level = levelByCode(text);
  if (level === null) return { screen: { s: 'code', error: NOT_A_WORD } };
  return { screen: TITLE, effect: { t: 'level', level } };
}

const titleAt = (go: Mode | 'pair' | 'race' | 'code' | 'controls'): Screen => ({ s: 'title', cursor: TITLE_ITEMS.findIndex(i => i.go === go) });
const pilotAt = (mode: Mode, pilot: string): Extract<Screen, { s: 'pilot' }> => ({ s: 'pilot', mode, cursor: Math.max(0, PILOTS.indexOf(pilot)) });

function submit(sc: Extract<Screen, { s: 'join' }>, text: string): Step {
  if (sc.connecting) return { screen: sc }; // already knocking: Esc first to try another code
  const code = roomCodeFrom(text);
  if (!code) return { screen: { ...sc, error: `A room code is ${ROOM_CODE_LENGTH} letters or digits.` } };
  return { screen: { ...sc, error: null, connecting: code }, effect: { t: 'join', pilot: sc.pilot, code } };
}

/** A click on item i chooses it, as moving the cursor there and pressing Enter would. */
function click(sc: Screen, i: number, roomCode: () => string, secure: boolean): Step {
  if (sc.s === 'title' || sc.s === 'pilot' || sc.s === 'course' || sc.s === 'race' || sc.s === 'controls' || sc.s === 'sound') return step({ ...sc, cursor: i }, 'ok', roomCode, secure);
  return step(sc, 'ok', roomCode, secure);
}

// ---------- where things are (960×540), shared by the drawing and the mouse ----------

export interface Rect { x: number; y: number; w: number; h: number }
export const LAYOUT = {
  /** Menu text: font cells of this many px; rows from y0 (the title's from titleY0), dy apart. */
  px: 3, y0: 262, dy: 37, pad: 8, titleY0: 230,
  /** Pilot select: feet on this row, slots this far apart, figures drawn at this scale. */
  pilotFeet: 380, pilotDx: 180, pilotScale: 2, pilotW: 110, pilotH: 190,
  /** The host screen's one item, the controls screen's first; the sound screen's, each its middle and row. */
  hostItemY: 440, backY: 390, sound: [[480, 240], [270, 285], [270, 322], [690, 285], [690, 322], [480, 367]] as const,
};

/** Where a finger goes back: beside the game's name, where the screen has no such item. */
export const BACK: Rect = { x: 14, y: 22, w: 170, h: 84 };
export const goesBack = (sc: Screen) => using.touch && sc.s !== 'title' && !itemLabels(sc).includes('Back');
/** The items as tiles for a finger; two at one computer need two keyboards or pads, so touch does without that one (no size). */
function touchRects(sc: Screen, n: number): Rect[] {
  const some = (items: readonly { go: string }[], cols: number, box: Rect) => { const at = tiles(items.filter(i => i.go !== 'pair').length, cols, box); return items.map(i => i.go === 'pair' ? { x: 0, y: 0, w: 0, h: 0 } : at.shift()!); };
  switch (sc.s) {
    case 'title': return some(TITLE_ITEMS, 2, { x: 112, y: 224, w: 736, h: 250 });
    case 'race': return some(RACE_ITEMS, 2, { x: 112, y: 250, w: 736, h: 110 });
    case 'course': return tiles(n, 3, { x: 22, y: 250, w: 916, h: 190 });
    case 'controls': return tiles(n, 3, { x: 22, y: 396, w: 916, h: 84 });
    case 'sound': { const at = tiles(n, 3, { x: 22, y: 212, w: 916, h: 180 }); return [0, 1, 2, 4, 5, 3].map(i => at[i]!); } // a row for each volume
    default: return tiles(n, 1, { x: 320, y: 390, w: 320, h: 80 }); // the host's one
  }
}

const textRect = (label: string, y: number, x = 480): Rect => {
  const { px, pad } = LAYOUT, w = textWidth(label, px) + 2 * pad;
  return { x: x - w / 2, y: y - pad, w, h: textHeight(px) + 2 * pad };
};
export const pilotX = (i: number) => 480 + (i - (PILOTS.length - 1) / 2) * LAYOUT.pilotDx;

/** Labels of the items a screen offers, in order (the pilot screen's items are the pilots). */
export function itemLabels(sc: Screen): string[] {
  switch (sc.s) {
    case 'title': return TITLE_ITEMS.map(i => i.label);
    case 'course': return RACES.map(c => c.name);
    case 'race': return RACE_ITEMS.map(i => i.label);
    case 'pilot': return PILOTS;
    case 'host': return ['Start alone'];
    case 'controls': return CONTROLS_ITEMS;
    case 'sound': return SOUND_ITEMS;
    case 'join': case 'code': case 'pad': case 'pair': return []; // the code box and its button are HTML; the pad answers; two choose with their own keys
  }
}

export function itemRects(sc: Screen): Rect[] {
  const L = LAYOUT, labels = itemLabels(sc);
  if (sc.s === 'pilot') return labels.map((_, i) => ({ x: pilotX(i) - L.pilotW / 2, y: L.pilotFeet - L.pilotH, w: L.pilotW, h: L.pilotH + 40 }));
  if (using.touch && labels.length) return touchRects(sc, labels.length);
  if (sc.s === 'host') return [textRect(labels[0]!, L.hostItemY)];
  if (sc.s === 'controls') return labels.map((l, i) => textRect(l, L.backY + i * L.dy));
  if (sc.s === 'sound') return labels.map((l, i) => textRect(l, L.sound[i]![1], L.sound[i]![0]));
  return labels.map((l, i) => textRect(l, (sc.s === 'title' ? L.titleY0 : L.y0) + i * L.dy));
}

/** The item under a point in canvas pixels, or null. */
export function hitItem(sc: Screen, x: number, y: number): number | null {
  const i = itemRects(sc).findIndex(r => within(r, x, y));
  return i < 0 ? null : i;
}

/** What a screen reader hears for each screen (the canvas itself says nothing). */
export function describe(sc: Screen): string {
  switch (sc.s) {
    case 'title': return `${sc.error ? `${sc.error} ` : ''}${TITLE_ITEMS[sc.cursor]!.label}, ${sc.cursor + 1} of ${TITLE_ITEMS.length}. Up and Down to move, Enter to choose.`;
    case 'course': return `Race course: ${RACES[sc.cursor]!.name}, ${sc.cursor + 1} of ${RACES.length}. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'race': return `${sc.error ? `${sc.error} ` : ''}${RACES[sc.course]!.name}. ${RACE_ITEMS[sc.cursor]!.label}, ${sc.cursor + 1} of ${RACE_ITEMS.length}. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'pilot': return `Pilot ${PILOT_NAMES[sc.cursor]}, ${sc.cursor + 1} of ${PILOTS.length}. Left and Right to choose, Enter to fly, Escape to go back.`;
    case 'pair': return `${sc.trying ? 'Hold pedal and lean, both of you, then press your stone key' : 'Choose your pilots'}. ${sc.at.map((p, i) => `Pilot ${i + 1}, ${PILOT_NAMES[p]}: ${sc.ready[i] ? 'ready' : `${stoneKey(sc.seats[i]!)} when ready`}`).join('. ')}. Escape goes back.`;
    case 'host': return `Room code ${[...sc.code].join(' ')}. Waiting for player 2. Enter starts alone, Escape goes back.`;
    case 'join': return sc.connecting ? `Connecting to room ${[...sc.connecting].join(' ')}... Escape to leave.` : sc.error ?? `Type the ${ROOM_CODE_LENGTH}-character room code and press Enter.`;
    case 'code': return sc.error ?? 'Type a level word and press Enter.';
    case 'controls': return using.touch ? `Controls. ${CONTROLS_TOUCH.map(row => row.join(': ')).join('. ')}.` : `Controls. ${CONTROLS.map(([what, left, right]) => `${what}: ${left === right ? left : `${left} or ${right}`}`).join('. ')}. ${EITHER_SIDE}. Escape goes back. ${CONTROLS_ITEMS[sc.cursor]}, ${sc.cursor + 1} of ${CONTROLS_ITEMS.length}.`;
    case 'sound': return `Sound. ${SOUND_ITEMS[sc.cursor]}, ${sc.cursor + 1} of ${SOUND_ITEMS.length}. Up and Down to move, Enter to choose, Left and Right for softer and louder, M anywhere for on and off, Escape to go back. Credits: ${CREDIT_LINES.join('. ')}.`;
    case 'pad': return `${padLines(sc.setup).join(' ')} Escape goes back.`;
  }
}

/** What the gamepad screen says: what to do now, and a line under it. */
export function padLines(s: Setup): [now: string, more: string] {
  if (isDone(s)) return ['Your gamepad is ready.', 'In menus, Pedal and Unwind move, Stone chooses.'];
  if (s.pad === null) return ['Press any button on the gamepad', s.note || 'A browser hides a gamepad until a button is pressed.'];
  if (s.held) return ['Let go of everything', s.note];
  return [`Press ${PAD_ACTIONS[s.got.length]!.ask}`, `${s.got.length + 1} of ${PAD_ACTIONS.length}. ${s.note}`.trim()];
}
