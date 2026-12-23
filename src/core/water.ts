import { contains, type Point, type Rect } from './geom';
import type { Level } from './level';

/** Rising water (Tiled properties riseTo, riseSpeed, riseDelay on a water rect): its surface climbs to `to` (y). */
export interface Rise { to: number; speed: number; delay: number }
/** A water rect as drawn in Tiled: its surface is `y` at the start; `rise`, if any, lifts it. */
export interface WaterBody extends Rect { rise?: Rise }

/** A body's surface y at time t: a pure function of the game clock, so host and guest agree without syncing more. */
export const surfaceAt = (b: WaterBody, t: number) => b.rise ? Math.max(b.rise.to, b.y - Math.max(0, t - b.rise.delay) * b.rise.speed) : b.y;

/** When a body's rise ends (0 if it never rises). */
export const riseEnd = (b: WaterBody) => b.rise ? b.rise.delay + (b.y - b.rise.to) / b.rise.speed : 0;

const cache = new WeakMap<Level, { t: number; rects: Rect[] }>();
/** The level's water as it stands at t, body by body in the level's order (same bed, surface at surfaceAt). */
export function waterNow(level: Level, t: number): Rect[] {
  if (!level.water.some(b => b.rise)) return level.water;
  const hit = cache.get(level);
  if (hit && hit.t === t) return hit.rects;
  const rects = level.water.map(b => { const y = surfaceAt(b, t); return y === b.y ? b : { x: b.x, y, w: b.w, h: b.y + b.h - y }; });
  cache.set(level, { t, rects });
  return rects;
}

export const inWater = (p: Point, water: readonly Rect[]) => water.some(r => contains(r, p));

/** Seconds of rumble before a body starts to rise (default), so pilots see it coming, inside a cavern too. */
export const RISE_WARN = 3;
/** Bodies about to rise (in their warning seconds) at t. */
export const rumbling = (level: Level, t: number) => level.water.filter(b => b.rise && t >= b.rise.delay - RISE_WARN && t < b.rise.delay);
