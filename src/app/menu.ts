import { levelByCode } from '../level/codes';
import { LEVELS } from '../level/levels';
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
type StartGo = 'continue' | 'furthest' | 'new' | 'word';
/** The level saved to continue at, and who flew it alone last: one press on the title goes on. */
/** Continue: the level, who flew it alone last, who flew two at one computer last (`pair`), and whether the last level was played so (`two`). */
export interface Resume { level: number; pilot: string; pair?: readonly [string, string]; two?: true }
export const TITLE_ITEMS: readonly { label: string; go: 'solo' | 'online' | 'pair' | 'race' | 'controls' }[] = [
  { label: 'Play alone', go: 'solo' }, { label: 'Online co-op', go: 'online' }, { label: 'Two players, one computer', go: 'pair' }, { label: 'Race', go: 'race' }, { label: 'Settings', go: 'controls' },
];
export const ONLINE_ITEMS: readonly { label: string; sub: string; go: 'host' | 'join' }[] = [
  { label: 'Invite a friend', sub: 'You get a link to send', go: 'host' }, { label: 'Join with a room code', sub: 'Your friend has told you theirs', go: 'join' },
];
/** Who can choose where to start: alone, as the host of a room, or two here. */
export type Starter = 'solo' | 'host' | 'pair';
export const levelLine = (level: number) => `Level ${level + 1}, ${LEVELS[level]!.name}`;
/** Where to start; `reached`: the furthest level reached (from 0); `last`: the last one played, null for none (an older save: the furthest). */
export const startItems = (reached: number, last: number | null = reached > 0 ? reached : null): readonly { label: string; sub: string; go: StartGo }[] => [
  ...(last !== null ? [{ label: `Continue: level ${last + 1}`, sub: LEVELS[last]!.name, go: 'continue' as const }] : []),
  // replaying an early level never hides how far they got
  ...(last !== null && reached > last ? [{ label: `Highest level: ${reached + 1}`, sub: LEVELS[reached]!.name, go: 'furthest' as const }] : []),
  { label: last !== null ? 'New game' : 'Start', sub: last !== null ? 'Level 1. You lose your nuggets and gear' : levelLine(0), go: 'new' },
  { label: 'Enter a level code', sub: 'Every cleared level gives one', go: 'word' },
];
/** How to race: alone, as the host of a room, or two here. */
export const RACE_ITEMS: readonly { label: string; go: Starter }[] = [{ label: 'Against the clock', go: 'solo' }, { label: 'Against a friend', go: 'host' }, { label: 'Two players, one computer', go: 'pair' }];
export const NOT_A_WORD = "That's not a level code.";
/** One kind of code typed where the other belongs. */
export const LOOKS_LIKE_ROOM = 'That looks like a room code: go to Online co-op, Join with a room code.', LOOKS_LIKE_WORD = 'That is a level code: go to Play alone, Enter a level code.';
/** What the host reads after Share link; 'cancelled' changes nothing. */
export type Shared = 'sent' | 'copied' | 'refused' | 'cancelled';
export const SHARED: Record<Exclude<Shared, 'cancelled'>, string> = { sent: 'Link shared.', copied: 'Link copied: paste it to your friend.', refused: 'Copy this link and send it:' };
/** Co-op hashes the room code with the browser's crypto, which only https pages and localhost may use. */
export const NEEDS_HTTPS = 'Co-op needs https or localhost; this page is plain http.';
/** What each key does: the left pilot's key and the right pilot's (KEY_SETS). */
export const CONTROLS: readonly [what: string, left: string, right: string][] = [
  ['Pedal', 'W', 'Up'], ['Lean', 'A D', 'Left Right'], ['Down: fall faster', 'S', 'Down'], ['Stone: take, drop, throw', 'Space', 'Enter'],
  ['Use workshop gear', 'Left Shift', 'Right Shift'], ['Menu', 'Esc', 'Esc'],
];
/** The same with the buttons on a touch screen. */
export const CONTROLS_TOUCH: readonly [what: string, how: string][] = [
  ['Pedal', 'Big button, right thumb'], ['Lean', 'Arrows, left thumb'], ['Down: fall faster', 'Down arrow'], ['Stone: take, drop, throw', 'Stone button'],
  ['Use workshop gear', 'Button with its picture'], ['Menu', 'Two bars at the top'],
];
export const EITHER_SIDE = 'Alone, use either side or both';
export const CONTROLS_ITEMS = ['Back', 'Set up a gamepad', 'Sound and music'];
export const SOUND_ITEMS = ['Back', 'Sound louder', 'Sound softer', 'Music louder', 'Music softer', 'All on or off'];
/** What Enter does on each of them; Left and Right work the same volume. */
const SOUND_STEPS: readonly VolumeStep[] = [{ what: 'volume', by: 0 }, { what: 'volume', by: 1 }, { what: 'volume', by: -1 }, { what: 'music', by: 1 }, { what: 'music', by: -1 }, { what: 'volume', by: 0 }];
/** The sounds whose licence asks for a credit, as lines of the sound screen. */
export const CREDIT_LINES = [...CREDITS.map(c => `'${c.title}' by ${c.author}, ${c.url.replace(/^https:\/\/|\/$/g, '')} (${c.licence.slice(-3)})`), 'All changed. CC BY 3.0, 4.0: creativecommons.org/licenses/by/3.0, /by/4.0'];

