import { pranked } from './baskets';
import { isAlive } from './copter';
import { fall } from './falling';
import { inWater, waterNow } from './water';
import { blockers, sweep } from './collide';
import { boxAt, contains, overlaps, type Point, type Rect } from './geom';
import type { Level } from './level';
import { pteroBox } from './ptero';
import { sendUp, spidersNow } from './spider';
import type { Tuning } from './tuning';
import { tuningOf } from './upgrades';
import { copterById, inputOf, type System, type World } from './world';

/** The tree's canopy, where a dropped stone shakes loose a fruit. */
export function canopy(level: Level, T: Tuning): Rect | undefined {
  const t = level.tree;
  return t ? { x: t.x - T.tree.canopy.w / 2, y: t.y - T.tree.height, w: T.tree.canopy.w, h: T.tree.canopy.h } : undefined;
}

/** Where in the canopy a fruit hangs before it falls. */
export const fruitAt = (leaves: Rect): Point => ({ x: leaves.x + leaves.w / 2 + 20, y: leaves.y + leaves.h });

function goHome(w: World) {
  const s = w.stone!;
  Object.assign(s, { x: s.home.x, y: s.home.y - w.T.stone.h / 2, vx: 0, vy: 0, heldBy: null, resting: true, gone: 0 });
}

/**
 * The stone (its own key): land beside it and press the stone key to pick it up, press it again to let
 * go: leaning on the key throws it that way, with the copter's speed added; no lean drops it.
 * It knocks out the pterodactyl and shakes a fruit from the tree; in water it sinks and comes back home.
 */
export const stone: System = (w, inputs) => {
  const s = w.stone;
  if (!s) return;
  const T = w.T, S = T.stone;
  if (s.gone > 0) { if ((s.gone -= T.dt) <= 0) goHome(w); return; }

  if (s.heldBy !== null) {
    const c = copterById(w, s.heldBy);
    // shortcut: a carried stone passes through rock; add rope collision if players notice.
    // a mushroom swaps the lean here too; a guest sends its keys as pressed, so theirs are swapped only here
    const inp = c && pranked(w, c.id, inputOf(inputs, c.id));
    if (c && inp && isAlive(c) && !inp.drop) {
      Object.assign(s, { x: c.x, y: c.y + T.copter.h / 2 + S.rope + S.h / 2, vx: c.vx, vy: c.vy });
      return;
    }
    const lean = inp && isAlive(c!) ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
    if (c) w.events.push({ type: 'stoneDropped', copter: c.id });
    // a throw keeps the copter's speed and adds the throw; a plain drop keeps only its fall
    Object.assign(s, { heldBy: null, resting: false, vx: lean ? c!.vx + lean * tuningOf(w, c!.id).stone.throw : 0, vy: lean ? c!.vy - S.toss : s.vy });
    return;
  }

  if (s.resting) {
    const bottom = s.y + S.h / 2;
    const grabber = w.copters.find(c => {
      const gap = bottom - c.y - T.copter.h / 2;
      return isAlive(c) && inputOf(inputs, c.id).drop && Math.abs(c.x - s.x) < T.copter.w / 2 + S.grabReach
        && (c.ground ? Math.abs(gap) < 8 : gap >= 0 && gap < tuningOf(w, c.id).stone.scoop);
    });
    if (grabber) { s.heldBy = grabber.id; s.resting = false; w.events.push({ type: 'stoneGrabbed', copter: grabber.id }); }
    return;
  }

  const falling = s.vy > 0;
  if (s.vx) { // thrown: flies on sideways until it hits rock
    const box = boxAt(s, S.w, S.h);
    if (sweep(box, 'x', s.vx * T.dt, blockers(w.level), T.maxSubstep)) s.vx = 0;
    s.x = box.x + S.w / 2;
  }
  if (fall(s, S, S.gravity, w.level, T.dt, T.maxSubstep)) s.vx = 0;
  if (s.x < 0 || s.x > w.level.width || s.y > w.level.height) { s.gone = S.sinkReturn; return; } // let go inside rock, it can be pushed out of the map
  if (inWater(s, waterNow(w.level, w.t))) { s.gone = S.sinkReturn; w.events.push({ type: 'stoneSunk' }); return; }
  const box = boxAt(s, S.w, S.h), bird = pteroBox(w);
  if (bird && w.ptero && overlaps(box, bird)) { w.ptero.out = T.ptero.knockedOut; w.events.push({ type: 'pteroKnockedOut' }); }
  spidersNow(w).forEach((p, i) => { if (p.box && overlaps(box, p.box)) { sendUp(w, i, T.ptero.knockedOut); w.events.push({ type: 'pteroKnockedOut' }); } });
  const leaves = canopy(w.level, T);
  if (leaves && falling && !w.fruit && contains(leaves, s)) {
    w.fruit = { ...fruitAt(leaves), vy: 0, resting: false };
    w.events.push({ type: 'fruitFell' });
  }
};
