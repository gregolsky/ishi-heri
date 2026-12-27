import type { DropSpot } from '../core/baskets';
import { blockers } from '../core/collide';
import { overlaps, type Rect } from '../core/geom';
import type { Level } from '../core/level';
import type { Tuning } from '../core/tuning';
import { flightDistances, RULES } from './validate';

/**
 * How far apart spots are along a surface; how far from a pad's middle beyond its half width none is (boarding goes on there);
 * the least open air over a spot for the carrier to fly in it (under a lower roof it flies higher, behind the rock, and the basket falls past it).
 */
const STEP = 30, PAD_CLEAR = 50, LOW_ROOF = 150;

/**
 * Where a basket may come to rest on this level (core/baskets.ts): on top of rock with room above it, or on water, every
 * STEP px; only where a copter can fly to from the start, never on or by a pad. Worked out once per level and tuning.
 */
const cache = new WeakMap<Level, { T: Tuning; spots: DropSpot[] }>();
export function dropSpots(level: Level, T: Tuning): DropSpot[] {
  const hit = cache.get(level);
  if (hit?.T === T) return hit.spots;
  const spots: DropSpot[] = [];
  if (!level.race) {
    const rocks = blockers(level), size = T.basket.size, reach = flightDistances(level, T, { x: level.start.x, y: level.start.y - RULES.flyMargin });
    const free = (r: Rect) => !rocks.some(o => overlaps(o, r));
    const byPad = (x: number, y: number) => level.caves.some(c => Math.abs(x - (c.x + c.w / 2)) < c.w / 2 + PAD_CLEAR && Math.abs(y - c.floor) < 60);
    // a copter can fly (with room to spare) to a point a little over the basket, or up to two basket widths aside (it still touches it), and come down onto it from there
    const reachable = (x: number, y: number) => [0, -size, size, -2 * size, 2 * size].some(dx => [0, 1, 2, 3].some(k => reach({ x: x + dx, y: y - size - T.copter.h / 2 - k * RULES.grid }) >= 0));
    // the carrier's height: the open air over the spot, at most `above` (and never off the top of the level)
    const from = (x: number, y: number) => {
      const top = Math.max(T.basket.size, y - T.basket.above);
      let at = y - size;
      while (at - 10 >= top && free({ x: x - size / 2, y: at - 10, w: size, h: 10 })) at -= 10;
      return y - at < LOW_ROOF ? top : at;
    };
    // under water (on a lake's bed), or under where rising water ends: no spot there, nor on rising water
    const drowned = (x: number, y: number) => level.water.some(b => x >= b.x && x <= b.x + b.w && (b.rise ? y > b.rise.to : y > b.y));
    const tops: { x0: number; x1: number; y: number; water: boolean }[] = [
      // not the level's floor edge: nothing is drawn there
      ...rocks.filter(r => r.y < level.height).map(r => ({ x0: r.x, x1: r.x + r.w, y: r.y, water: false })),
      ...level.water.map(b => ({ x0: b.x, x1: b.x + b.w, y: b.y, water: true })),
    ];
    for (const s of tops) for (const x of along(s.x0 + size, Math.min(s.x1, level.width) - size)) {
      if (x < size) continue;
      // room for the basket and a copter over it, and the surface is the top here (not rock lying on the water)
      if (!free({ x: x - size / 2, y: s.y - size - T.copter.h, w: size, h: size + T.copter.h - 1 }) || byPad(x, s.y) || drowned(x, s.y) || !reachable(x, s.y)) continue;
      if (!spots.some(o => o.x === x && o.y === s.y)) spots.push({ x, y: s.y, water: s.water, from: from(x, s.y) });
    }
  }
  cache.set(level, { T, spots });
  return spots;
}

/** Every STEP px from `lo` to `hi`; a top too narrow to hold a STEP point (a pillar) gets its middle. */
function along(lo: number, hi: number): number[] {
  const xs: number[] = [];
  for (let x = Math.ceil(lo / STEP) * STEP; x <= hi; x += STEP) xs.push(x);
  return xs.length || hi < lo ? xs : [Math.round((lo + hi) / 2)];
}