/** What will be flown: `course`: which of RACES, if it is a race; else the `level` (from 0), whether a level word chose it, and whether it is a new game, flown with empty purses. */
export interface Flight { course?: number; level?: number; word?: true; fresh?: true }
export type Screen =
  /** `error`: why the chosen item cannot be used here. */
  /** `resume`: there is a level to continue at, the first item. */
  | { s: 'title'; cursor: number; resume?: Resume }
  | { s: 'controls'; cursor: number }
  | { s: 'sound'; cursor: number }
  /** Setting a gamepad up: each action is asked for once. */
  | { s: 'pad'; setup: Setup }
  | { s: 'online'; cursor: number; error?: string }
  | { s: 'start'; mode: Starter; cursor: number; reached: number; last?: number | null }
  | { s: 'code'; mode: Starter; error: string | null }
  | { s: 'course'; cursor: number }
  | { s: 'race'; course: number; cursor: number; error?: string }
  /** `invited`: the room of the link that led here. */
  | { s: 'pilot'; mode: Mode; cursor: number; invited?: string } & Flight
  /** Two on this computer choose at once: `at`: each one's pilot, never the same; `ready`: chosen, or while `trying` their keys together, done with that. */
  /** `resumed`: opened by the title's Continue, where Back returns. */
  | { s: 'pair'; seats: Seats; at: readonly [number, number]; ready: readonly [boolean, boolean]; trying: boolean; resumed?: true } & Flight
  /** `shared`: what came of the last Share link. */
  | { s: 'host'; pilot: string; code: string; cursor: number; shared?: Exclude<Shared, 'cancelled'> } & Flight
  /** `connecting`: the room code sent, waiting for its host's welcome. */
  | { s: 'join'; pilot: string; error: string | null; connecting?: string; invited?: string };

export type Key = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';
/** `by`: a key itself, where it matters whose it is; 'pad': set a gamepad up; `learnt`: how far that is; `invite`: a link's room code; `shared`: what came of sharing. */
export type Action = Key | 'pad' | { invite: string } | { shared: Shared } | { by: string } | { click: number } | { submit: string } | { learnt: Setup };

