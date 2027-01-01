import { overlaps, type Point, type Rect } from '../core/geom';
import { groundAt } from '../core/weather';
import { BIOMES } from './terrain/biomes.mjs';
import type { Biome, Level, Wind } from '../core/level';

/** Where the world's art goes, worked out from the level. Pure: no drawing, no sprites. */

export const PTERO_KINDS = ['ptero-b', 'ptero-c'] as const;
/** Each level flies one pterodactyl kind, picked from its name so every machine (and every visit) agrees. */
export function pteroKind(levelName: string): (typeof PTERO_KINDS)[number] {
  let h = 0;
  for (const ch of levelName) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PTERO_KINDS[h % PTERO_KINDS.length]!;
}

/** Wing-beat loops before each glide: spriteRender plays `fly` that often, then `glide` once (playBetween). */
export const GLIDE_AFTER = 4;
/** Seconds of each kind's fly loop and glide, as in the sprite manifest (test/decorAnims.test.ts checks they agree). */
export const PTERO_BEAT: Record<(typeof PTERO_KINDS)[number], { fly: number; glide: number }> = { 'ptero-b': { fly: 0.72, glide: 1.2 }, 'ptero-c': { fly: 0.64, glide: 1.2 } };
/** Is the pterodactyl gliding at t, wings held? Then its wings make no sound. */
export function gliding(kind: (typeof PTERO_KINDS)[number], t: number): boolean {
  const { fly, glide } = PTERO_BEAT[kind], flaps = fly * GLIDE_AFTER, all = flaps + glide;
  return ((t % all) + all) % all >= flaps;
}

/** Art faces right: flip when moving left. */
export const facesLeft = (dir: number) => dir < 0;

/** The fruit tree's art by biome (user, 2026-12-24: bare and snowy in winter, the fruit kept; 2027-01-01: a mushroom with a face in the caves); the rest grow tree-a. */
export const TREE_ART: Partial<Record<Biome, string>> = { winter: 'tree-a-winter', caves: 'shroom' };
export const treeSprite = (biome: Biome) => TREE_ART[biome] ?? 'tree-a';
/** The fruit's art: ringed pale in the caves, so it reads on the mushroom's orange cap, hanging, falling or carried alike. */
export const fruitSprite = (biome: Biome) => (biome === 'caves' ? 'fruit-cave' : 'fruit');
/** The ground's top colours (dark to light) to drift over the tree's root ends where the ground is loose: sand, snow, ash. */
const LOOSE: readonly Biome[] = ['desert', 'winter', 'volcano'];
export const groundLip = (biome: Biome) => (LOOSE.includes(biome) ? (BIOMES[biome].top as number[][]) : undefined);

export interface DinoSpot {
  /** The dino's anchor: the ground under its mouth. */
  x: number; y: number;
  /** True when it blows left (the art blows right). */
  flip: boolean;
  /** Unit direction the wind blows. */
  dir: 1 | -1;
  /** The zone the breath fills, and how fast the breath drifts (px/s). */
  zone: Rect;
  speed: number;
  /** Where the body ends: the level edge or a wall face (the neck is extended to it, and cut there). */
  tail: number;
}

/** The dino art: frame size and where its snout tip is (x from the frame's left; the neck leaves the frame's left edge). */
export interface DinoArt { w: number; h: number; mouthX: number }
export const DINO_ART: DinoArt = { w: 612, h: 252, mouthX: 606 };
/** How far in from the level edge the mouth lies: its face (eye and snout) shows, the rest is off the level. */
export const DINO_FACE = 230;
/** Does a sideways wind start at the level edge it blows from? (validateLevel requires it, so the dino fits there.) */
export const windFromEdge = (wind: Wind, width: number) => (wind.ax > 0 ? wind.area.x <= 0 : wind.area.x + wind.area.w >= width);

/** The head's box for a mouth at (m, ground): it lies upwind of the mouth. */
export function dinoHead(m: number, ground: number, dir: 1 | -1, art: DinoArt = DINO_ART): Rect {
  const back = art.mouthX, front = art.w - art.mouthX;
  return { x: dir > 0 ? m - back : m - front, y: ground - art.h, w: art.w, h: art.h };
}

/**
 * The sleeping dino is the source of a sideways wind, blowing along it with its head on the ground. A zone that starts
 * at the level edge (all of them: validateLevel) has the dino at that edge, only its face in the level. A mid-level
 * zone (fallback) gets the mouth at its upwind edge, slid clear of rock, with the neck run on to an edge or a wall.
 * Up and down drafts have no dino (its head lies on the ground).
 */
