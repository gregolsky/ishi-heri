import type { Point, Rect } from './geom';
import type { WaterBody } from './water';
import type { WeatherSpec } from './weather';

export type Weight = 'light' | 'normal' | 'heavy';

/**
 * A race course: `gates` in order from the start side to the far side. A lap goes out through them and back, so gate 0 is
 * both the start line and the finish. `starts[k]`: where copter k stands until the start.
 */
export interface Course { laps: number; gates: Rect[]; starts: Point[] }

/** Characters by the way, for the looks only; `kind`: what they do (the decor draws them), x, y: their feet. */
export interface Scene { kind: string; x: number; y: number }

/** A numbered cave. `pad` is the landing zone on its ledge: x..x+w, and `floor` is the ledge top. */
export interface Cave { n: number; x: number; w: number; floor: number }

export interface Wind { area: Rect; ax: number; ay: number }

export interface PteroPath { points: Point[]; speed: number }

/** The game's five biomes, six levels each, in play order: they set the backdrop and the art. */
export const BIOMES = ['plains', 'jungle', 'desert', 'winter', 'volcano'] as const;
export type Biome = (typeof BIOMES)[number];

/** A fare; `at`: seconds after the start when the passenger comes out of their cave (missing: scheduled automatically). */
export interface Fare { from: number; to: number; weight: Weight; at?: number }

export interface Level {
  name: string;
  biome: Biome;
  width: number;
  height: number;
  solids: Rect[];
  caves: Cave[];
  /** Water as drawn; where it stands now (it may rise): water.ts waterNow. */
  water: WaterBody[];
  wind: Wind[];
  start: Point;
  /** Where each of two pilots on one computer starts, side by side by `start` (pair.ts); missing: all on `start`. */
  starts?: readonly Point[];
  stone: Point | null;
  tree: Point | null;
  ptero: PteroPath | null;
  fares: Fare[];
  /** How many passengers may wait at once (co-op: one more per extra copter); a passenger due beyond that holds. Default 2. */
  maxWaiting?: number;
  /** How many passengers may be lost here whatever the 85 % rule says (goal.ts): the levels where new players learn to land. */
  mayLose?: number;
  /** The tree stands under rock on purpose (the user's own pick, 2026-12-24): the validator asks for room to hang the stone in its leaves instead of open sky over it. */
  treeUnderRock?: boolean;
  /** Weather in spells (weather.ts); none when missing. */
  weather?: WeatherSpec;
  /** A race course instead of a level with fares. */
  race?: Course;
  scenes?: Scene[];
  /** Pacing plan, checked by the level validator: one intensity (0..1) per fare. */
  beats: number[];
}

export const caveByNumber = (level: Level, n: number): Cave => {
  const cave = level.caves.find(c => c.n === n);
  if (!cave) throw new Error(`${level.name}: no cave ${n}`);
  return cave;
};

/** The point a parked copter's centre sits at, in the middle of a cave's pad. */
export const padCentre = (cave: Cave, copterH: number): Point => ({ x: cave.x + cave.w / 2, y: cave.floor - copterH / 2 });

/** An empty level for tests: a floor and walls, nothing else. Override what a test needs. */
export const testLevel = (over: Partial<Level> = {}): Level => ({
  name: 'test', biome: 'plains', width: 2000, height: 1000,
  solids: [{ x: 0, y: 900, w: 2000, h: 100 }],
  caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }],
  water: [], wind: [], start: { x: 1000, y: 849 }, stone: null, tree: null, ptero: null,
  fares: [{ from: 1, to: 2, weight: 'normal' }], beats: [0.1],
  ...over,
});