export type Effect =
  | { t: 'solo'; pilot: string } & Flight
  | { t: 'pair'; pilots: [string, string]; seats: Seats } & Flight
  /** Open a room with this code and wait on the host screen. */
  | { t: 'host'; pilot: string; code: string } & Flight
  /** Start the hosted game now, with or without player 2. */
  | { t: 'start' }
  /** Close the room opened by 'host', or stop joining one. */
  | { t: 'leave' }
  | { t: 'join'; pilot: string; code: string }
  /** Send the friend a link to this room; the outcome comes back as `shared`. */
  | { t: 'share'; code: string }
  /** Pilot 1 (0) or 2 (1) here changes between the golden and the wooden copter, once the golden one is theirs. */
  | { t: 'copter'; who: 0 | 1 }
  /** A step louder or softer, or on and off. */
  | { t: 'sound'; step: VolumeStep }
  /** Keep this gamepad's set-up. */
  | { t: 'pad'; id: string; map: PadMap };

export interface Step { screen: Screen; effect?: Effect }

export const TITLE: Screen = { s: 'title', cursor: 0 };
/** The title, on its first item; with a level to continue at, that is Continue. */
export const titleFor = (resume?: Resume): Screen => resume ? { s: 'title', cursor: 0, resume } : TITLE;
type TitleGo = typeof TITLE_ITEMS[number]['go'] | 'resume';
/** The title's items: Continue first when there is a level to continue at. */
export const titleItems = (sc: { resume?: Resume }): readonly { label: string; go: TitleGo; sub?: string }[] =>
  sc.resume ? [{ label: `Continue: level ${sc.resume.level + 1}`, sub: `${LEVELS[sc.resume.level]!.name}${sc.resume.two ? ', 2 players' : ''}`, go: 'resume' }, ...TITLE_ITEMS] : TITLE_ITEMS;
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

const chosen = ({ course, level, word, fresh }: Flight): Flight => ({ ...(course === undefined ? {} : { course }), ...(level === undefined ? {} : { level }), ...(word ? { word } : {}), ...(fresh ? { fresh } : {}) });