export function dinoSpot(level: Level, wind: Wind, art: DinoArt = DINO_ART): DinoSpot | null {
  if (Math.abs(wind.ax) <= Math.abs(wind.ay)) return null;
  const a = wind.area, dir: 1 | -1 = wind.ax > 0 ? 1 : -1, mid = a.y + a.h / 2, speed = Math.abs(wind.ax) * 0.8;
  if (windFromEdge(wind, level.width)) { // at the level edge, face in, body off the level
    const edge = dir > 0 ? 0 : level.width, x = edge + dir * DINO_FACE;
    return { x, y: groundAt(level, x, mid), flip: dir < 0, dir, zone: a, speed, tail: edge };
  }
  // fallback for a mid-level zone (validateLevel rejects them): slide clear of rock, extend the neck to an edge or wall
  let m = dir > 0 ? a.x : a.x + a.w, y = groundAt(level, m, mid);
  for (let i = 0; i < 20; i++) {
    const head = dinoHead(m, y, dir, art), r = level.solids.find(s => overlaps(head, s));
    if (!r) break;
    m = dir > 0 ? r.x - (art.w - art.mouthX) : r.x + r.w + (art.w - art.mouthX); // head entirely upwind of the rock
    y = groundAt(level, m, mid);
  }
  // the neck: from the back of the head, upwind, until a wall covers the neck's height or the level ends
  const head = dinoHead(m, y, dir, art), back = dir > 0 ? head.x : head.x + head.w, neckTop = y - art.h * 0.75;
  const walls = level.solids.filter(r => r.y <= neckTop && r.y + r.h >= y - 8 && (dir > 0 ? r.x + r.w <= back : r.x >= back));
  const tail = dir > 0 ? Math.max(0, ...walls.map(r => r.x + r.w)) : Math.min(level.width, ...walls.map(r => r.x));
  return { x: m, y, flip: dir < 0, dir, zone: a, speed, tail };
}

/**
 * Breath particles: `n` streaks leaving the mouth and drifting across the zone at the wind's speed, a pure function of
 * time. Each point carries its life (0 at the mouth, 1 at the zone's far edge) for fading.
 */
export function breath(mouth: Point, s: DinoSpot, t: number, n = 28): (Point & { life: number })[] {
  const far = s.dir > 0 ? s.zone.x + s.zone.w : s.zone.x, span = Math.max(1, Math.abs(far - mouth.x)), out: (Point & { life: number })[] = [];
  for (let i = 0; i < n; i++) {
    const life = ((t * s.speed / span + i / n) % 1 + 1) % 1, d = life * span;
    const wobble = Math.sin(i * 2.3 + t * 3) * (4 + 26 * life) + ((i * 37) % 23 - 11) * life * 3;
    out.push({ x: mouth.x + s.dir * d, y: mouth.y + wobble, life });
  }
  return out;
}

/**
 * Where a sideways wind's streaks start: the dinosaur's mouth, `mouthY` from its feet. A race course has no dinosaur, its
 * neck would look like a ceiling in the open sky: the streaks come from the zone's upwind edge, in three rows.
 */
export const breathMouths = (level: Level, s: DinoSpot, mouthY: number): Point[] =>
  level.race ? [1, 3, 5].map(k => ({ x: s.dir > 0 ? s.zone.x : s.zone.x + s.zone.w, y: s.zone.y + s.zone.h * k / 6 })) : [{ x: s.x, y: s.y + mouthY }];

/**
 * The fruit hanging on the tree. The game drops one at a time without end, so the tree empties in order (nearest the
 * spot the fruit falls from first) and regrows once it is bare: after k falls, the last (k-1) % n + 1 are gone.
 */
export function hangingFruit(points: Point[], spawn: Point, fallen: number): Point[] {
  if (fallen <= 0) return points;
  const order = [...points].sort((p, q) => Math.hypot(p.x - spawn.x, p.y - spawn.y) - Math.hypot(q.x - spawn.x, q.y - spawn.y));
  const gone = new Set(order.slice(0, (fallen - 1) % points.length + 1));
  return points.filter(p => !gone.has(p));
}

/**
 * Draw order of the world's actors, back to front. The falling fruit is in front of the stone: both drop from the
 * canopy and land at the tree's foot, where a fruit behind the stone would vanish. Passengers hopping in or out go
 * over the tub rim, so in front of the copters.
 */
export const ACTOR_LAYERS = ['back', 'passengers', 'stone', 'fruit', 'copters', 'hops', 'spiders', 'ptero'] as const;

export type SpiderClip = 'rest' | 'down' | 'up' | 'startled' | 'dizzy';
/**
 * A spider's clip: startled for `startle` s after it touched a copter (`since`: s since then), dizzy while it is sent up,
 * up while it climbs, down while it slides down, else resting (still, with a blink and a twitch).
 */
export const spiderClip = (p: { dir: number; up: boolean }, since: number, startle: number): SpiderClip =>
  p.up ? 'dizzy' : since >= 0 && since < startle ? 'startled' : p.dir < 0 ? 'up' : p.dir > 0 ? 'down' : 'rest';
