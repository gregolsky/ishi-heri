import type { Level } from '../core/level';
import { hash, type Point, type Rect } from '../core/geom';
import { shoreEdges } from './terrain/water';
import { waterNow } from '../core/water';

/**
 * Foreground decoration, placed automatically from the level's terrain: floors, ceilings and rock faces.
 * Purely visual: no collisions, not in the co-op snapshot, derived from the level alone (every machine agrees);
 * motion is a function of the game clock (decorMotion.ts). Pads, passengers' approaches, water edges, the stone,
 * the tree and its fruit, the pterodactyl's path and the wind's dino stay clear.
 */
export type DecorKind =
  | 'grass' | 'bush' | 'flowers' | 'bones' | 'fire' | 'campfire' | 'runner'   // plains (fire = the grill)
  | 'fern' | 'leaves' | 'jbush' | 'vine'                                       // jungle
  | 'scrub' | 'rocks' | 'tumble' | 'sand' | 'devil'                            // desert
  | 'drift' | 'frostbush' | 'icicle' | 'snowrock'                              // winter
  | 'pebbles' | 'cinder' | 'lump' | 'vent' | 'lava'                            // volcano
  | 'shroom' | 'crystals' | 'bigshroom' | 'geode' | 'roost'                    // caves (glowing; roost: where bats sleep, bats.ts)
  | 'roots' | 'moss' | 'rime' | 'weed' | 'bedrock'                             // faces, ceilings and pool beds
  | 'kelp' | 'shell' | 'crust' | 'algae'                                       // under water: beds and submerged faces
  | 'lily' | 'reed' | 'floe' | 'driftwood' | 'scum'                           // on the water, riding its surface
  | 'ribcage' | 'cactus' | 'mound' | 'pine' | 'spikes'                         // large pieces (code-drawn)
  | 'fallentree' | 'skeleton' | 'deadtree' | 'iceform' | 'basalt' | 'chartree' | 'lavaflow' // large pieces (stills)
  | 'fossil' | 'painting' | 'crystal' | 'ember' | 'mammoth'                     // set into rock faces (low contrast)
  | 'trilobite' | 'leafprint' | 'footprint' | 'skull' | 'amber' | 'tooth'        // more fossils (fossil itself: the spiral or the fish bones)
  | 'hollow'                                                                    // a small recess in the rock: mushrooms, a nest, or eyes
  | 'frog' | 'lizard' | 'beetle' | 'crab' | 'hare' | 'bird';                     // small animals (code-drawn, moving: decorMotion.critterAt)
/** How a piece hangs: on a floor (x, y = the ground point), from a ceiling (y = the ceiling), on a rock face (y = the crack). */
export type Mount = 'floor' | 'ceiling' | 'wall' | 'bed' | 'pad' | 'inside' | 'roof' | 'surface';

export interface Decor {
  kind: DecorKind; x: number; y: number;
  /** The free stretch of floor around x (between pad approaches, water and ledge ends): where a runner may flee, sand blows, a dust devil wanders. */
  left: number; right: number;
  /** Art variant. */
  v?: number;
  mount?: Mount;
  /** Drawn in front of the copters (level edges and bottoms only, never near action). */
  front?: boolean;
  /** Which way wind moves it (+1 right): the wind zone it stands in, else the level's breeze. Lava: the side its rock face looks to. */
  dir?: 1 | -1;
  /** Inside a dino's wind: sways harder towards dir. */
  windy?: boolean;
  /** On the water (mount 'surface'): the body whose surface it rides, as it stands now (water may rise); on a bed: the body over it. */
  pool?: number;
  /** Tumbleweeds: their path from this scrub (tumbleAt). */
  route?: TumbleRoute;
}

const u01 = (a: number, b: number) => hash(a, b) / 4294967296;
const seedOf = (level: Level) => [...level.name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Smooth noise along x (cells of 320 px): low values are calm stretches left bare. */
const calm = (x: number, seed: number) => {
  const c = Math.floor(x / 320), f = x / 320 - c, s = f * f * (3 - 2 * f);
  return u01(c, seed) * (1 - s) + u01(c + 1, seed) * s;
};

/** Intervals [a, b] minus the blocks [c, d]. */
function subtract(spans: [number, number][], blocks: [number, number][]): [number, number][] {
  let out = spans;
  for (const [c, d] of blocks) out = out.flatMap(([a, b]) => (d <= a || c >= b ? [[a, b]] : [...(c > a ? [[a, c]] : []), ...(d < b ? [[d, b]] : [])]) as [number, number][]);
  return out.filter(([a, b]) => b - a >= 1);
}

/** Exposed floor: each solid's top, minus what lies on it or hangs within 100 px above (a buried or cramped top). */
export function floors(level: Level): { y: number; a: number; b: number }[] {
  const out: { y: number; a: number; b: number }[] = [];
  for (const r of level.solids) {
    if (r.y <= 100) continue;
    const over = level.solids.filter(s => s !== r && s.y < r.y && s.y + s.h >= r.y - 100).map(s => [s.x, s.x + s.w] as [number, number]);
    for (const [a, b] of subtract([[r.x, r.x + r.w]], over)) out.push({ y: r.y, a, b });
  }
  return out;
}

/** Exposed ceilings: solid bottoms with at least `room` px of open air below (not the level's floor slab). */
export function ceilings(level: Level, room = 150): { y: number; a: number; b: number }[] {
  const out: { y: number; a: number; b: number }[] = [];
  for (const r of level.solids) {
    const y = r.y + r.h;
    if (y >= level.height - 8 || r.w < 40) continue;
    const under = level.solids.filter(s => s !== r && s.y <= y + room && s.y + s.h > y).map(s => [s.x, s.x + s.w] as [number, number]);
    for (const [a, b] of subtract([[r.x, r.x + r.w]], under)) out.push({ y, a, b });
  }
  return out;
}

const segDist = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u);
};
/** Distance from p to the pterodactyl's (closed) flight path. */
export const pteroDist = (level: Level, p: Point) => {
  const pts = level.ptero?.points ?? [];
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) d = Math.min(d, segDist(p, pts[i]!, pts[(i + 1) % pts.length]!));
  return d;
};
const inRect = (r: Rect, x: number, y: number, m = 0) => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;

/**
 * Is (x, y) clear of gameplay? The checks every piece shares: cave pads and their approaches (with the sign and the
 * passengers walking there), water edges, the copter's start, the stone, the tree (its fruit falls there).
 * `underRock`: the point is under rock (a ledge's underside, a face below its top, inside), so a pad above it does not count.
 * `wet`: the piece belongs in the water (beds, submerged faces, the surface), so being in it does not count against it.
 */
export function clearOfPlay(level: Level, x: number, y: number, underRock = false, approach = PAD_CLEAR, wet = false): boolean {
  if (level.caves.some(c => Math.abs(c.floor - y) < 120 && x > c.x - approach && x < c.x + c.w + approach && !(underRock && c.floor < y - 4))) return false;
  if (!wet && level.water.some(w => x >= w.x - 25 && x <= w.x + w.w + 25 && w.y <= y && w.y + w.h >= y - 20)) return false;
  if (Math.abs(x - level.start.x) < 130 && Math.abs(y - level.start.y) < 160) return false;
  if (level.stone && Math.abs(x - level.stone.x) < 80 && Math.abs(y - level.stone.y) < 160) return false;
  if (level.tree && Math.abs(x - level.tree.x) < 130 && Math.abs(y - level.tree.y) < 120) return false;
  return true;
}