/** `secure`: the page may use the browser's crypto (https or localhost); co-op needs it. `reached`: the furthest level reached in this browser (from 0); `resume`: the level to continue at, if any. */
export function step(sc: Screen, a: Action, roomCode: () => string = newRoomCode, secure = true, reached = 0, resume?: Resume): Step {
  const last = resume ? { last: resume.level } : {}, titleAt = (go: TitleGo) => ({ ...titleFor(resume), cursor: Math.max(0, titleItems({ resume }).findIndex(i => i.go === go)) }) as Screen;
  if (a === 'pad') return { screen: { s: 'pad', setup: begin() } };
  if (typeof a === 'object') {
    // a click on an item chooses it, as moving the cursor there and pressing Enter would
    if ('click' in a) return step('cursor' in sc ? { ...sc, cursor: a.click } : sc, 'ok', roomCode, secure, reached, resume);
    if ('learnt' in a) return { screen: { s: 'pad', setup: a.learnt }, ...(isDone(a.learnt) ? { effect: { t: 'pad', id: a.learnt.id, map: a.learnt.got } } : {}) };
    if ('by' in a) return sc.s === 'pair' ? both(sc, a.by, reached, resume) : { screen: sc };
    if ('shared' in a) return { screen: sc.s === 'host' && a.shared !== 'cancelled' ? { ...sc, shared: a.shared } : sc };
    if ('invite' in a) return (sc.s === 'host' && sc.code === a.invite) || (sc.s === 'join' && sc.connecting === a.invite) ? { screen: sc } : { // there already
       screen: secure ? { s: 'pilot', mode: 'join', cursor: 0, invited: a.invite } : { ...onlineAt('join'), error: NEEDS_HTTPS }, ...(sc.s === 'host' || (sc.s === 'join' && sc.connecting) ? { effect: { t: 'leave' } } : {}),
    };
    return sc.s === 'join' ? submit(sc, a.submit) : sc.s === 'code' ? levelWord(sc, a.submit, resume?.pair) : { screen: sc };
  }
  switch (sc.s) {
    case 'title': {
      const items = titleItems(sc);
      if (a === 'up' || a === 'down') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), items.length) } };
      if (a === 'ok') {
        const go = items[sc.cursor]!.go;
        // Continue is for one pilot alone, with the one who flew alone last: no pilot screen
        // two at one computer: their screen with both pilots chosen, each getting ready with their own key
        if (go === 'resume' && sc.resume!.two) return { screen: { ...pilotsFor('pair', { level: sc.resume!.level }, sc.resume!.pair), resumed: true } as Screen };
        if (go === 'resume') return { screen: sc, effect: { t: 'solo', pilot: sc.resume!.pilot, level: sc.resume!.level } };
        return { screen: go === 'race' ? { s: 'course', cursor: 0 } : go === 'online' ? { s: 'online', cursor: 0 } : go === 'controls' ? { s: 'controls', cursor: 0 } : { s: 'start', mode: go, cursor: 0, reached, ...last } };
      }
      return { screen: sc };
    }
    case 'online':
      if (a === 'up' || a === 'down') return { screen: { s: 'online', cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), ONLINE_ITEMS.length) } };
      if (a === 'ok' && !secure) return { screen: { ...sc, error: NEEDS_HTTPS } };
      if (a === 'ok') return { screen: ONLINE_ITEMS[sc.cursor]!.go === 'join' ? { s: 'pilot', mode: 'join', cursor: 0 } : { s: 'start', mode: 'host', cursor: 0, reached, ...last } };
      return { screen: a === 'back' ? titleAt('online') : sc };
    case 'start': {
      const items = startItems(sc.reached, sc.last);
      if (a === 'up' || a === 'down') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), items.length) } };
      if (a === 'back') return { screen: sc.mode === 'host' ? onlineAt('host') : titleAt(sc.mode) };
      if (a !== 'ok') return { screen: sc };
      const go = items[sc.cursor]!.go;
      return { screen: go === 'word' ? { s: 'code', mode: sc.mode, error: null } : pilotsFor(sc.mode, go === 'new' ? { level: 0, fresh: true } : { level: go === 'furthest' ? sc.reached : startLevel(sc) }, resume?.pair) };
    }
    case 'course':
      if (a === 'up' || a === 'down') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), RACES.length) } };
      return { screen: a === 'ok' ? { s: 'race', course: sc.cursor, cursor: 0 } : a === 'back' ? titleAt('race') : sc };
    case 'race':
      if (a === 'up' || a === 'down') return { screen: { s: 'race', course: sc.course, cursor: wrap(sc.cursor + (a === 'up' ? -1 : 1), RACE_ITEMS.length) } };
      if (a === 'ok') { const mode = RACE_ITEMS[sc.cursor]!.go; return { screen: mode === 'host' && !secure ? { ...sc, error: NEEDS_HTTPS } : pilotsFor(mode, { course: sc.course }, resume?.pair) }; }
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
      if (isDone(sc.setup) && (a === 'ok' || a === 'back')) return { screen: titleFor(resume) };
      return { screen: a === 'back' ? { s: 'controls', cursor: 1 } : sc };
    case 'pilot': {
      if (a === 'left' || a === 'right') return { screen: { ...sc, cursor: wrap(sc.cursor + (a === 'left' ? -1 : 1), PILOTS.length) } };
      if (a === 'back') return { screen: sc.invited ? titleFor(resume) : sc.mode === 'join' ? onlineAt('join') : before(sc.mode, sc, reached, resume) };
      if (a === 'up' || a === 'down') return { screen: sc, effect: { t: 'copter', who: 0 } };
      if (a !== 'ok') return { screen: sc };
      const pilot = PILOTS[sc.cursor]!;
      if (sc.mode === 'solo') return { screen: sc, effect: { t: 'solo', pilot, ...chosen(sc) } };
      if (sc.mode === 'join') return sc.invited ? submit({ s: 'join', pilot, error: null, invited: sc.invited }, sc.invited) : { screen: { s: 'join', pilot, error: null } };
      const code = roomCode();
      return { screen: { s: 'host', pilot, code, cursor: 0, ...chosen(sc) }, effect: { t: 'host', pilot, code, ...chosen(sc) } };
    }
    case 'pair': return { screen: sc }; // its keys come as `by`
    case 'host':
      if (a === 'up' || a === 'down' || a === 'left' || a === 'right') return { screen: { ...sc, cursor: 1 - sc.cursor } };
      if (a === 'ok') return { screen: sc, effect: sc.cursor ? { t: 'start' } : { t: 'share', code: sc.code } };
      return { screen: { ...pilotAt('host', sc.pilot), ...chosen(sc) }, effect: { t: 'leave' } };
    case 'join':
      if (a !== 'back') return { screen: sc };
      return { screen: { ...pilotAt('join', sc.pilot), ...(sc.invited ? { invited: sc.invited } : {}) }, ...(sc.connecting ? { effect: { t: 'leave' } } : {}) };
    case 'code':
      return { screen: a === 'back' ? startAt(sc.mode, 'word', reached, resume) : sc };
  }
}

