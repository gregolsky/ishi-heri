import { isAlive, type Copter } from './copter';
import type { Cave, Level } from './level';
import type { Tuning } from './tuning';

/** The cave whose pad this copter is standing still on, if any. */
export function parkedAt(c: Copter, level: Level, T: Tuning): Cave | undefined {
  if (!isAlive(c) || !c.ground || Math.abs(c.vx) > T.park.maxSpeed) return undefined;
  const bottom = c.y + T.copter.h / 2;
  return level.caves.find(cave => Math.abs(bottom - cave.floor) < 1 && c.x >= cave.x && c.x <= cave.x + cave.w);
}
