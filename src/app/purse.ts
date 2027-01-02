import { EMPTY_PURSE, knownGear, type Purse } from '../core/upgrades';
import { Saved, savedObject, type Box } from './saved';

/** The pilot's nuggets and upgrades, kept in this browser between visits. */

/** Where each pilot's is kept: the second one's only when two share this computer. */
export const PURSE_1 = 'ugh2.purse', PURSE_2 = 'ugh2.purse2';
const MOST = 99_999;

/** What was saved, as far as it is valid: each bad part is dropped and the rest kept. Never a crash. */
export function parsePurse(text: string | null): Purse {
  const v = savedObject(text);
  return v ? { nuggets: Number.isInteger(v.nuggets) && (v.nuggets as number) >= 0 && (v.nuggets as number) <= MOST ? v.nuggets as number : 0, gear: knownGear(v.gear), ...(typeof v.active === 'string' ? { active: v.active } : {}) } : EMPTY_PURSE;
}

export class PurseStore extends Saved<Purse> {
  constructor(storage?: () => Box, key = PURSE_1) { super(key, parsePurse, storage); }
  /** A new game starts from nothing (user, 2027-01-02). */
  empty() { this.set(EMPTY_PURSE); }
  override set(p: Purse) { super.set({ ...p, nuggets: Math.min(MOST, p.nuggets) }); }
}