/** Where the pilots for this flight are chosen. */
/** `pair`: last time's two pilots, chosen at first (else the first and third). */
const pilotsFor = (mode: Starter, flight: Flight, pair?: readonly [string, string]): Screen => mode === 'pair'
  ? { s: 'pair', seats: seatsFor([]), at: pair ? [PILOTS.indexOf(pair[0]), PILOTS.indexOf(pair[1])] : [0, 2], ready: [false, false], trying: false, ...flight }
  : { s: 'pilot', mode, cursor: 0, ...flight };
/** The level Continue on the start screen goes to. */
const startLevel = (sc: Extract<Screen, { s: 'start' }>) => sc.last === undefined ? sc.reached : sc.last ?? 0;
const startAt = (mode: Starter, go: StartGo, reached: number, resume?: Resume): Screen => {
  const sc = { s: 'start', mode, cursor: 0, reached, ...(resume ? { last: resume.level } : {}) } as const;
  return { ...sc, cursor: Math.max(0, startItems(reached, sc.last).findIndex(i => i.go === go)) };
};
/** The screen before the pilots', on the item that led to them. */
const before = (mode: Starter, { course, level, word, fresh }: Flight, reached: number, resume?: Resume): Screen =>
  course !== undefined ? { s: 'race', course, cursor: RACE_ITEMS.findIndex(i => i.go === mode) } : word ? { s: 'code', mode, error: null }
    : startAt(mode, fresh ? 'new' : level === (resume?.level ?? reached) ? 'continue' : 'furthest', reached, resume);

/** A key on the screen where two choose: each one's own keys move and choose for them; Esc, or a pad's menu button, goes back a step. */
function both(sc: Extract<Screen, { s: 'pair' }>, code: string, reached: number, resume?: Resume): Step {
  const seats = takeSeat(sc.seats, code), a = keyAction(code), who = whoPressed(seats, code);
  if (seats !== sc.seats) return { screen: { ...sc, seats, ready: [false, false], trying: false } }; // a pad's first press only takes its seat
  if (a === 'back') return { screen: sc.trying ? { ...sc, ready: [false, false], trying: false } : sc.resumed ? titleFor(resume) : before('pair', sc, reached, resume) };
  if (who < 0) return { screen: sc };
  const set = <T>(of: readonly [T, T], v: T): [T, T] => who ? [of[0], v] : [v, of[1]];
  if ((a === 'left' || a === 'right') && !sc.trying && !sc.ready[who]) {
    const by = a === 'left' ? -1 : 1, to = wrap(sc.at[who]! + by, PILOTS.length);
    return { screen: { ...sc, at: set(sc.at, to === sc.at[1 - who] ? wrap(to + by, PILOTS.length) : to) } };
  }
  if ((a === 'up' || a === 'down') && !sc.trying && !sc.ready[who]) return { screen: sc, effect: { t: 'copter', who: who as 0 | 1 } };
  if (a !== 'ok') return { screen: sc };
  const ready = set(sc.ready, true);
  if (!ready[0] || !ready[1]) return { screen: { ...sc, ready } };
  return sc.trying ? { screen: sc, effect: { t: 'pair', pilots: [PILOTS[sc.at[0]]!, PILOTS[sc.at[1]]!], seats, ...chosen(sc) } } : { screen: { ...sc, ready: [false, false], trying: true } };
}

