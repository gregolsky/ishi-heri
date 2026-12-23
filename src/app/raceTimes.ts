/** The best time on each race course, by its map's name, kept in this browser between visits. */

const KEY = 'ugh2.races', VERSION = 1;
export type Times = Record<string, number>;

/** What was saved, without the entries that make no sense. Never a crash. */
export function parseTimes(text: string | null): Times {
  try {
    const v = JSON.parse(text ?? '') as { v?: unknown; best?: unknown } | null;
    if (v?.v === VERSION && typeof v.best === 'object' && v.best && !Array.isArray(v.best)) return Object.fromEntries(Object.entries(v.best).filter(([, t]) => typeof t === 'number' && t > 0)) as Times;
  } catch { /* not JSON: a fresh start */ }
  return {};
}

export class TimesStore {
  private times: Times = {};
  /** The saved text `times` was read from or written as. */
  private text: string | null = null;
  constructor(private storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {}
  private read(): Times {
    try {
      const text = this.storage().getItem(KEY);
      if (text !== this.text) { this.text = text; this.times = parseTimes(text); } // another tab may have written
    } catch { /* no storage: the times last until the page closes */ }
    return this.times;
  }
  best(course: string): number | null { return this.read()[course] ?? null; }
  /** Keeps the time if it is the best yet; true if so. */
  offer(course: string, time: number): boolean {
    const times = this.read();
    if (time >= (times[course] ?? Infinity)) return false;
    this.times = { ...times, [course]: time };
    const text = JSON.stringify({ v: VERSION, best: this.times });
    try { this.storage().setItem(KEY, text); this.text = text; } catch { /* as above */ }
    return true;
  }
}