const BIOME_KINDS: Record<Level['biome'], [DecorKind, number][]> = {
  plains: [['grass', 5], ['bush', 3], ['flowers', 3], ['bones', 0.5], ['rocks', 1]],
  jungle: [['leaves', 3], ['fern', 4], ['jbush', 2.5], ['flowers', 1.2], ['grass', 1]],
  desert: [['scrub', 3], ['rocks', 2]],
  winter: [['drift', 6], ['frostbush', 3], ['snowrock', 1.4]],
  volcano: [['pebbles', 3], ['lump', 2], ['cinder', 1.5], ['vent', 0.9]],
  caves: [['shroom', 3], ['crystals', 2.2], ['pebbles', 1.2]],
};
/** Jungle floors are the lushest: tighter spacing. */
const LUSH: Record<Level['biome'], number> = { plains: 1, jungle: 0.7, desert: 1.05, winter: 1, volcano: 0.8, caves: 1 };
/** What hangs under ledges, clings to rock faces, and sits low on pad ends, per biome. */
const CEILING: Record<Level['biome'], DecorKind | null> = { plains: 'roots', jungle: 'vine', desert: 'roots', winter: 'icicle', volcano: 'lava', caves: 'crystals' };
const WALL: Record<Level['biome'], DecorKind> = { plains: 'moss', jungle: 'moss', desert: 'roots', winter: 'rime', volcano: 'lava', caves: 'moss' };
const LOW: Record<Level['biome'], DecorKind> = { plains: 'rocks', jungle: 'rocks', desert: 'rocks', winter: 'snowrock', volcano: 'pebbles', caves: 'pebbles' };
/** Pieces that may stand in front of the copters at level edges and bottoms. */
const FRONTABLE: ReadonlySet<DecorKind> = new Set(['grass', 'bush', 'fern', 'leaves', 'jbush', 'drift', 'frostbush', 'scrub']);
/** Narrow pieces for short tops (a step, a pillar) where the usual mix does not fit. */
const SMALL: Record<Level['biome'], DecorKind> = { plains: 'grass', jungle: 'flowers', desert: 'scrub', winter: 'snowrock', volcano: 'cinder', caves: 'shroom' };
/** Roughly how wide each floor piece is (px), so neighbours do not overlap much. */
const WIDTH: Partial<Record<DecorKind, number>> = { fallentree: 97, skeleton: 111, deadtree: 98, iceform: 100, basalt: 77, chartree: 86, lavaflow: 141, ribcage: 120, cactus: 44, mound: 44, pine: 54, spikes: 64, leaves: 80, bigshroom: 50, geode: 80 };
/** A few large pieces per level, per biome. */
const BIG: Record<Level['biome'], DecorKind[]> = { plains: ['ribcage', 'bush'], jungle: ['leaves', 'leaves'], desert: ['cactus', 'mound', 'cactus'], winter: ['pine', 'pine', 'drift'], volcano: ['spikes', 'spikes', 'lump'], caves: ['bigshroom', 'shroom', 'crystals'] }; // the showpieces come from SHOW, a few per level
/** How far pieces keep from a pad's ends along its floor (px): low pieces, and tall ones (over ~40 px). */
export const LOW_CLEAR = 40, PAD_CLEAR = 100;
/** On a pad: keep off the sign (left end, to c.x+66), the door (middle ± this) and the waiting spot (right end, minus this). */
export const PAD_SIGN = 70, PAD_DOOR = 60, PAD_WAIT = 50;
export const TALL: ReadonlySet<DecorKind> = new Set(['bush', 'jbush', 'frostbush', 'fern', 'leaves', 'deadtree', 'iceform', 'basalt', 'chartree', 'ribcage', 'cactus', 'mound', 'pine', 'spikes', 'fire', 'bones', 'runner', 'bigshroom', 'geode']);
const NARROW: Record<Level['biome'], DecorKind> = { plains: 'bush', jungle: 'leaves', desert: 'cactus', winter: 'pine', volcano: 'spikes', caves: 'crystals' };
const PAD: Record<Level['biome'], DecorKind[]> = { plains: ['bush', 'grass', 'flowers', 'grass', 'rocks'], jungle: ['fern', 'jbush', 'leaves', 'flowers'], desert: ['scrub', 'cactus', 'rocks', 'mound', 'scrub'], winter: ['drift', 'frostbush', 'pine', 'snowrock', 'drift'], volcano: ['spikes', 'lump', 'pebbles', 'vent', 'cinder'], caves: [] }; // caves: nothing on the pads
const ROOF: Record<Level['biome'], DecorKind[]> = { plains: ['grass', 'bush', 'flowers'], jungle: ['fern', 'jbush', 'flowers'], desert: ['scrub', 'scrub', 'rocks'], winter: ['drift', 'drift', 'frostbush'], volcano: ['cinder', 'pebbles', 'lump'], caves: ['shroom', 'pebbles', 'shroom'] };
const BIG_KINDS: ReadonlySet<DecorKind> = new Set(['fallentree', 'skeleton', 'deadtree', 'iceform', 'basalt', 'chartree', 'lavaflow', 'ribcage', 'cactus', 'mound', 'pine', 'spikes', 'bigshroom', 'geode']);
const WANTED: Record<Level['biome'], DecorKind[]> = { plains: ['bones', 'campfire', 'fire'], jungle: ['campfire'], desert: ['bones'], winter: [], volcano: [], caves: [] };
/** Small pieces a named prop may replace. */
const FILLER: ReadonlySet<DecorKind> = new Set(['grass', 'flowers', 'fern', 'scrub', 'rocks', 'jbush', 'bush']);
const LANDMARK: Record<Level['biome'], DecorKind> = { plains: 'ribcage', jungle: 'ribcage', desert: 'ribcage', winter: 'mammoth', volcano: 'ember', caves: 'crystal' }; // winter: a mammoth frozen in the ice
const MOVING: ReadonlySet<DecorKind> = new Set(['sand', 'tumble', 'devil']);
const KEEP: ReadonlySet<DecorKind> = new Set(['bones', 'fire', 'campfire', 'runner', 'fallentree', 'skeleton', 'deadtree', 'iceform', 'basalt', 'chartree', 'lavaflow']);
/** The showpieces per biome: large stills, a few per level (the mammoth is winter's LANDMARK, set into rock). */
const SHOW: Record<Level['biome'], DecorKind[]> = { plains: ['fallentree'], jungle: ['fallentree'], desert: ['skeleton'], winter: ['deadtree', 'iceform'], volcano: ['basalt', 'chartree', 'lavaflow'], caves: [] }; // caves: the level's own landmarks (level.marks)
/** Set into the rock besides the fossils, per biome, and how many a level gets. */
const INSIDE: Record<Level['biome'], [DecorKind, number]> = { plains: ['painting', 2], jungle: ['painting', 2], desert: ['painting', 3], winter: ['crystal', 5], volcano: ['ember', 8], caves: ['crystal', 0] }; // caves: their crystals grow out of the rock (CEILING, BIOME_KINDS), none set into it
/** The fossils each biome's rock holds: a few per level, the kind least used so far and never the same one close by. */
export const FOSSILS: Record<Level['biome'], DecorKind[]> = {
  plains: ['fossil', 'leafprint', 'footprint', 'skull', 'tooth'], jungle: ['fossil', 'leafprint', 'amber', 'trilobite', 'footprint'],
  desert: ['fossil', 'trilobite', 'skull', 'tooth', 'footprint'], winter: ['fossil', 'tooth', 'skull', 'trilobite'], volcano: ['fossil', 'trilobite', 'skull'], caves: ['fossil', 'trilobite', 'skull'],
};
/** The same fossil kind keeps this far from itself (px); and any two pieces set into rock keep apart by SET_APART. */
export const FOSSIL_APART = 600, SET_APART = 150;

function pick(kinds: [DecorKind, number][], h: number): DecorKind {
  const total = kinds.reduce((s, [, w]) => s + w, 0);
  let u = (h / 4294967296) * total;
  for (const [k, w] of kinds) { if ((u -= w) < 0) return k; }
  return kinds[kinds.length - 1]![0];
}

/** The wind zone a point lies in (within margin m), if any. */
export const windAt = (level: Level, x: number, y: number, m = 0) => level.wind.find(z => inRect(z.area, x, y, m));