/** A good word goes straight on to the pilots; a wrong one stays put. */
function levelWord(sc: Extract<Screen, { s: 'code' }>, text: string, pair?: readonly [string, string]): Step {
  const level = levelByCode(text);
  return { screen: level === null ? { ...sc, error: roomCodeFrom(text) ? LOOKS_LIKE_ROOM : NOT_A_WORD } : pilotsFor(sc.mode, { level, word: true }, pair) };
}

const onlineAt = (go: 'host' | 'join'): Extract<Screen, { s: 'online' }> => ({ s: 'online', cursor: ONLINE_ITEMS.findIndex(i => i.go === go) });
const pilotAt = (mode: Mode, pilot: string): Extract<Screen, { s: 'pilot' }> => ({ s: 'pilot', mode, cursor: Math.max(0, PILOTS.indexOf(pilot)) });

function submit(sc: Extract<Screen, { s: 'join' }>, text: string): Step {
  if (sc.connecting) return { screen: sc }; // already knocking: Esc first to try another code
  if (!sc.invited && levelByCode(text) !== null) return { screen: { ...sc, error: LOOKS_LIKE_WORD } };
  const code = roomCodeFrom(text);
  if (!code) return { screen: { ...sc, error: `A room code is ${ROOM_CODE_LENGTH} letters or digits.` } };
  return { screen: { ...sc, error: null, connecting: code }, effect: { t: 'join', pilot: sc.pilot, code } };
}

// ---------- where things are (960×540), shared by the drawing and the mouse ----------

export interface Rect { x: number; y: number; w: number; h: number }
export const LAYOUT = {
  /** Menu text: font cells of this many px; rows from y0, dy apart. */
  px: 3, y0: 262, dy: 37, pad: 8,
  /** Pilot select: feet on this row, slots this far apart, figures drawn at this scale. */
  pilotFeet: 380, pilotDx: 180, pilotScale: 2, pilotW: 110, pilotH: 190,
  /** The controls screen's first item; the sound screen's, each its middle and row. */
  backY: 390, sound: [[480, 240], [270, 285], [270, 322], [690, 285], [690, 322], [480, 367]] as const,
};

/** For each pilot here: does the golden copter fly (true) or the wooden one (false)? Null: no golden one yet. */
export type Copters = readonly (boolean | null)[];
export const copterWord = (golden: boolean) => golden ? 'Golden copter' : 'Wooden copter';
/** Where a finger or the mouse changes the copter on the pilot screen. */
export const SWAP: Rect = { x: 340, y: 426, w: 280, h: 54 };
export const swaps = (sc: Screen, copters: Copters) => sc.s === 'pilot' && copters[0] != null;

/** Where a finger goes back: beside the game's name, where the screen has no such item. */
export const BACK: Rect = { x: 14, y: 22, w: 170, h: 84 };
export const goesBack = (sc: Screen) => using.touch && sc.s !== 'title' && !itemLabels(sc).includes('Back');
/** The items as tiles for a finger; two at one computer need two keyboards or pads, so touch does without that one (no size). */
function touchRects(sc: Screen, n: number): Rect[] {
  const none = { x: 0, y: 0, w: 0, h: 0 };
  switch (sc.s) {
    case 'title': {
      if (sc.resume) { const [go, solo, online] = tiles(3, 1, { x: 112, y: 158, w: 736, h: 239 }), [race, more] = tiles(2, 2, { x: 112, y: 407, w: 736, h: 73 }); return [go!, solo!, online!, none, race!, more!]; }
      const [solo, online, , ] = tiles(3, 1, { x: 112, y: 222, w: 736, h: 252 }), [race, more] = tiles(2, 2, { x: 112, y: 398, w: 736, h: 76 }); return [solo!, online!, none, race!, more!];
    }
    case 'race': { const [clock, friend] = tiles(2, 1, { x: 112, y: 246, w: 736, h: 166 }); return [clock!, friend!, none]; }
    case 'start': case 'online': return tiles(n, n > 3 ? 2 : 1, { x: 112, y: 204, w: 736, h: n > 2 ? 270 : 190 }); // four (Continue, Furthest, ...) in two columns
    case 'host': { const [share, , alone] = tiles(3, 3, { x: 142, y: 326, w: 676, h: 78 }); return [{ ...share!, w: alone!.x - share!.x - 10 }, alone!]; }
    case 'course': return tiles(n, 3, { x: 22, y: 250, w: 916, h: 190 });
    case 'controls': return tiles(n, 3, { x: 22, y: 396, w: 916, h: 84 });
    case 'sound': { const at = tiles(n, 3, { x: 22, y: 212, w: 916, h: 180 }); return [0, 1, 2, 4, 5, 3].map(i => at[i]!); } // a row for each volume
    default: return [];
  }
}

