import { copterById, type World } from '../core/world';
import { using } from './using';

/** Help over the first flight: how to fly until the first take-off, and the stone key the first time the pilot parks by the stone. */

/** Both key sets work for a pilot alone on their computer, in co-op too. */
export const FLY_HINT = ['Hold Up or W to fly', 'Left, Right or A, D to lean'];
export const STONE_HINT = ['Space or Enter: pick up the stone', 'drop it on the tree for a fruit'];

/** The same with the buttons on a touch screen. */
export const FLY_TOUCH = ['Hold the big button to fly', 'Arrows to lean: slide your thumb'];
export const STONE_TOUCH = ['Stone button: pick up the stone', 'drop it on the tree for a fruit'];

/** What an empty bar asks for: true in every level and race, for any keys or pad. */
export const REST_HINT = ['Worn out! Land or float', 'and stop pedalling to rest'];
/** Where the level has a tree. */
export const REST_TREE_HINT = [...REST_HINT, 'Tree fruit fills the bar'];
/** Stamina that counts as empty; seconds of pedalling on it before the hint, and of rest that end it; how often it comes in all. */
const WORN = { at: 10, after: 1, rested: 0.5, times: 3 };

/** The rest hint of one pilot: once per level or race, a few times in all, for whoever pedals on with an empty bar, until they rest. */
export class RestHint {
  private world: World | null = null;
  private left = WORN.times;
  private state: 'new' | 'showing' | 'done' = 'new';
  private strain = 0;
  private rest = 0;
  private stamina = 0;

  /** Once a tick while the pilot flies; the lines to show now, or null. */
  update(w: World, own: number, pedalling: boolean): readonly string[] | null {
    const c = copterById(w, own), dt = w.T.dt;
    if (w !== this.world) { this.world = w; this.state = 'new'; this.strain = this.rest = 0; }
    if (!c) return null;
    const empty = c.stamina <= WORN.at && c.dead <= 0 && c.finish <= 0, rising = c.stamina > this.stamina;
    this.stamina = c.stamina;
    this.strain = !empty ? 0 : pedalling ? this.strain + dt : this.strain; // tapping the pedal is pedalling
    this.rest = rising && !pedalling ? this.rest + dt : 0;
    if (this.state === 'new' && this.left > 0 && this.strain >= WORN.after) { this.state = 'showing'; this.left--; }
    if (this.state === 'showing' && (!empty || this.rest >= WORN.rested)) this.state = 'done';
    return this.state === 'showing' ? w.level.tree ? REST_TREE_HINT : REST_HINT : null;
  }
}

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
    return this.stone === 'showing' ? (using.touch ? STONE_TOUCH : STONE_HINT) : first && !this.flew ? (using.touch ? FLY_TOUCH : FLY_HINT) : null;
  }
}
