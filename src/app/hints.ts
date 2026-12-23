import { copterById, type World } from '../core/world';

/** Help over the first flight: how to fly until the first take-off, and the stone key the first time the pilot parks by the stone. */

/** Both key sets work for a pilot alone on their computer, in co-op too. */
export const FLY_HINT = ['Hold Up or W to fly', 'Left, Right or A, D to lean'];
export const STONE_HINT = ['Space or Enter: pick up the stone'];

export class Hints {
  private grounded = false;
  private flew = false;
  private stone: 'new' | 'showing' | 'done' = 'new';

  /** Once a tick while the pilot flies; `first`: on the first level. The lines to show now, or null; none in a race. */
  update(w: World, own: number, first: boolean): readonly string[] | null {
    const c = copterById(w, own), s = w.stone, T = w.T;
    if (!c || w.level.race) return null;
    if (c.ground) this.grounded = true; else if (this.grounded) this.flew = true;
    // the reach of a landed copter's grab (core/stone.ts)
    const by = c.ground && !!s?.resting && Math.abs(c.x - s.x) < T.copter.w / 2 + T.stone.grabReach && Math.abs(s.y + T.stone.h / 2 - c.y - T.copter.h / 2) < 8;
    if (by && this.stone === 'new') this.stone = 'showing';
    if (!by && this.stone === 'showing') this.stone = 'done';
    return this.stone === 'showing' ? STONE_HINT : first && !this.flew ? FLY_HINT : null;
  }
}