/** Every decoration of a level, sorted by x. Deterministic: the level is the only input. */
export function decorFor(level: Level): Decor[] {
  const out: Decor[] = [], seed = seedOf(level), breeze: 1 | -1 = seed % 2 ? 1 : -1;
  const features = level.caves.length + level.water.length * 2 + level.wind.length * 2 + (level.stone ? 1 : 0) + (level.tree ? 2 : 0) + (level.ptero ? 1 : 0);
  const plain = Math.max(0, Math.min(1, 1 - features / (5 + level.width * level.height / 1e6 * 3)));
  const spacing = (125 - 50 * plain) * LUSH[level.biome]; // plain levels get denser dressing
  const kinds = BIOME_KINDS[level.biome];

  let bigs = 0;
  for (const [fi, f] of floors(level).entries()) {
    // the free stretches of this floor: between pad approaches and water
    const blocks: [number, number][] = [
      ...level.caves.filter(c => Math.abs(c.floor - f.y) < 120).map(c => [c.x - LOW_CLEAR, c.x + c.w + LOW_CLEAR] as [number, number]),
      ...level.water.filter(w => w.y <= f.y && w.y + w.h >= f.y - 20).map(w => [w.x - 25, w.x + w.w + 25] as [number, number]),
    ];
    for (const [a, b] of subtract([[f.a + 6, f.b - 6]], blocks)) {
      const zoneAt = (x: number) => windAt(level, x, f.y - 10), put = (kind: DecorKind, x: number, v: number) => {
        if (x < a || x > b || !clearOfPlay(level, x, f.y, false, TALL.has(kind) ? PAD_CLEAR : LOW_CLEAR) || pteroDist(level, { x, y: f.y - 20 }) <= 50) return false;
        const zone = zoneAt(x);
        out.push({ kind, x: Math.round(x), y: f.y, left: Math.max(a, f.a + 20), right: Math.max(Math.max(a, f.a + 20), Math.min(b, f.b - 20)), v: v % 6, mount: 'floor', dir: zone ? (zone.ax >= 0 ? 1 : -1) : breeze, windy: !!zone });
        return true;
      };
      // clusters of 3-6 mixed pieces, now and then around a large one, with calm gaps between them
      let x = a + (b - a < 160 ? 0 : u01(Math.round(a), seed + fi) * spacing * 0.5);
      while (x < b) {
        const h = hash(Math.round(x), seed + fi * 7), cw = Math.min(b - x, 90 + (h % 90));
        if (cw < 24) break;
        const cx = x + cw / 2;
        if (b - a < 220 || calm(cx, seed) > 0.25) {
          const big = BIG[level.biome][(h >>> 4) % BIG[level.biome].length]!, room = WIDTH[big] ?? 50;
          if (cw >= room && bigs < 2 + Math.floor(level.width * level.height / 1.5e6) && (h >>> 9) % 3 === 0 && put(big, cx, h >>> 12)) bigs++;
          const n = cw < 60 ? 1 : 3 + (h % 4);
          for (let i = 0; i < n; i++) {
            const hi = hash(i, h), kind = cw < 60 ? (put(NARROW[level.biome], cx, hi >>> 8) ? null : SMALL[level.biome]) : pick(kinds, hi); // a step or pillar: one bigger piece
            if (!kind) continue;
            put(kind, x + 10 + (cw - 20) * ((i + 0.2 + (hi % 60) / 100) / n), hi >>> 8);
          }
        }
        x += cw + spacing * (0.5 + u01(Math.round(x), seed ^ 0x55) * 1.1);
      }
      // the movers' own stretch: never across the stone or the tree (a dust devil roaming through the tree)
      const near = (p: Point | null | undefined, dx: number): [number, number][] => p && Math.abs(p.y - f.y) < 120 ? [[p.x - dx, p.x + dx]] : [];
      const [ma, mb] = subtract([[a, b]], [...near(level.stone, 110), ...near(level.tree, 150)]).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0] ?? [a, a];
      const fence = (placed: boolean) => { if (placed) { const d = out[out.length - 1]!; d.left = Math.max(d.left, ma); d.right = Math.max(d.left, Math.min(d.right, mb)); } };
      if (level.biome === 'desert' && !windAt(level, (ma + mb) / 2, f.y - 20, 60)) {
        // something always moves on open desert floor: sand lifting along it, a tumbleweed, a dust devil now and then
        if (mb - ma >= 70) fence(put('sand', (ma + mb) / 2, fi));
        if (mb - ma >= 120) fence(put('tumble', ma + 30 + u01(fi, seed + 5) * Math.min(120, mb - ma - 60), fi + 1));
        if (mb - ma > 160 && !windAt(level, (ma + mb) / 2, f.y - 20, 150) && clearOfPlay(level, (ma + mb) / 2, f.y))
          out.push({ kind: 'devil', x: Math.round((ma + mb) / 2), y: f.y, left: ma + 40, right: mb - 40, v: fi % 6, mount: 'floor', dir: breeze });
      }
    }
  }
  // the running dinosaur (plains, jungle, desert), only where one floor has a long clear stretch to flee along (never a
  // step or a pillar): it is reserved before the props, landmarks and showpieces, and the pieces in its run make way
  if (RUNNER_BIOMES.has(level.biome)) {
    const run = runStretch(level, []);
    if (run) {
      for (let i = out.length - 1; i >= 0; i--) { const e = out[i]!; if (e.mount === 'floor' && e.y === run.y && e.x > run.a - 30 && e.x < run.b + 30) out.splice(i, 1); }
      out.push({ kind: 'runner', x: Math.round((run.a + run.b) / 2), y: run.y, left: run.a + 12, right: run.b - 12, v: 0, mount: 'floor' });
    }
  }

  // the props asked for by name: bones, a campfire, a grill (plains; bones in the desert too), where a cluster can take one
  for (const want of WANTED[level.biome]) {
    if (out.some(d => d.kind === want)) continue;
    const spot = out.find(d => d.mount === 'floor' && FILLER.has(d.kind) && clearOfPlay(level, d.x, d.y, false, PAD_CLEAR) && !out.some(e => e !== d && Math.abs(e.x - d.x) < 50 && e.y === d.y && !FILLER.has(e.kind)) && d.right - d.left > 50);
    if (spot) { spot.kind = want; for (let i = out.length - 1; i >= 0; i--) { const e = out[i]!; if (e !== spot && e.y === spot.y && Math.abs(e.x - spot.x) < 30 && FILLER.has(e.kind)) out.splice(i, 1); } }
  }

  // a few large landmarks per level: a filler with room around it becomes one
  const want = 2 + Math.floor(level.width * level.height / 1.5e6);
  for (const d of out) {
    if (out.filter(e => BIG_KINDS.has(e.kind)).length >= want) break;
    if (d.mount !== 'floor' || !FILLER.has(d.kind) || hash(d.x, seed + 51) % 2 || !clearOfPlay(level, d.x, d.y, false, PAD_CLEAR)) continue;
    const used = (k: DecorKind) => out.filter(e => e.kind === k).length; // the kind the level has least of, so each biome shows its range
    const kind = BIG[level.biome].filter(k => BIG_KINDS.has(k) && (WIDTH[k] ?? 50) / 2 <= Math.min(d.x - d.left, d.right - d.x) + 20).sort((p, q) => used(p) - used(q))[0];
    if (kind && !out.some(e => e !== d && e.y === d.y && Math.abs(e.x - d.x) < (WIDTH[kind] ?? 50) / 2 && !FILLER.has(e.kind))) d.kind = kind;
  }

  // set into big rock faces, sparingly: a few fossils of several kinds, cave paintings, crystals or ice veins, ember cracks (deep in the rock, any union of solids)
  const rock = (x: number, y: number) => level.solids.some(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
  const area = level.width * level.height, nFossil = 2 + Math.floor(area / 2e6), [other, nOther] = INSIDE[level.biome], set: Decor[] = [];
  const count = (k: DecorKind) => set.filter(d => d.kind === k).length, isFossil = (k: DecorKind) => FOSSILS[level.biome].includes(k);
  for (let gy = 120; gy < level.height - 40; gy += 150) for (let gx = 60 + (seed % 90); gx < level.width - 40; gx += 170) {
    const hh = hash(gx, gy + seed), x = gx + (hh % 60) - 30, y = gy + ((hh >>> 6) % 50) - 25;
    if (hh % 7 > (level.biome === 'winter' ? 5 : 4) || !clearOfPlay(level, x, y, true)) continue;
    if (![[-45, -45], [45, -45], [-45, 45], [45, 45], [0, -60], [0, 60], [-60, 0], [60, 0]].every(([dx, dy]) => rock(x + dx!, y + dy!))) continue;
    if (set.some(d => Math.hypot(d.x - x, d.y - y) < SET_APART)) continue;
    // now and then a landmark: a giant skeleton (or a big crystal, a deep ember crack) set into the rock, where there is room for it
    const roomy = [[-70, -70], [70, -70], [-70, 70], [70, 70]].every(([dx, dy]) => rock(x + dx!, y + dy!));
    const lm = LANDMARK[level.biome], marks = set.filter(d => d.kind === lm);
    const ice = lm === 'mammoth'; // big winter faces always get their mammoths, never two on one screen
    let kind: DecorKind | undefined;
    if (roomy && (ice || (hh >>> 20) % 3 === 0) && marks.length < 2 && marks.every(d => Math.hypot(d.x - x, d.y - y) > (ice ? 600 : 400))) kind = lm;
    else if ((hh >>> 8) % 2 === 0 && set.filter(d => isFossil(d.kind)).length < nFossil) // the fossil kind least used, none of it close by
      kind = FOSSILS[level.biome].filter(k => !set.some(d => d.kind === k && Math.hypot(d.x - x, d.y - y) < FOSSIL_APART)).sort((p, q) => count(p) - count(q) || hash(gx, gy + FOSSILS[level.biome].indexOf(p)) - hash(gx, gy + FOSSILS[level.biome].indexOf(q)))[0];
    else if (count(other) < nOther) kind = other;
    if (kind) set.push({ kind, x, y, left: x, right: x, v: (hh >>> 12) % 30, mount: 'inside' });
  }
  // a few small hollows in the biggest faces, well inside the rock and clear of the caves, their signs and doors (a hollow is
  // small and high, never a door), and of the other pieces set into rock
  const nHollow = Math.max(1, Math.min(4, Math.round(area / 1.1e6)));
  for (let gy = 100; gy < level.height - 60 && count('hollow') < nHollow; gy += 75) for (let gx = 70 + (seed % 70); gx < level.width - 60 && count('hollow') < nHollow; gx += 70) {
    const hh = hash(gx + 7, gy + seed + 99), x = gx + (hh % 30) - 15, y = gy + ((hh >>> 6) % 30) - 15;
    if (!clearOfPlay(level, x, y, true)) continue;
    if (![[-55, -45], [55, -45], [-55, 45], [55, 45], [0, -55], [0, 55], [-65, 0], [65, 0]].every(([dx, dy]) => rock(x + dx!, y + dy!))) continue;
    if (level.caves.some(c => Math.abs(c.floor - y) < HOLLOW_CLEAR && x > c.x - HOLLOW_CLEAR && x < c.x + c.w + HOLLOW_CLEAR)) continue;
    if (wetRock(level, x, y)) continue; // mushrooms and nests stay dry, also where the water rises later
    if (Math.hypot(x - level.start.x, y - level.start.y) < HOLLOW_CLEAR || set.some(d => Math.hypot(d.x - x, d.y - y) < (d.kind === 'hollow' ? 500 : 200))) continue;
    set.push({ kind: 'hollow', x, y, left: x, right: x, v: (hh >>> 10) % 6, mount: 'inside' });
  }
  out.push(...set);

  const hangKind = CEILING[level.biome];
  if (hangKind) {
    for (const [ci, c] of ceilings(level, 100).entries()) {
      if (c.y < 140) continue; // the level's roof: it would hang over the HUD
      for (let x = c.a + 20 + u01(c.a, seed + ci) * 40; x < c.b - 20; x += (hangKind === 'vine' ? 26 : 34) + u01(Math.round(x), seed + ci) * 44) {
        if (calm(x, seed + 1) < 0.25) continue;
        // nothing hangs over a pad approach, near the pterodactyl's path or over the start
        if (level.caves.some(k => x > k.x - 110 && x < k.x + k.w + 110 && k.floor > c.y - 20 && k.floor < c.y + 300)) continue;
        if (pteroDist(level, { x, y: c.y + 40 }) < 70 || !clearOfPlay(level, x, c.y, true)) continue;
        if (hangKind === 'lava' && (u01(Math.round(x), seed + 41) > 0.35 || level.water.some(w => x > w.x - 240 && x < w.x + w.w + 240 && Math.abs(w.y - c.y) < 300))) continue;
        if (Math.abs(x - level.start.x) < 140 && level.start.y > c.y && level.start.y < c.y + 260) continue;
        out.push({ kind: hangKind, x: Math.round(x), y: c.y, left: x, right: x, v: hash(Math.round(x), seed + ci) % 6, mount: 'ceiling', dir: breeze, windy: !!windAt(level, x, c.y + 30) });
      }
    }
  }

  // caves: bats asleep under the rock (bats.ts flies them), the level's roof too, a few per level; v: how many in the roost
  if (level.biome === 'caves') {
    for (const [ci, c] of ceilings(level, 60).entries()) {
      for (let x = c.a + 30 + u01(c.a, seed + ci + 90) * 80; x < c.b - 30; x += 240 + u01(Math.round(x), seed + ci + 91) * 200) {
        if (level.caves.some(k => x > k.x - 60 && x < k.x + k.w + 60 && k.floor > c.y && k.floor < c.y + 160)) continue; // not low over a pad
        if (pteroDist(level, { x, y: c.y + 20 }) < 70 || Math.abs(x - level.start.x) < 140 && level.start.y > c.y && level.start.y < c.y + 260) continue;
        if (!clearOfPlay(level, x, c.y, true)) continue; // nor by the stone or the tree on the rock above
        out.push({ kind: 'roost', x: Math.round(x), y: c.y, left: x, right: x, v: 2 + hash(Math.round(x), seed + ci + 92) % 3, mount: 'ceiling' });
      }
    }
  }

  // rock faces: below a ledge's top corner (and part way down tall faces), hugging the rock. Volcano: lava tongues, far from the hot springs
  const wallKind = WALL[level.biome], hot = level.biome === 'volcano';
  for (const [ri, r] of level.solids.entries()) {
    if (r.h < 60 || r.w < 40 || r.y <= 100) continue;
    for (const side of [-1, 1] as const) {
      const faceX = side < 0 ? r.x : r.x + r.w;
      const open = !level.solids.some(s => s !== r && s.y < r.y + 90 && s.y + s.h > r.y && (side < 0 ? s.x + s.w >= r.x - 2 && s.x < r.x : s.x <= faceX + 2 && s.x + s.w > faceX));
      const covered = level.solids.some(s => s !== r && s.y < r.y && s.y + s.h >= r.y - 2 && faceX > s.x && faceX < s.x + s.w);
      if (!open || covered) continue;
      for (let k = 0, dy = 8; dy + 40 < r.h; k++, dy += 70 + (hash(ri, k + seed) % 40)) {
        if (u01(ri * 40 + k * 2 + (side > 0 ? 1 : 0), seed) > (hot ? 0.85 : k ? 0.55 : 0.9)) continue; // volcano: lava on most faces
        const x = Math.round(faceX - side * (hot ? 12 + u01(ri + k, seed + 9) * 14 : 6)), y = r.y + dy + Math.round(u01(ri + k, seed + 11) * 12);
        if (!clearOfPlay(level, x, y, k > 0) || (k === 0 && !clearOfPlay(level, x, r.y)) || pteroDist(level, { x, y: y + 20 }) < 50) continue;
        if (set.some(e => Math.hypot(e.x - x, e.y - y) < 40)) continue; // not over a fossil or a hollow set into the rock behind
        // the face open beside the piece itself (a neighbouring rect lower down can close it: then this is a seam inside rock; courses are not fitted)
        if ([y, y + 30].some(yy => level.solids.some(s => s !== r && faceX + side * 3 > s.x && faceX + side * 3 < s.x + s.w && yy > s.y && yy < s.y + s.h))) continue;
        if (hot && level.water.some(w => x > w.x - 240 && x < w.x + w.w + 240 && Math.abs(w.y - y) < 300)) continue;
        out.push({ kind: wallKind, x, y, left: x, right: x, v: (ri + k + (side > 0 ? 3 : 0)) % 6, mount: 'wall', dir: side });
      }
    }
  }

  // under water, seen through it: plants of several heights, stones and shells on every bed (pools running to the level's
  // bottom too), a ragged growth on submerged faces; hot springs grow nothing leafy: mineral crusts and stones
  for (const b of poolBeds(level)) {
    for (let x = b.a + 10 + u01(Math.round(b.a), seed + 21) * 14; x < b.b - 8; x += 16 + u01(Math.round(x), seed + 23) * 30) {
      if (level.caves.some(c => Math.abs(c.floor - b.y) < 120 && x > c.x - 100 && x < c.x + c.w + 100)) continue;
      const h = hash(Math.round(x), seed + 25), kinds = BED[level.biome];
      let kind = kinds[h % kinds.length]!, v = (h >>> 8) % 6;
      if (kind === 'kelp') { const fit = Math.min(9, Math.floor((b.depth - 46) / 10)); if (fit < 0) kind = 'weed'; else v = Math.max(0, fit - ((h >>> 8) % 4)); } // as tall as the water lets them, a few shorter
      if (kind === 'weed' && b.depth < 30) kind = 'shell';
      out.push({ kind, x: Math.round(x), y: b.y, left: x, right: x, v, mount: 'bed', pool: b.pool });
    }
  }
  if (!hot) {
    const seen = new Set<string>();
    for (const w of level.water) for (const r of level.solids) for (const side of [-1, 1] as const) {
      const fx = side < 0 ? r.x : r.x + r.w, open = fx + side * 4; // the water side of the face
      if (open <= w.x || open >= w.x + w.w || level.solids.some(o => o !== r && open > o.x && open < o.x + o.w && o.y < w.y + w.h && o.y + o.h > w.y)) continue;
      for (let y = Math.max(w.y, r.y) + 12; y < Math.min(w.y + w.h, r.y + r.h) - 16; y += 26 + hash(fx, y) % 22) {
        if (seen.has(`${fx}:${y}`) || (y > w.y + 150 && hash(fx, y + seed) % 2 === 0) || !clearOfPlay(level, fx, y, true, PAD_CLEAR, true) || level.solids.some(o => o !== r && open > o.x - 2 && open < o.x + o.w + 2 && y > o.y && y < o.y + o.h)) continue;
        seen.add(`${fx}:${y}`);
        out.push({ kind: 'algae', x: fx + side * 4, y, left: fx, right: fx, v: hash(fx, y) % 6, mount: 'wall', dir: side });
      }
    }
  }

  // on the water: small, low things riding the surface, never anything that looks like a place to land: clear of pads, the
  // passengers' approaches and the pillars standing in it; reeds at the banks
  for (const [wi, w] of level.water.entries()) {
    if (level.water.some(o => Math.abs(o.y + o.h - w.y) <= 1 && o.x < w.x + w.w && o.x + o.w > w.x)) continue; // the lower step of a basin: no surface of its own
    const high = Math.min(w.rise?.to ?? w.y, w.y), bot = w.y + w.h, kinds = FLOAT[level.biome];
    if (!kinds.length) continue; // caves: nothing floats, no reeds
    const free = (x: number, m: number) => !level.caves.some(c => c.floor > high - 80 && c.floor < bot + 20 && x > c.x - PAD_CLEAR && x < c.x + c.w + PAD_CLEAR)
      && clearOfPlay(level, x, w.y, false, PAD_CLEAR, true) && !level.water.some((o, j) => j < wi && o.y === w.y && x >= o.x && x <= o.x + o.w) // that stretch of surface is placed already
      && !level.solids.some(r => r.y < bot && r.y + r.h > high - 10 && x > r.x - m && x < r.x + r.w + m);
    const group = (x: number) => [x - FLOAT_HALF, x, x + FLOAT_HALF].every(q => free(q, 12)); // the whole group clear
    const float = (x: number) => out.push({ kind: kinds[hash(Math.round(x), seed + 85) % kinds.length]!, x: Math.round(x), y: w.y, left: x, right: x, v: hash(Math.round(x), seed + 87) % 6, mount: 'surface', pool: wi });
    const had = out.length;
    if (kinds.length) for (let x = w.x + 40 + u01(wi, seed + 81) * 30; x < w.x + w.w - 40; x += 80 + u01(Math.round(x), seed + 83) * 70) if (calm(x, seed + 3) >= 0.3 && group(x)) float(x);
    if (kinds.length && out.length === had) { // none came up: one group in the middle of the longest free stretch, if any
      let best: [number, number] | null = null;
      for (let x = w.x + 40, a = -1; x <= w.x + w.w - 40 + 8; x += 8) {
        const ok = x <= w.x + w.w - 40 && group(x);
        if (ok && a < 0) a = x;
        if (!ok && a >= 0) { if (!best || x - 8 - a > best[1] - best[0]) best = [a, x - 8]; a = -1; }
      }
      if (best) float((best[0] + best[1]) / 2);
    }
    // a rising body: only where a bank stands beside the surface all the way up (the reeds ride the surface)
    const banked = (e: { x: number; dir: number }) => !w.rise || Array.from({ length: Math.ceil((w.y - w.rise.to) / 10) + 1 }, (_, k) => Math.max(w.rise!.to, w.y - k * 10)).every(top => shoreEdges(w, top, level.solids).some(o => o.dir === e.dir && Math.abs(o.x - e.x) <= 12));
    if (REEDS[level.biome]) for (const e of shoreEdges(w, w.y, level.solids).filter(banked)) { // at the banks and round the rocks standing in it
      const x = Math.round(e.x + e.dir * (7 + hash(e.x, wi) % 6));
      if (free(x, 0) && hash(e.x, seed + 89) % 5) out.push({ kind: 'reed', x, y: w.y, left: x, right: x, v: hash(x, seed + 91) % 6, mount: 'surface', pool: wi });
    }
  }

  // on pads, behind the characters and copter: between the sign (left end) and the door, and between the door and the waiting spot (right end)
  for (const [ci, c] of level.caves.entries()) {
    const door = c.x + c.w / 2, wait = c.x + c.w - 14;
    if (level.water.some(w => w.y <= c.floor && w.y + w.h >= c.floor - 20 && w.x < c.x + c.w && w.x + w.w > c.x)) continue;
    const zones: [number, number][] = [[c.x + PAD_SIGN, door - PAD_DOOR], [door + PAD_DOOR, wait - PAD_WAIT]];
    for (const [zi, [za, zb]] of zones.entries()) {
      if (zb - za < 24) continue;
      const hz = hash(ci * 2 + zi, seed + 61);
      // the named props, a dust devil where the desert has nothing moving, then a few plants or rocks
      const named = WANTED[level.biome].find(k => !out.some(d => d.kind === k)), moving = level.biome === 'desert' && !out.some(d => d.kind === 'sand' || d.kind === 'devil' || d.kind === 'tumble');
      if (zi === 0 && moving && zb - za >= 40 && !windAt(level, (za + zb) / 2, c.floor - 20, 60)) out.push({ kind: 'devil', x: Math.round((za + zb) / 2), y: c.floor, left: za, right: zb, v: ci % 6, mount: 'pad', dir: breeze });
      let x = za + 12;
      if (named && zb - za >= 60) { out.push({ kind: named, x: Math.round(za + 32), y: c.floor, left: za, right: zb, v: hz % 6, mount: 'pad' }); x = za + 72; }
      for (let i = 0; PAD[level.biome].length && x < zb - 8; i++, x += 26 + (hash(i, hz) % 24)) {
        const hi = hash(i, hz);
        if (hi % 4 === 0) continue;
        out.push({ kind: PAD[level.biome][(hi >>> 4) % PAD[level.biome].length]!, x: Math.round(x), y: c.floor, left: x, right: x, v: (hi >>> 9) % 6, mount: 'pad', dir: breeze });
      }
    }
    // on the cave's roof and between its boulders (fitted onto the baked cave by fitToRock), off the door and the waiting cloud
    // fitToRock may move one up to ROOF_SHIFT px onto a boulder: still off the doorway (24 px) and the waiting cloud (80 px from the end)
    if (!level.race) for (let x = c.x + PAD_SIGN + 10; x < c.x + c.w - 80 - ROOF_SHIFT_MAX; x += 34 + (hash(Math.round(x), seed + 71) % 30)) { // race pads have no cave (and no fitting)
      if (Math.abs(x - door) < 24 + ROOF_SHIFT_MAX || hash(Math.round(x), seed + 73) % 3 === 0) continue;
      out.push({ kind: ROOF[level.biome][hash(Math.round(x), seed + 75) % ROOF[level.biome].length]!, x: Math.round(x), y: c.floor - ROOF_SCAN, left: x, right: x, v: hash(Math.round(x), ci) % 6, mount: 'roof', dir: breeze });
    }
  }

  // still no named prop on a plains level: a campfire (low) takes a filler's place on any floor
  if (level.biome === 'plains' && !out.some(d => d.kind === 'bones' || d.kind === 'campfire' || d.kind === 'fire')) {
    const spot = out.find(d => (d.mount === 'floor' || d.mount === 'pad') && FILLER.has(d.kind));
    if (spot) spot.kind = 'campfire';
  }

  // the biome's showpieces (stills; after the runner, which keeps its stretch), a few per level where a floor has room for one; the small pieces under it make way
  const spans = floors(level), show = SHOW[level.biome], nShow = !show.length ? 0 : level.biome === 'plains' || level.biome === 'jungle' ? 1 : 1 + Math.floor(level.width * level.height / 1.5e6); // green levels keep their steps for the running dinosaur
  let si = seed % show.length;
  for (const d of [...out]) {
    if (out.filter(e => show.includes(e.kind)).length >= nShow) break;
    const k = show[si % show.length]!, half = (WIDTH[k] ?? 60) / 2;
    const low = (e: Decor) => e.mount === 'floor' && !MOVING.has(e.kind) && !KEEP.has(e.kind); // anything but moving pieces, named props and showpieces may make way
    const ground = (x: number) => level.solids.some(r => r.y === d.y && x >= r.x && x <= r.x + r.w) && !level.solids.some(r => r.y < d.y && r.y + r.h > d.y - 40 && x > r.x && x < r.x + r.w);
    if (!out.includes(d) || !low(d)) continue;
    const span = spans.find(f => f.y === d.y && d.x >= f.a && d.x <= f.b), m = half * 0.65; // its open stretch of floor: slide the piece onto it
    const x = span ? Math.round(Math.max(span.a + m, Math.min(d.x, span.b - m))) : d.x;
    if (![-0.65, -0.3, 0, 0.3, 0.65].every(f => ground(x + f * half))) continue; // open floor under most of the piece (its ends may overhang a little, as fitToRock allows)
    if (![x - half, x, x + half].every(cx => clearOfPlay(level, cx, d.y, false, TALL.has(k) ? PAD_CLEAR : LOW_CLEAR)) || pteroDist(level, { x, y: d.y - 60 }) < 80) continue;
    if (out.some(e => e.kind === 'runner' && e.y === d.y && x + half > e.left - 26 && x - half < e.right + 26)) continue; // off the runner's stretch
    if (out.some(e => e !== d && e.y === d.y && Math.abs(e.x - x) < half + 20 && !low(e)) || out.some(e => e.kind === k && Math.hypot(e.x - x, e.y - d.y) < 700)) continue; // never two alike on one screen
    d.kind = k; d.x = x; si++;
    for (let i = out.length - 1; i >= 0; i--) { const e = out[i]!; if (e !== d && e.y === d.y && Math.abs(e.x - x) < half && low(e)) out.splice(i, 1); }
  }

  for (const d of out) if (d.kind === 'tumble') d.route = tumbleRoute(level, d.x, d.y, d.dir ?? 1);

  // race courses: nothing in or by the gates, the scene spots left to their people (scenes.ts), a fire where they warm their hands
  const gates = level.race?.gates ?? [], scenes = level.scenes ?? [];
  const busy = (d: Decor) => gates.some(r => inRect(r, d.x, d.y - 10, 40)) || scenes.some(c => Math.abs(c.x - d.x) < 90 && Math.abs(c.y - d.y) < 40);
  for (let i = out.length - 1; i >= 0; i--) if (busy(out[i]!)) out.splice(i, 1);
  for (const c of scenes) if (c.kind === 'campfire') out.push({ kind: 'campfire', x: Math.round(c.x), y: c.y, left: c.x, right: c.x, v: 0, mount: 'floor' });

  // small animals going about their day on long free floors (never a step, a pad, its approach or the runner's run): frogs
  // and crabs at a bank, the rest on open ground; how they move is decorMotion.critterAt, and birds fly off from a copter
  const nCrit = 2 + Math.floor(area / 1.5e6), crit: Decor[] = [];
  const runs = out.filter(d => d.kind === 'runner'); // props are no bar to something this small, the runner's run is
  for (const f of floors(level)) for (const [a, b] of clearRuns(level, f, runs)) {
    if (crit.length >= nCrit || b - a < (f.b - f.a >= WIDE_FLOOR ? CRITTER_SNUG : CRITTER_ROOM) || scenes.some(c => Math.abs(c.y - f.y) < 60 && c.x > a - 60 && c.x < b + 60)) continue;
    if (![a, (a + b) / 2, b].every(x => clearOfPlay(level, x, f.y) && pteroDist(level, { x, y: f.y - 20 }) > 50)) continue;
    const shore = shoreOf(level, f, a, b), half = Math.min(90, (b - a) / 2);
    const used = (k: DecorKind) => crit.filter(c => c.kind === k).length, hc = hash(Math.round(a), f.y + seed), order = CRITTERS[level.biome];
    // its range: by the water for frogs and crabs, else the middle of the stretch (at most 180 px)
    const hidden = (k: DecorKind, [l, r]: [number, number]) => out.some(e => e.mount === 'floor' && e.y === f.y && camo(k, level.biome).includes(e.kind) && e.x > l - 30 - (WIDTH[e.kind] ?? 40) / 2 && e.x < r + 30 + (WIDTH[e.kind] ?? 40) / 2);
    const w = Math.min(90, b - a), range = (k: DecorKind) => (WATERY.has(k) && shore ? [shore.right ? [b - Math.min(80, w), b] : [a, a + Math.min(80, w)]]
      : [[(a + b) / 2 - half, (a + b) / 2 + half], [a, a + w], [b - w, b]] as [number, number][]).find(rg => !hidden(k, rg as [number, number])) as [number, number] | undefined; // the middle, else an end away from look-alikes
    const kind = order.filter(k => (!WATERY.has(k) || shore) && range(k))
      .sort((p, q) => +WATERY.has(q) - +WATERY.has(p) || used(p) - used(q) || ((hc >>> order.indexOf(p)) & 1) - ((hc >>> order.indexOf(q)) & 1))[0]; // by the water, its own animals first
    if (!kind) continue;
    const [l, r] = range(kind)!;
    crit.push({ kind, x: Math.round((l + r) / 2), y: f.y, left: Math.round(l), right: Math.round(r), v: hc % 6, mount: 'floor' });
  }
  out.push(...crit);

  // the level's own landmarks (the caves): giant mushrooms on the floor, big crystals standing or hanging from the rock above
  for (const [i, m] of (level.marks ?? []).entries()) {
    const hang = m.kind === 'crystal' && level.solids.some(r => r.y + r.h === m.y && m.x >= r.x && m.x <= r.x + r.w);
    out.push({ kind: m.kind === 'mushroom' ? 'bigshroom' : 'geode', x: m.x, y: m.y, left: m.x, right: m.x, v: hash(i, seed + 95) % 6, mount: hang ? 'ceiling' : 'floor' });
  }

  // a few pieces in front of the copters: at the level's left/right edges or bottom floor, far from all action
  let fronts = 0;
  for (const d of out) {
    if (fronts >= 4 || !FRONTABLE.has(d.kind) || d.mount !== 'floor') continue;
    const edge = d.x < 150 || d.x > level.width - 150, bottom = d.y >= level.height - 150;
    const far = !level.caves.some(c => Math.abs(c.floor - d.y) < 260 && d.x > c.x - 260 && d.x < c.x + c.w + 260) && Math.hypot(d.x - level.start.x, d.y - level.start.y) > 300;
    if ((edge || bottom) && far && hash(d.x, seed + 13) % 3 === 0) { d.front = true; fronts++; }
  }
  // bushes on a pad, a cave roof or a narrow step get the small one (decorLayer: v 6+): a smaller bush, not a taller one
  for (const d of out) if (BUSHES.has(d.kind) && (d.mount === 'pad' || d.mount === 'roof' || d.right - d.left < 60)) d.v = (d.v ?? 0) % 6 + SMALL_BUSH;
  return out.sort((a, b) => a.x - b.x);
}

