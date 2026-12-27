import { Saved, savedObject, type Box } from './saved';

/** The best time on each race course, by its map's name, kept in this browser between visits. */

export type Times = Record<string, number>;

/** What was saved, without the entries that make no sense. Never a crash. */
export function parseTimes(text: string | null): Times {
  const best = savedObject(text)?.best;
  return typeof best === 'object' && best && !Array.isArray(best) ? Object.fromEntries(Object.entries(best).filter(([, t]) => typeof t === 'number' && t > 0)) as Times : {};
}

export class TimesStore {
  private saved: Saved<{ best: Times }>;
  constructor(storage?: () => Box) { this.saved = new Saved('ugh2.races', text => ({ best: parseTimes(text) }), storage); }
  best(course: string): number | null { return this.saved.get().best[course] ?? null; }
  /** Keeps the time if it is the best yet; true if so. */
  offer(course: string, time: number): boolean {
    const { best } = this.saved.get();
    if (time >= (best[course] ?? Infinity)) return false;
    this.saved.set({ best: { ...best, [course]: time } });
    return true;
  }
}
