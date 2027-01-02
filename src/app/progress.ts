import { LEVELS } from '../level/levels';
import { PILOTS, type Resume } from './menu';
import { Saved, savedObject, type Box } from './saved';

/**
 * The furthest level reached in this browser (from 0), the last one played, and the pilot who flew alone last. Two pilots at
 * one computer share it. `last` and `pilot` came later (user, 2026-12-27): older saves have neither. So did `two`: the last
 * level was played two at one computer, by `pair` (pilot 1's, pilot 2's), kept also while playing alone.
 */

/**
 * The levels have been numbered three ways, one key each. `ugh2.progress` (before the caves): the 35 levels then, numbered as
 * now. `ugh2.progress.2` (2026-12-31 to 2027-01-02): the caves at 28 to 34, between winter and the volcano. This key: the caves
 * last, after the volcano. The older keys are only read, and only while this one is missing or broken: an old build in an open
 * tab may still write them.
 */
export const PROGRESS_KEY = 'ugh2.progress.3';
const BETWEEN_KEY = 'ugh2.progress.2', OLD_KEY = 'ugh2.progress';
const LAST = LEVELS.length - 1;
type Pair = readonly [string, string];
interface Places { reached: number; last?: number; pilot?: string; two?: true; pair?: Pair }
const pilot = (v: unknown) => typeof v === 'string' && PILOTS.includes(v);
const isPair = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && pilot(v[0]) && pilot(v[1]) && v[0] !== v[1];

/** Where the caves stood in `ugh2.progress.2`, and how many they are. */
const CAVES_AT = 28, CAVES = 7;
/**
 * The index now of the level a save with the caves between winter and the volcano calls `n`: the same map. Who had only just
 * cleared the winter (furthest 28, the first cave then) gets the volcano next, as a new player would, so 28 stays 28 there.
 */
const fromBetween = (reached: unknown, n: number) => n < CAVES_AT || (n === CAVES_AT && reached === CAVES_AT) ? n : n < CAVES_AT + CAVES ? n + CAVES : n - CAVES;

type Read = { v: Record<string, unknown>; between: boolean };
function parse(text: string | null, older: () => { between: string | null; old: string | null }): Places {
  const now = savedObject(text);
  // the newest readable save; the caves' first builds marked theirs under the old key `caves`: numbered with the caves between
  const found: Read | null = now ? { v: now, between: false } : (() => {
    const o = older(), b = savedObject(o.between), v = b ?? savedObject(o.old);
    return v ? { v, between: b !== null || v.caves === true } : null;
  })();
  const v = found?.v;
  const level = (n: unknown, least: number) => Number.isInteger(n) && (n as number) >= least ? Math.min(found!.between ? fromBetween(v!.reached, n as number) : n as number, LAST) : undefined;
  const last = level(v?.last, 0), pair = isPair(v?.pair) ? [v.pair[0], v.pair[1]] as const : undefined;
  return {
    reached: level(v?.reached, 1) ?? 0, ...(last === undefined ? {} : { last }), ...(pilot(v?.pilot) ? { pilot: v!.pilot as string } : {}),
    ...(pair ? { pair } : {}), ...(pair && v?.two === true ? { two: true as const } : {}),
  };
}

export class Progress {
  private saved: Saved<Places>;
  constructor(storage: () => Box = () => localStorage) {
    const read = (key: string) => { try { return storage().getItem(key); } catch { return null; } }; // no storage
    this.saved = new Saved(PROGRESS_KEY, text => parse(text, () => ({ between: read(BETWEEN_KEY), old: read(OLD_KEY) })), storage);
  }
  get reached() { return this.saved.get().reached; }
  /** The level to continue at, or null with nothing saved: the last one played, or in an older save the furthest. */
  get last(): number | null { const p = this.saved.get(); return p.last ?? (p.reached > 0 ? p.reached : null); }
  /** Who flew alone last; the first pilot if nobody has. */
  get pilot() { return this.saved.get().pilot ?? PILOTS[0]!; }
  /** Was the last level played two at one computer? */
  get two() { return this.saved.get().two === true; }
  /** The pilots who last flew two at one computer, if any did. */
  get pair(): Pair | undefined { return this.saved.get().pair; }
  /** A level has begun: it is the last one played. `who`: flown alone (or as one pilot online) by this pilot, or two at one computer by these. */
  played(at: number, who?: string | Pair) {
    const { two: _, ...p } = this.saved.get(), pair = typeof who === 'object' && isPair(who) ? who : null;
    this.saved.set({ ...p, last: Math.min(at, LAST), ...(typeof who === 'string' && pilot(who) ? { pilot: who } : {}), ...(pair ? { pair, two: true } : {}) });
  }
  /** A level has been cleared: the next one is the last played and is reached. Reached never lowers; after the last level it stays there. */
  cleared(at: number) { const next = Math.min(at + 1, LAST), p = this.saved.get(); this.saved.set({ ...p, reached: Math.max(p.reached, next), last: next }); }
}

/**
 * What the title's Continue offers, none before anything was played; `level`: a level asked for in the address instead.
 * Two at one computer only where that can be played: not on a touch screen (its title has no such item), where it flies alone.
 */
export function resumeFor(p: Progress, touch: boolean, level?: number): Resume | undefined {
  const at = level || p.last, pair = p.pair;
  return at === null ? undefined : { level: at, pilot: p.pilot, ...(pair ? { pair } : {}), ...(p.two && !touch ? { two: true as const } : {}) };
}