/** A roof piece scans down from this far over its cave's floor: just over the highest heap the painter builds (165 px). */
const ROOF_SCAN = 175;
/** A heap stone's edge is this opaque at its first pixel; a back wall fades in from much less. */
const HARD = 250;
/** Where a roof piece may move to sit wholly on a boulder (px), nearest first. */
const ROOF_SHIFT = [0, -6, 6, -12, 12, -18, 18], ROOF_SHIFT_MAX = 18;
const BUSHES: ReadonlySet<DecorKind> = new Set(['bush', 'jbush', 'frostbush']);
export const SMALL_BUSH = 6;
/** Is a floor point under the water at t (rising water climbs over it)? Dust and dust devils are not drawn there. */
export const drowned = (level: Level, x: number, y: number, t: number) => waterNow(level, t).some(r => x >= r.x && x <= r.x + r.w && y - 4 > r.y && y <= r.y + r.h + 4);
/** Where the little running dinosaur lives (not in the snow or on the volcano). */
const RUNNER_BIOMES: ReadonlySet<Level['biome']> = new Set(['plains', 'jungle', 'desert']);
/** The stretches of floor f clear of pads and their approaches, water, the start, the stone, the tree and the pieces that stay (a runner's whole run among them), 20 px in from its ends. */
export function clearRuns(level: Level, f: { y: number; a: number; b: number }, ds: readonly Decor[]): [number, number][] {
  const zone = (p: Point | null | undefined, dx: number, dy: number): [number, number][] => p && Math.abs(p.y - f.y) < dy ? [[p.x - dx - 2, p.x + dx + 2]] : [];
  return subtract([[f.a + 20, f.b - 20]], [
    ...level.caves.filter(c => Math.abs(c.floor - f.y) < 120).map(c => [c.x - PAD_CLEAR, c.x + c.w + PAD_CLEAR] as [number, number]),
    ...level.water.filter(w => w.y <= f.y + 20 && w.y + w.h >= f.y - 20).map(w => [w.x - 25, w.x + w.w + 25] as [number, number]),
    ...zone(level.start, 130, 160), ...zone(level.stone, 80, 160), ...zone(level.tree, 130, 120), // clearOfPlay's start, stone and tree
    ...ds.filter(e => e.mount === 'floor' && e.y === f.y && (KEEP.has(e.kind) || BIG_KINDS.has(e.kind))).map(e => e.kind === 'runner' ? [e.left - 30, e.right + 30] as [number, number] : [e.x - (WIDTH[e.kind] ?? 40) / 2 - 14, e.x + (WIDTH[e.kind] ?? 40) / 2 + 14] as [number, number]),
  ]);
}

