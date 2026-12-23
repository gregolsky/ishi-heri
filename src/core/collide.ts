import { overlaps, type Rect } from './geom';
import type { Level } from './level';

const walls = new WeakMap<Level, Rect[]>();

/** Rock plus the level's edges: the edges are walls, a ceiling and a floor, so nothing leaves the map. */
export function blockers(level: Level): Rect[] {
  let out = walls.get(level);
  if (!out) {
    const { width: w, height: h } = level, t = 1000;
    out = [...level.solids, { x: -t, y: -t, w: t, h: h + 2 * t }, { x: w, y: -t, w: t, h: h + 2 * t },
      { x: 0, y: -t, w, h: t }, { x: 0, y: h, w, h: t }];
    walls.set(level, out);
  }
  return out;
}

export const hitAny = (box: Rect, rocks: Rect[]): Rect | undefined => rocks.find(r => overlaps(box, r));

/**
 * Moves a box along one axis in sub-steps no longer than `maxStep`, stopping flush against the first rock it meets.
 * Returns the rock it hit, if any; `box` is moved in place. One axis at a time, so a corner never snags.
 */
export function sweep(box: Rect, axis: 'x' | 'y', dist: number, rocks: Rect[], maxStep: number): Rect | undefined {
  const steps = Math.max(1, Math.ceil(Math.abs(dist) / maxStep)), d = dist / steps;
  const size = axis === 'x' ? box.w : box.h;
  for (let i = 0; i < steps; i++) {
    box[axis] += d;
    const rock = hitAny(box, rocks);
    if (rock) {
      box[axis] = d > 0 ? rock[axis] - size : rock[axis] + (axis === 'x' ? rock.w : rock.h);
      return rock;
    }
  }
  return undefined;
}
