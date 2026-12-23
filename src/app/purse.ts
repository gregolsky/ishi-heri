import { EMPTY_PURSE, knownGear, type Purse } from '../core/upgrades';

/** The pilot's nuggets and upgrades, kept in this browser between visits. */

/** Where each pilot's is kept: the second one's only when two share this computer. */
export const PURSE_1 = 'ugh2.purse', PURSE_2 = 'ugh2.purse2';
const VERSION = 1, MOST = 99_999;

/** What was saved, as far as it is valid: each bad part is dropped and the rest kept. Never a crash. */
export function parsePurse(text: string | null): Purse {
  try {
    const v = JSON.parse(text ?? '') as { v?: unknown; nuggets?: unknown; gear?: unknown; active?: unknown } | null;
    if (v?.v === VERSION) return { nuggets: Number.isInteger(v.nuggets) && (v.nuggets as number) >= 0 && (v.nuggets as number) <= MOST ? v.nuggets as number : 0, gear: knownGear(v.gear), ...(typeof v.active === 'string' ? { active: v.active } : {}) };
  } catch { /* not JSON: a fresh start */ }
  return EMPTY_PURSE;
}

export class PurseStore {
  private purse: Purse = EMPTY_PURSE;
  /** The saved text `purse` was read from or written as. */
  private text: string | null = null;
  /** `storage` is a function because a browser may refuse even the mention of localStorage. */
  constructor(private storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage, private key = PURSE_1) {}
  /** Looks at the save each time: another tab (the other pilot, say) may have changed it. */
  get(): Purse {
    try {
      const text = this.storage().getItem(this.key);
      if (text !== this.text) { this.text = text; this.purse = parsePurse(text); }
    } catch { /* no storage: the purse lasts until the page closes */ }
    return this.purse;
  }
  set(p: Purse) {
    this.purse = { ...p, nuggets: Math.min(MOST, p.nuggets) };
    const text = JSON.stringify({ v: VERSION, ...this.purse });
    try { this.storage().setItem(this.key, text); this.text = text; } catch { /* as above */ }
  }
}
