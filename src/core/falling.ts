import { blockers, sweep } from './collide';
import { boxAt, type Point } from './geom';
import type { Level } from './level';

/** A small thing that falls (the stone, a fruit). Its x, y is its centre. */
export interface Faller extends Point { vy: number; resting: boolean }

/** One tick of falling under gravity until it lands on rock. Returns true on the tick it lands. */
export function fall(f: Faller, size: { w: number; h: number }, gravity: number, level: Level, dt: number, maxStep: number): boolean {
  if (f.resting) return false;
  f.vy += gravity * dt;
  const box = boxAt(f, size.w, size.h);
  const hit = sweep(box, 'y', f.vy * dt, blockers(level), maxStep);
  f.y = box.y + size.h / 2;
  if (hit && f.vy > 0) { f.vy = 0; f.resting = true; return true; }
  if (hit) f.vy = 0;
  return false;
}

