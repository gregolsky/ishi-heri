import { IDLE, newCopter, stepCopter, type Copter, type PilotInput } from '../src/core/copter';
import type { Events } from '../src/core/events';
import { testLevel, type Level } from '../src/core/level';
import { TUNING, type Tuning } from '../src/core/tuning';

export const T = TUNING;
export const H = T.copter.h, W = T.copter.w;
export const floorY = 900;
/** Copter centre y when resting on the test level's floor. */
export const restY = floorY - H / 2;

export const input = (p: Partial<PilotInput> = {}): PilotInput => ({ ...IDLE, ...p });

/** Flies a copter for n ticks and returns it with every event that happened. */
export function fly(set: Partial<Copter>, inp: Partial<PilotInput>, n: number, level: Level = testLevel(), tuning: Tuning = T) {
  const c = Object.assign(newCopter(0, 'hero-b', level.start, tuning), set), events: Events = [];
  for (let i = 0; i < n; i++) stepCopter(c, input(inp), level, tuning, events);
  return { c, events, count: (type: string) => events.filter(e => e.type === type).length };
}

export const seconds = (s: number) => Math.round(s / T.dt);
/** Start delays (s) for flights whose outcome may hang on one exact timing: nearly all of them must clear. */
export const START_DELAYS = [0, 0.3, 0.6, 0.9, 1.2];

/** A race course: three gates 1200 px apart across a wide hall, the starts one above the other. */
export const course = (over: Partial<Level> = {}, laps = 2): Level => testLevel({
  name: 'course', width: 4000, height: 1000, solids: [{ x: 0, y: 900, w: 4000, h: 100 }], caves: [], fares: [], beats: [], start: { x: 200, y: 850 },
  race: { laps, gates: [600, 1800, 3000].map(x => ({ x, y: 300, w: 40, h: 600 })), starts: [{ x: 200, y: 850 }, { x: 200, y: 650 }] }, ...over,
});