/** The small animals of each biome (code-drawn, decorMotion.critterAt moves them); frogs and crabs only at a bank. */
export const CRITTERS: Record<Level['biome'], DecorKind[]> = { plains: ['bird', 'frog', 'crab'], jungle: ['frog', 'lizard', 'beetle', 'crab'], desert: ['lizard', 'beetle', 'crab'], winter: ['hare', 'bird'], volcano: ['beetle', 'lizard', 'crab'], caves: ['beetle'] };
export const WATERY: ReadonlySet<DecorKind> = new Set(['frog', 'crab']);
/** Shortest free floor stretch a small animal gets (px): never a step or a pillar top. */
export const CRITTER_ROOM = 90;
/** On a wide floor (at least WIDE_FLOOR) a shorter free stretch will do: it is no step, only pads close by. */
export const CRITTER_SNUG = 56, WIDE_FLOOR = 300;
/** The props an animal would vanish against in its biome's colours (decorArt CRIT): it keeps 30 px clear of them. */
const GREENS: DecorKind[] = ['bush', 'jbush', 'fern', 'leaves', 'grass', 'flowers'], EMBERS: DecorKind[] = ['lava', 'lavaflow', 'lump', 'campfire', 'vent', 'chartree'];
export const camo = (k: DecorKind, biome: Level['biome']): readonly DecorKind[] =>
  k === 'crab' ? (biome === 'volcano' ? ['campfire', 'vent'] : EMBERS) : k === 'hare' ? ['drift', 'frostbush'] // red, white
  : biome === 'volcano' && k === 'lizard' ? ['basalt'] : biome === 'plains' && k === 'frog' ? GREENS : []; // the rest wear colours no prop of their biome has
