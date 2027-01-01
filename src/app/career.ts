import { lost, pilotStats, type Stats } from '../core/stats';
import { Saved, savedObject, type Box } from './saved';

/** A pilot's totals over all the levels they have cleared in this browser, and the golden copter they win with the last. */

/** `time`: seconds of play. Who was rescued, drowned or fell is counted for the level, so for each of its pilots. */
export const CAREER_KEYS = ['delivered', 'rescued', 'drowned', 'fell', 'perfectLandings', 'crashes', 'fruit', 'nuggets', 'time'] as const;
export type Career = Record<typeof CAREER_KEYS[number], number> & {
  /** The day the counting began ('2026-12-27'), or '' before the first cleared level, and that level's number. */
  since: string; from: number;
  /** The last level is cleared: the golden copter is theirs. `wood`: they would rather fly the wooden one. */
  gold: boolean; wood: boolean;
};

/** Each pilot's key, beside their purse's. */
export const CAREER_1 = 'ugh2.career', CAREER_2 = 'ugh2.career2';
const MOST = 9_999_999, count = (v: unknown, most = MOST) => typeof v === 'number' && v > 0 ? Math.min(most, v) : 0;

/** What was saved, as far as it is valid: each bad part starts afresh. Never a crash. */
export function parseCareer(text: string | null): Career {
  const v = savedObject(text) ?? {}, from = Math.max(1, Math.floor(count(v.from))), day = typeof v.since === 'string' && /^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(v.since) ? v.since : '';
  return { ...Object.fromEntries(CAREER_KEYS.map(k => [k, count(v[k])])) as Record<typeof CAREER_KEYS[number], number>, since: day, from, gold: v.gold === true, wood: v.wood === true };
}

/** The most one level can add to a number: in co-op they come from the host's browser. */
const RUN = 10_000;
/** The career after a cleared level. `nuggets`: what was paid; `level`: its number; `last`: is it the last one? `day`: today. */
export function afterRun(c: Career, s: Stats, id: number, nuggets: number, level: number, last: boolean, day: string): Career {
  const run = { ...pilotStats(s, id), rescued: s.rescued, drowned: s.drowned, fell: s.fell, time: s.time, nuggets };
  return { ...c, ...Object.fromEntries(CAREER_KEYS.map(k => [k, count(c[k] + count(run[k], RUN))])), ...(c.since ? {} : { since: day, from: level }), gold: c.gold || last };
}

/** Today where the player is, as `since` has it. */
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** From when the totals count, so that nobody takes them for more: earlier flights were never written down. */
export function sinceWords(c: Career): string {
  if (!c.since) return 'Nothing counted yet';
  const [y, m, d] = c.since.split('-').map(Number);
  return `Cleared levels since ${d} ${MONTHS[m! - 1]} ${y}${c.from > 1 ? `, from level ${c.from} on` : ''}`;
}

/** The pilot's title: the first that fits. */
export function titleOf(c: Career): string {
  const n = c.delivered, gone = lost(c);
  return !n ? 'Fresh from the cave' : !gone && !c.crashes ? 'Stone-cold legend!' : c.perfectLandings >= n * 0.75 ? 'Feather-foot ace' : c.crashes >= n * 0.4 ? 'Friend of every rock'
    : c.fruit >= n * 0.4 ? 'Flying fruit bat' : c.rescued >= n * 0.2 ? 'Hero of the lake' : !gone ? 'Safe as a cave' : 'Trusty sky cabbie';
}

export class CareerStore extends Saved<Career> {
  constructor(storage?: () => Box, key = CAREER_1) { super(key, parseCareer, storage); }
  add(s: Stats, id: number, nuggets: number, level: number, last: boolean) { this.set(afterRun(this.get(), s, id, nuggets, level, last, today())); }
  /** Does this pilot fly the golden copter? Null: it is not theirs yet. */
  get golden(): boolean | null { const c = this.get(); return c.gold ? !c.wood : null; }
  /** Changes to the other copter, if there is one. */
  swap() { const c = this.get(); if (c.gold) this.set({ ...c, wood: !c.wood }); }
}
