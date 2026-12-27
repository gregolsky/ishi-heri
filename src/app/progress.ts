import { LEVELS } from '../level/levels';
import { PILOTS } from './menu';
import { Saved, savedObject, type Box } from './saved';

/**
 * The furthest level reached in this browser (from 0), the last one played, and the pilot who flew alone last. Two pilots at
 * one computer share it. `last` and `pilot` came later (user, 2026-12-27): older saves have neither.
 */

export const PROGRESS_KEY = 'ugh2.progress';
const LAST = LEVELS.length - 1;
interface Places { reached: number; last?: number; pilot?: string }
const level = (n: unknown, least: number) => Number.isInteger(n) && (n as number) >= least ? Math.min(n as number, LAST) : undefined;

function parse(text: string | null): Places {
  const v = savedObject(text), last = level(v?.last, 0), pilot = v?.pilot;
  return { reached: level(v?.reached, 1) ?? 0, ...(last === undefined ? {} : { last }), ...(typeof pilot === 'string' && PILOTS.includes(pilot) ? { pilot } : {}) };
}

export class Progress {
  private saved: Saved<Places>;
  constructor(storage?: () => Box) { this.saved = new Saved(PROGRESS_KEY, parse, storage); }
  get reached() { return this.saved.get().reached; }
  /** The level to continue at, or null with nothing saved: the last one played, or in an older save the furthest. */
  get last(): number | null { const p = this.saved.get(); return p.last ?? (p.reached > 0 ? p.reached : null); }
  /** Who flew alone last; the first pilot if nobody has. */
  get pilot() { return this.saved.get().pilot ?? PILOTS[0]!; }
  /** A level has begun: it is the last one played. `pilot`: flown alone (or as one pilot online) by this one. */
  played(at: number, pilot?: string) { this.saved.set({ ...this.saved.get(), last: Math.min(at, LAST), ...(pilot && PILOTS.includes(pilot) ? { pilot } : {}) }); }
  /** A level has been cleared: the next one is the last played and is reached. Reached never lowers; after the last level it stays there. */
  cleared(at: number) { const next = Math.min(at + 1, LAST), p = this.saved.get(); this.saved.set({ ...p, reached: Math.max(p.reached, next), last: next }); }
}