/** Screens whose first item is the usual choice have it on a plate, the largest thing there: its row and height, then the first row under it and the step, for keys and mouse. */
const LEAD: Partial<Record<Screen['s'], readonly [y: number, h: number, rest: number, dy: number]>> = { title: [236, 54, 316, 44], online: [206, 80, 318, 0], start: [206, 80, 318, 66], race: [252, 54, 332, 44], host: [324, 54, 442, 0] };
/** The title with Continue on top, and Play alone with Furthest too: the rest closer together. */
const RESUMED = [168, 74, 260, 40] as const, FURTHEST = [202, 70, 290, 60] as const;
const leadOf = (sc: Screen) => sc.s === 'title' && sc.resume ? RESUMED : sc.s === 'start' && startItems(sc.reached, sc.last).length > 3 ? FURTHEST : LEAD[sc.s];
export const leads = (sc: Screen) => sc.s in LEAD;
/** What the items of a screen say in small under their labels. */
export const itemSubs = (sc: Screen): readonly string[] => sc.s === 'online' ? ONLINE_ITEMS.map(i => i.sub) : sc.s === 'start' ? startItems(sc.reached, sc.last).map(i => i.sub)
  : sc.s === 'title' ? titleItems(sc).map(i => i.sub ?? '') : [];

const textRect = (label: string, y: number, x = 480): Rect => {
  const { px, pad } = LAYOUT, w = textWidth(label, px) + 2 * pad;
  return { x: x - w / 2, y: y - pad, w, h: textHeight(px) + 2 * pad };
};
export const pilotX = (i: number) => 480 + (i - (PILOTS.length - 1) / 2) * LAYOUT.pilotDx;

/** Labels of the items a screen offers, in order (the pilot screen's items are the pilots). */
export function itemLabels(sc: Screen): string[] {
  switch (sc.s) {
    case 'title': return titleItems(sc).map(i => i.label);
    case 'online': return ONLINE_ITEMS.map(i => i.label);
    case 'start': return startItems(sc.reached, sc.last).map(i => i.label);
    case 'course': return RACES.map(c => c.name);
    case 'race': return RACE_ITEMS.map(i => i.label);
    case 'pilot': return PILOTS;
    case 'host': return ['Share link', 'Start alone'];
    case 'controls': return CONTROLS_ITEMS;
    case 'sound': return SOUND_ITEMS;
    case 'join': case 'code': case 'pad': case 'pair': return []; // the code box and its button are HTML; the pad answers; two choose with their own keys
  }
}

export function itemRects(sc: Screen): Rect[] {
  const L = LAYOUT, labels = itemLabels(sc);
  if (sc.s === 'pilot') return labels.map((_, i) => ({ x: pilotX(i) - L.pilotW / 2, y: L.pilotFeet - L.pilotH, w: L.pilotW, h: L.pilotH + 40 }));
  if (using.touch && labels.length) return touchRects(sc, labels.length);
  const lead = leadOf(sc);
  if (lead) {
    const [y, h, rest, dy] = lead, subs = itemSubs(sc);
    return labels.map((l, i) => {
      if (!i) return { x: 250, y, w: 460, h };
      const r = textRect(l, rest + (i - 1) * dy), w = Math.max(r.w, textWidth(subs[i] ?? '', 2) + 2 * L.pad);
      return { x: 480 - w / 2, y: r.y, w, h: r.h + (subs[i] ? 22 : 0) };
    });
  }
  if (sc.s === 'controls') return labels.map((l, i) => textRect(l, L.backY + i * L.dy));
  if (sc.s === 'sound') return labels.map((l, i) => textRect(l, L.sound[i]![1], L.sound[i]![0]));
  return labels.map((l, i) => textRect(l, L.y0 + i * L.dy));
}

