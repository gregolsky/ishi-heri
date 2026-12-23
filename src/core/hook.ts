import { hitAny } from './collide';
import { isAlive, type Copter } from './copter';
import { tuningOf } from './upgrades';
import type { Passenger, World } from './world';

/** Is copter `c` hovering over this passenger with a hook line that reaches them, and no rock in between? */
export function hooked(w: World, p: Pick<Passenger, 'x' | 'y'>, c: Copter): boolean {
  const T = tuningOf(w, c.id), H = T.hook;
  if (!H.length || !isAlive(c) || c.ground) return false;
  const skids = c.y + T.copter.h / 2, gap = p.y - T.overboard.body.h - skids;
  return gap >= 0 && gap <= H.length && Math.abs(p.x - c.x) <= H.reach && Math.hypot(c.vx, c.vy) <= H.maxSpeed
    && !hitAny({ x: Math.min(c.x, p.x), y: skids, w: Math.abs(p.x - c.x), h: gap }, w.level.solids);
}