/** The water a floor stretch [a, b] meets: a shore at one of its ends, or the pool an island stands in (its top just above the surface). */
export function shoreOf(level: Level, f: { y: number; a: number; b: number }, a: number, b: number) {
  const bank = level.water.find(w => Math.abs(w.y - f.y) < 30 && (Math.abs(w.x - b) < 50 || Math.abs(w.x + w.w - a) < 50));
  if (bank) return { w: bank, right: Math.abs(bank.x - b) < 50 };
  const isle = level.water.find(w => w.x <= f.a && w.x + w.w >= f.b && w.y - f.y >= -5 && w.y - f.y < 70);
  return isle ? { w: isle, right: f.b - b < a - f.a } : null; // on an island: the end nearer its edge
}

/** Shortest clear floor a running dinosaur needs (px), and the most of a longer one it takes (its plants make way). */
export const RUN_ROOM = 260, RUN_MAX = 360;
/** The longest clear stretch of one floor, off pads, water, the pterodactyl and the pieces that stay; null if none is RUN_ROOM long. */
export function runStretch(level: Level, ds: readonly Decor[]): { y: number; a: number; b: number } | null {
  let best: { y: number; a: number; b: number } | null = null;
  for (const f of floors(level)) {
    for (const [a, b] of clearRuns(level, f, ds)) {
      if (b - a < RUN_ROOM || (best && b - a <= best.b - best.a)) continue;
      const m = (a + b) / 2, half = Math.min(b - a, RUN_MAX) / 2;
      if ([m - half, m, m + half].every(x => clearOfPlay(level, x, f.y) && pteroDist(level, { x, y: f.y - 20 }) > 50)) best = { y: f.y, a: m - half, b: m + half };
    }
  }
  return best && { y: best.y, a: Math.round(best.a), b: Math.round(best.b) };
}

