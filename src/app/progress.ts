import { LEVELS } from '../level/levels';
import { Saved, savedObject, type Box } from './saved';

/** The furthest level reached in this browser (from 0). Two pilots at one computer share it. */

export const PROGRESS_KEY = 'ugh2.progress';
const LAST = LEVELS.length - 1;

export class Progress {
  private saved: Saved<{ reached: number }>;
  constructor(storage?: () => Box) {
    this.saved = new Saved(PROGRESS_KEY, text => { const n = savedObject(text)?.reached; return { reached: Number.isInteger(n) && (n as number) > 0 ? Math.min(n as number, LAST) : 0 }; }, storage);
  }
  get reached() { return this.saved.get().reached; }
  /** A level has been cleared: the next one is reached. Never lowers it; after the last level it stays there. */
  cleared(level: number) { const next = Math.min(level + 1, LAST); if (next > this.reached) this.saved.set({ reached: next }); }
}
