import { LEVELS } from '../level/levels';
import { PILOTS, type Resume } from './menu';
import { Saved, savedObject, type Box } from './saved';

/**
 * The furthest level reached in this browser (from 0), the last one played, and the pilot who flew alone last. Two pilots at
 * one computer share it. `last` and `pilot` came later (user, 2026-12-27): older saves have neither. So did `two`: the last
 * level was played two at one computer, by `pair` (pilot 1's, pilot 2's), kept also while playing alone.
 */

/** The old key numbers the levels from before the caves. It is only read, and only while the new one is missing or broken: an old build in an open tab may still write it. */
export const PROGRESS_KEY = 'ugh2.progress.2';
const OLD_KEY = 'ugh2.progress';
const LAST = LEVELS.length - 1;
type Pair = readonly [string, string];
interface Places { reached: number; last?: number; pilot?: string; two?: true; pair?: Pair }
const pilot = (v: unknown) => typeof v === 'string' && PILOTS.includes(v);
const isPair = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && pilot(v[0]) && pilot(v[1]) && v[0] !== v[1];

/** Seven cave levels came in at this index (2026-12-31): the levels after it moved up by seven. */
const CAVES_AT = 28, CAVES = 7;
/**
 * The index now of the level an old save calls `n`. Who had only just cleared the winter gets the caves next, so 28 stays 28
 * there. The caves' first builds marked their saves `caves`: those are numbered as now.
 */
const levelNow = (old: Record<string, unknown>, n: number) => old.caves === true || n < CAVES_AT || (n === CAVES_AT && old.reached === CAVES_AT) ? n : n + CAVES;

function parse(text: string | null, old: () => string | null): Places {
  const now = savedObject(text), v = now ?? savedObject(old());
  const level = (n: unknown, least: number) => Number.isInteger(n) && (n as number) >= least ? Math.min(now ? n as number : levelNow(v!, n as number), LAST) : undefined;
  const last = level(v?.last, 0), pair = isPair(v?.pair) ? [v.pair[0], v.pair[1]] as const : undefined;
  return {
    reached: level(v?.reached, 1) ?? 0, ...(last === undefined ? {} : { last }), ...(pilot(v?.pilot) ? { pilot: v!.pilot as string } : {}),
    ...(pair ? { pair } : {}), ...(pair && v?.two === true ? { two: true as const } : {}),
  };
}

export class Progress {
  private saved: Saved<Places>;
  constructor(storage: () => Box = () => localStorage) {
    const old = () => { try { return storage().getItem(OLD_KEY); } catch { return null; } }; // no storage
    this.saved = new Saved(PROGRESS_KEY, text => parse(text, old), storage);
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