/** What grows or lies on a pool's bed, per biome (hot springs: mineral crusts). */
const BED: Record<Level['biome'], DecorKind[]> = {
  plains: ['kelp', 'weed', 'weed', 'bedrock', 'shell', 'kelp'], jungle: ['kelp', 'kelp', 'weed', 'shell', 'bedrock', 'kelp'], desert: ['kelp', 'weed', 'shell', 'kelp', 'bedrock'],
  winter: ['weed', 'bedrock', 'bedrock', 'kelp', 'shell'], volcano: ['crust', 'crust', 'bedrock'], caves: ['bedrock', 'weed', 'bedrock', 'shell'],
};
/** What floats, per biome; and where reeds stand at the banks. */
const FLOAT: Record<Level['biome'], DecorKind[]> = { plains: ['lily'], jungle: ['lily', 'lily', 'driftwood'], desert: ['driftwood'], winter: ['floe'], volcano: ['scum'], caves: [] }; // caves: still pools, nothing floats
/** Half the widest floating group (px): the whole of it keeps clear of pads and rock. */
const FLOAT_HALF = 30;
const REEDS: Record<Level['biome'], boolean> = { plains: true, jungle: true, desert: true, winter: false, volcano: false, caves: false };

/**
 * The beds of the level's pools, seen through the water: each rock top under a surface, and where a pool runs to the
 * level's bottom, its open bottom edge. `depth`: from the (highest) surface over it, for how tall a plant may grow.
 */
export function poolBeds(level: Level): { y: number; a: number; b: number; depth: number; pool: number }[] {
  const out: { y: number; a: number; b: number; depth: number; pool: number }[] = [], tops = floors(level);
  const over = (x: number, y: number) => level.water.map((o, i) => ({ o, i })).filter(({ o }) => x >= o.x && x <= o.x + o.w && o.y < y && o.y + o.h >= y - 2).sort((p, q) => p.o.y - q.o.y)[0];
  const add = (y: number, a: number, b: number) => {
    for (const [p, q] of subtract([[a, b]], out.filter(o => o.y === y).map(o => [o.a, o.b] as [number, number]))) {
      const top = over((p + q) / 2, y);
      if (top && q - p >= 24 && y - top.o.y >= 16) out.push({ y, a: p, b: q, depth: y - top.o.y, pool: top.i });
    }
  };
  for (const w of level.water) {
    const bot = w.y + w.h;
    for (const f of tops) if (f.y > w.y + 8 && f.y <= bot) add(f.y, Math.max(f.a, w.x), Math.min(f.b, w.x + w.w));
    if (bot >= level.height - 4) for (const [a, b] of subtract([[w.x, w.x + w.w]], level.solids.filter(r => r.y <= bot - 2 && r.y + r.h > bot - 2).map(r => [r.x, r.x + r.w] as [number, number]))) add(bot, a, b);
  }
  return out;
}

// ---------- tumbleweeds ----------

/** A leg of a tumbleweed's path: rolling along a floor, or falling off a ledge. Times in seconds from breaking loose. */
export interface TumbleLeg { t0: number; t1: number; x0: number; x1: number; y0: number; y1: number; fall: boolean }
/** How the path ends: rolled off the level, fell out of it or into water ('gone'), or lodged against a wall and broke up. */
export interface TumbleRoute { legs: TumbleLeg[]; end: 'gone' | 'breaks'; rest: number; phase: number }
export const TUMBLE_SPEED = 55;
const G = 520, HOP = -90; // px/s², a light thing falling; px/s, the little hop off a ledge

/** The path of a tumbleweed breaking loose from a scrub at (x, y) and blown towards dir. */
export function tumbleRoute(level: Level, x: number, y: number, dir: 1 | -1): TumbleRoute {
  const legs: TumbleLeg[] = [];
  let t = 0, cx = x, cy = y, end: TumbleRoute['end'] = 'gone';
  for (let hop = 0; hop < 4; hop++) {
    // roll to the end of this floor, or to a wall rising from it
    const floor = level.solids.filter(r => r.y === cy && cx >= r.x - 1 && cx <= r.x + r.w + 1);
    if (!floor.length) break;
    let stop = dir > 0 ? Math.max(...floor.map(r => r.x + r.w)) : Math.min(...floor.map(r => r.x));
    const wall = level.solids.filter(r => r.y < cy - 4 && r.y + r.h > cy - 30 && (dir > 0 ? r.x >= cx && r.x < stop + 1 : r.x + r.w <= cx && r.x + r.w > stop - 1));
    const hitWall = wall.length > 0;
    if (hitWall) stop = dir > 0 ? Math.min(...wall.map(r => r.x)) - 12 : Math.max(...wall.map(r => r.x + r.w)) + 12;
    const off = !hitWall && (stop <= 0 || stop >= level.width);
    if (off) stop = dir > 0 ? level.width + 30 : -30;
    const dt = Math.abs(stop - cx) / TUMBLE_SPEED;
    legs.push({ t0: t, t1: t + dt, x0: cx, x1: stop, y0: cy, y1: cy, fall: false });
    t += dt; cx = stop;
    if (hitWall) { end = 'breaks'; break; }
    if (off) break;
    // hop off the ledge: a parabola down to the next floor, out of the level, or into water
    const vx = TUMBLE_SPEED * dir;
    let tl = 0.05, lx = cx, ly = cy, landed: Rect | undefined;
    for (; tl < 6; tl += 0.01) {
      lx = cx + vx * tl; ly = cy + HOP * tl + G * tl * tl / 2;
      landed = ly > cy ? level.solids.find(r => lx >= r.x && lx <= r.x + r.w && ly >= r.y && cy < r.y) : undefined;
      if (landed || ly > level.height + 40 || lx < -30 || lx > level.width + 30) break;
    }
    const fy = landed ? landed.y : ly;
    if (landed) tl = (-HOP + Math.sqrt(HOP * HOP + 2 * G * (fy - cy))) / G; // land exactly on the floor's top
    legs.push({ t0: t, t1: t + tl, x0: cx, x1: cx + vx * tl, y0: cy, y1: fy, fall: true });
    t += tl; cx += vx * tl; cy = fy;
    const wet = level.water.some(w => cx >= w.x && cx <= w.x + w.w && w.y <= fy + 1 && w.y + w.h >= fy - 1);
    if (!landed || wet) break;
  }
  return { legs, end, rest: 1.5 + u01(Math.round(x), Math.round(y)) * 2.5, phase: u01(Math.round(y), Math.round(x)) * 10 };
}

/** Route length, s (rolling and falling; a weed that lodges against a wall spends 0.8 s more falling apart). */
export const routeTime = (r: TumbleRoute) => (r.legs[r.legs.length - 1]?.t1 ?? 0) + (r.end === 'breaks' ? 0.8 : 0);

/**
 * Where a tumbleweed is at game time t: rolling (with small bounces) or falling, its spin (radians), and once lodged against
 * a wall how far it has broken up (0..1). null while it is gone (after leaving, before the next one breaks loose).
 */