/** The item under a point in canvas pixels, or null. */
export function hitItem(sc: Screen, x: number, y: number): number | null {
  const i = itemRects(sc).findIndex(r => within(r, x, y));
  return i < 0 ? null : i;
}

export const START_HEAD: Record<Starter, string> = { solo: 'Play alone', host: 'Invite a friend', pair: 'Two players, one computer' };
/** What a screen reader hears for each screen (the canvas itself says nothing). */
export function describe(sc: Screen, copters: Copters = []): string {
  const paint = (i: number) => copters[i] == null ? '' : ` ${copterWord(copters[i]!)}. Up and Down to change it.`;
  switch (sc.s) {
    case 'title': { const items = titleItems(sc), i = items[sc.cursor]!; return `${i.label}, ${i.sub ? `${i.sub}, ` : ''}${sc.cursor + 1} of ${items.length}. Up and Down to move, Enter to choose.`; }
    case 'online': return `${sc.error ? `${sc.error} ` : ''}Online co-op. ${ONLINE_ITEMS[sc.cursor]!.label}, ${sc.cursor + 1} of ${ONLINE_ITEMS.length}. ${ONLINE_ITEMS[sc.cursor]!.sub}. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'start': { const items = startItems(sc.reached, sc.last), i = items[sc.cursor]!; return `${START_HEAD[sc.mode]}. ${i.label}, ${sc.cursor + 1} of ${items.length}. ${i.sub}. Up and Down to move, Enter to choose, Escape to go back.`; }
    case 'course': return `Race course: ${RACES[sc.cursor]!.name}, ${sc.cursor + 1} of ${RACES.length}. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'race': return `${sc.error ? `${sc.error} ` : ''}${RACES[sc.course]!.name}. ${RACE_ITEMS[sc.cursor]!.label}, ${sc.cursor + 1} of ${RACE_ITEMS.length}. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'pilot': return `${sc.mode === 'join' ? 'Join a friend. ' : ''}${sc.level ? `${levelLine(sc.level)}. ` : ''}Pilot ${PILOT_NAMES[sc.cursor]}, ${sc.cursor + 1} of ${PILOTS.length}. Left and Right to choose, Enter to fly, Escape to go back.${paint(0)}`;
    case 'pair': return `${sc.trying ? 'Hold pedal and lean, both of you, then press your stone key' : 'Choose your pilots'}. ${sc.level ? `${levelLine(sc.level)}. ` : ''}${sc.at.map((p, i) => `Pilot ${i + 1}, ${PILOT_NAMES[p]}: ${sc.ready[i] ? 'ready' : `${stoneKey(sc.seats[i]!)} when ready`}.${paint(i)}`).join(' ')} Escape goes back.`;
    case 'host': return `Room code ${[...sc.code].join(' ')}. The game starts when your friend is in. ${sc.shared ? `${SHARED[sc.shared]} ` : ''}${itemLabels(sc)[sc.cursor]}, ${sc.cursor + 1} of 2. Up and Down to move, Enter to choose, Escape to go back.`;
    case 'join': return sc.connecting ? `Connecting to room ${[...sc.connecting].join(' ')}... Escape to go back.` : sc.error ?? `Room code: type the ${ROOM_CODE_LENGTH}-character code your friend gives you and press Enter.`;
    case 'code': return sc.error ?? 'Level code: type the code a cleared level gave you and press Enter.';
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