export function tumbleAt(r: TumbleRoute, t: number): { x: number; y: number; spin: number; broken: number } | null {
  const total = routeTime(r), cycle = total + r.rest, tau = (((t + r.phase) % cycle) + cycle) % cycle;
  if (tau >= total || !r.legs.length) return null;
  const last = r.legs[r.legs.length - 1]!;
  if (tau >= last.t1) return { x: last.x1, y: last.y1, spin: 0, broken: (tau - last.t1) / 0.8 };
  const leg = r.legs.find(l => tau < l.t1)!, u = (tau - leg.t0) / Math.max(1e-6, leg.t1 - leg.t0), x = leg.x0 + (leg.x1 - leg.x0) * u;
  const tl = tau - leg.t0;
  const y = leg.fall ? Math.min(leg.y0 + HOP * tl + G * tl * tl / 2, leg.y1) : leg.y0 - Math.abs(Math.sin((x - leg.x0) / 17)) * 5; // small bounces rolling
  return { x, y, spin: x / 9, broken: 0 };
}

// ---------- the running dinosaur ----------

/** Ground its feet cover per run frame (px, from the planted foot in the run frames): ground speed = this / the frame's time, so they do not slide. */
export const DINO_STEP = 9;
/** Its clips as long as the manifest makes them (s), and its ground speed (px/s). */
export interface DinoClips { look: number; peck: number; speed: number }
/** What the little dinosaur does at time t, a pure function of its stretch and the clock (every machine sees the same):
 *  errands round its stretch, left end, middle, right end, middle (so it runs on through the middle and turns only at the
 *  ends), stopping at each spot to look round, peck, or just stand. `at`: seconds into the clip. */
export function dinoAt(d: Pick<Decor, 'x' | 'left' | 'right'>, t: number, c: DinoClips): { x: number; dir: 1 | -1; clip: 'run' | 'look' | 'peck' | 'still'; at: number } {
  const span = Math.max(1, d.right - d.left), seed = Math.round(d.x), P = span / 2 / c.speed + Math.max(c.look, c.peck) + 1.2;
  const spot = (n: number) => { const q = ((n % 4) + 4) % 4, j = (u01(n, seed) - 0.5) * span * 0.2; return q === 0 ? d.left + Math.abs(j) / 2 : q === 2 ? d.right - Math.abs(j) / 2 : (d.left + d.right) / 2 + j; };
  const k = Math.floor(t / P), u = t - k * P, from = spot(k - 1), to = spot(k), dur = Math.abs(to - from) / c.speed, dir: 1 | -1 = to >= from ? 1 : -1;
  if (u < dur) return { x: Math.round(from + (to - from) * (u / dur)), dir, clip: 'run', at: u };
  const h = u01(k, seed + 1), clip = h < 0.4 ? 'look' : h < 0.8 ? 'peck' : 'still';
  return clip !== 'still' && u - dur < c[clip] ? { x: Math.round(to), dir, clip, at: u - dur } : { x: Math.round(to), dir, clip: 'still', at: 0 };
}

/** Half-size (px) of the large pieces set into rock: fitToRock needs rock under all their corners. */
const INSIDE_REACH: Partial<Record<DecorKind, [number, number]>> = { mammoth: [70, 46], hollow: [34, 26] };
/** How far a hollow keeps from caves (their doors, signs and floors) and the start (px). */
export const HOLLOW_CLEAR = 220;
/** Rock beside or under a pool (within 130 px of it, below 60 px over its highest surface once risen): no place for a dry hollow. */
export const wetRock = (level: Level, x: number, y: number) =>
  level.water.some(w => x > w.x - 130 && x < w.x + w.w + 130 && y > Math.min(w.y, w.rise?.to ?? w.y) - 60); // 130: an island column between two pools is wet rock too

/**
 * Real rock: opaque in the terrain picture and inside one of the level's solid rects (the terrain never paints solid
 * outside them, terrain.test). Roots, icicles, drips and pool bases are painted opaque round it too, so opacity alone would seat pieces on them.
 */
export function realRock(level: Pick<Level, 'width' | 'height' | 'solids'>, opaque: (x: number, y: number) => boolean): (x: number, y: number) => boolean {
  const W = level.width, H = level.height, inRect = new Uint8Array(W * H);
  for (const r of level.solids) for (let y = Math.max(0, r.y); y < Math.min(H, r.y + r.h); y++) inRect.fill(1, y * W + Math.max(0, r.x), y * W + Math.min(W, r.x + r.w));
  return (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < W && y < H && inRect[y * W + x] === 1 && opaque(x, y); };
}

/**
 * Moves each piece onto the baked rock: `solid(x, y)` says whether there is real rock there (realRock). Floor pieces sit on the
 * surface, hanging pieces start 2 px inside the underside, face pieces 2 px inside the face, pieces set into rock need rock
 * all round. A piece with no rock within reach is dropped. Run once per level, when the terrain pictures have loaded.
 * `heap`: the back picture's alpha (0-255), for the pieces on a cave's heap (not solid rock). The heap's stones have hard
 * edges; a back wall's top fades in (the painter's haze), so a piece whose ground starts soft is on back wall and dropped.
 * `reach`: a piece's visible half-width (px); all of it must rest on the heap.
 */
export function fitToRock(ds: readonly Decor[], solid: (x: number, y: number) => boolean, heap: (x: number, y: number) => number = (x, y) => (solid(x, y) ? 255 : 0), reach: (d: Decor) => number = () => 12): Decor[] {
  const out: Decor[] = [];
  for (const d of ds) {
    const x = Math.round(d.x);
    if (d.mount === 'ceiling') { // scan up from below the rect's bottom to the first rock in the stem column
      let y = d.y + 24;
      while (y > d.y - 30 && !solid(x, y)) y--;
      if (y > d.y - 30) out.push({ ...d, y: y - 1 }); // from the rock itself, never the tip of a root, icicle or drip painted under it
    } else if (d.mount === 'wall') { // scan out of the rock along the row to the face
      const side = d.dir ?? 1;
      let fx = x - side * 30;
      if (!solid(fx, d.y + 2)) continue;
      while (Math.abs(fx - x) < 60 && solid(fx + side, d.y + 2)) fx += side;
      out.push({ ...d, x: fx - side * (d.kind === 'lava' ? 14 : 4) });
    } else if (d.mount === 'roof') { // down onto the cave's boulders; nothing there (open doorway, no roof) drops it
      // from just over the highest heap: open air there, or it is back wall behind the cave and the piece is dropped
      const top = (cx: number) => { let yy = d.y; while (yy < d.y + ROOF_SCAN - 10 && !heap(cx, yy)) yy++; return heap(cx, yy) >= HARD ? yy : Infinity; }; // a soft top: back wall
      // only where the boulders are flat enough under the whole piece: a straight bottom across a curve looks cut out, past an edge it overhangs;
      // else a little to the side where they are
      const r = Math.max(4, reach(d) - 2), steps = Array.from({ length: Math.ceil(r / 6) }, (_, k) => Math.min(r, (k + 1) * 6));
      const fits = (cx: number) => { const y = top(cx); return y < d.y + ROOF_SCAN - 10 && y > d.y + 4 && steps.every(dx => Math.abs(top(cx - dx) - y) <= 3 && Math.abs(top(cx + dx) - y) <= 3) ? y : 0; };
      for (const dx of ROOF_SHIFT) { const y = fits(x + dx); if (y) { out.push({ ...d, x: x + dx, y: y + 2 }); break; } }
    } else if (d.mount === 'inside') {
      const [rx, ry] = INSIDE_REACH[d.kind] ?? [24, 24]; // the piece's corners must all be rock
      if ([[-rx, -ry], [rx, -ry], [-rx, ry], [rx, ry], [0, 0]].every(([dx, dy]) => solid(x + dx!, d.y + dy!))) out.push(d);
    } else if (d.kind === 'devil' || d.kind === 'sand' || d.mount === 'surface') out.push(d); // on the water: placed by its surface as it stands
    else if (d.mount === 'pad') out.push({ ...d, y: d.y + 2 }); // on the pad's own floor line: the cave's boulders behind are solid in the mask too, and a scan would stop on them
    else { // floor, bed: down from above to the surface, the highest column under the piece's middle
      const top = (cx: number) => { let y = d.y - 30; while (y < d.y + 30 && !(solid(cx - 2, y) || solid(cx, y) || solid(cx + 2, y))) y++; return y; };
      const y = top(x), q = Math.round((WIDTH[d.kind] ?? 0) / 3);
      // a wide piece needs ground under its ends too, or one end floats over a dip or past the edge
      if (y < d.y + 30 && (q < 30 || (Math.abs(top(x - q) - y) <= 5 && Math.abs(top(x + q) - y) <= 5))) out.push({ ...d, y: y + 2 });
      else if (d.mount === 'bed' && y >= d.y + 30 && !solid(x, d.y - 40)) out.push(d); // a pool's open bottom edge (the level's floor): nothing baked to sit on, it rises from the edge
    }
  }
  return out;
}
