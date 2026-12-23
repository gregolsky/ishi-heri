import type { Level } from '../core/level';
import type { Copter } from '../core/copter';
import { hash, type Point, type Rect } from '../core/geom';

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
  | 'roots' | 'moss' | 'rime' | 'weed' | 'bedrock'                             // faces, ceilings and pool beds
  | 'ribcage' | 'cactus' | 'mound' | 'pine' | 'spikes'                         // large pieces (code-drawn)
  | 'fallentree' | 'skeleton' | 'deadtree' | 'iceform' | 'basalt' | 'chartree' | 'lavaflow' // large pieces (SpriteCook stills)
  | 'fossil' | 'painting' | 'crystal' | 'ember' | 'mammoth';                    // set into rock faces (low contrast)
/** How a piece hangs: on a floor (x, y = the ground point), from a ceiling (y = the ceiling), on a rock face (y = the crack). */
export type Mount = 'floor' | 'ceiling' | 'wall' | 'bed' | 'pad' | 'inside' | 'roof';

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
 */
export function clearOfPlay(level: Level, x: number, y: number, underRock = false, approach = PAD_CLEAR): boolean {
  // underRock: the point is under rock (a ledge's underside, a face below its top, inside), so a pad above it does not count
  if (level.caves.some(c => Math.abs(c.floor - y) < 120 && x > c.x - approach && x < c.x + c.w + approach && !(underRock && c.floor < y - 4))) return false;
  if (level.water.some(w => x >= w.x - 25 && x <= w.x + w.w + 25 && w.y <= y && w.y + w.h >= y - 20)) return false;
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
};
/** Jungle floors are the lushest: tighter spacing. */
const LUSH: Record<Level['biome'], number> = { plains: 1, jungle: 0.7, desert: 1.05, winter: 1, volcano: 0.8 };
/** What hangs under ledges, clings to rock faces, and sits low on pad ends, per biome. */
const CEILING: Record<Level['biome'], DecorKind | null> = { plains: 'roots', jungle: 'vine', desert: 'roots', winter: 'icicle', volcano: 'lava' };
const WALL: Record<Level['biome'], DecorKind> = { plains: 'moss', jungle: 'moss', desert: 'roots', winter: 'rime', volcano: 'lava' };
const LOW: Record<Level['biome'], DecorKind> = { plains: 'rocks', jungle: 'rocks', desert: 'rocks', winter: 'snowrock', volcano: 'pebbles' };
/** Pieces that may stand in front of the copters at level edges and bottoms. */
const FRONTABLE: ReadonlySet<DecorKind> = new Set(['grass', 'bush', 'fern', 'leaves', 'jbush', 'drift', 'frostbush', 'scrub']);
/** Narrow pieces for short tops (a step, a pillar) where the usual mix does not fit. */
const SMALL: Record<Level['biome'], DecorKind> = { plains: 'grass', jungle: 'flowers', desert: 'scrub', winter: 'snowrock', volcano: 'cinder' };
/** Roughly how wide each floor piece is (px), so neighbours do not overlap much. */
const WIDTH: Partial<Record<DecorKind, number>> = { fallentree: 97, skeleton: 111, deadtree: 98, iceform: 100, basalt: 77, chartree: 86, lavaflow: 141, ribcage: 120, cactus: 44, mound: 44, pine: 54, spikes: 64, leaves: 80 };
/** A few large pieces per level, per biome. */
const BIG: Record<Level['biome'], DecorKind[]> = { plains: ['ribcage', 'bush'], jungle: ['leaves', 'leaves'], desert: ['cactus', 'mound', 'cactus'], winter: ['pine', 'pine', 'drift'], volcano: ['spikes', 'spikes', 'lump'] }; // the SpriteCook showpieces come from SHOW, a few per level
/** How far pieces keep from a pad's ends along its floor (px): low pieces, and tall ones (over ~40 px). */
export const LOW_CLEAR = 40, PAD_CLEAR = 100;
/** On a pad: keep off the sign (left end, to c.x+66), the door (middle ± this) and the waiting spot (right end, minus this). */
export const PAD_SIGN = 70, PAD_DOOR = 60, PAD_WAIT = 50;
export const TALL: ReadonlySet<DecorKind> = new Set(['bush', 'jbush', 'frostbush', 'fern', 'leaves', 'deadtree', 'iceform', 'basalt', 'chartree', 'ribcage', 'cactus', 'mound', 'pine', 'spikes', 'fire', 'bones', 'runner']);
const NARROW: Record<Level['biome'], DecorKind> = { plains: 'bush', jungle: 'leaves', desert: 'cactus', winter: 'pine', volcano: 'spikes' };
const PAD: Record<Level['biome'], DecorKind[]> = { plains: ['bush', 'grass', 'flowers', 'grass', 'rocks'], jungle: ['fern', 'jbush', 'leaves', 'flowers'], desert: ['scrub', 'cactus', 'rocks', 'mound', 'scrub'], winter: ['drift', 'frostbush', 'pine', 'snowrock', 'drift'], volcano: ['spikes', 'lump', 'pebbles', 'vent', 'cinder'] };
const ROOF: Record<Level['biome'], DecorKind[]> = { plains: ['grass', 'bush', 'flowers'], jungle: ['fern', 'jbush', 'flowers'], desert: ['scrub', 'scrub', 'rocks'], winter: ['drift', 'drift', 'frostbush'], volcano: ['cinder', 'pebbles', 'lump'] };
const BIG_KINDS: ReadonlySet<DecorKind> = new Set(['fallentree', 'skeleton', 'deadtree', 'iceform', 'basalt', 'chartree', 'lavaflow', 'ribcage', 'cactus', 'mound', 'pine', 'spikes']);
const WANTED: Record<Level['biome'], DecorKind[]> = { plains: ['bones', 'campfire', 'fire'], jungle: ['campfire'], desert: ['bones'], winter: [], volcano: [] };
/** Small pieces a named prop may replace. */
const FILLER: ReadonlySet<DecorKind> = new Set(['grass', 'flowers', 'fern', 'scrub', 'rocks', 'jbush', 'bush']);
const LANDMARK: Record<Level['biome'], DecorKind> = { plains: 'ribcage', jungle: 'ribcage', desert: 'ribcage', winter: 'mammoth', volcano: 'ember' }; // winter: a mammoth frozen in the ice
const MOVING: ReadonlySet<DecorKind> = new Set(['sand', 'tumble', 'devil']);
const KEEP: ReadonlySet<DecorKind> = new Set(['bones', 'fire', 'campfire', 'runner', 'fallentree', 'skeleton', 'deadtree', 'iceform', 'basalt', 'chartree', 'lavaflow']);
/** The SpriteCook showpieces per biome: large stills, a few per level (the mammoth is winter's LANDMARK, set into rock). */
const SHOW: Record<Level['biome'], DecorKind[]> = { plains: ['fallentree'], jungle: ['fallentree'], desert: ['skeleton'], winter: ['deadtree', 'iceform'], volcano: ['basalt', 'chartree', 'lavaflow'] };
const INSIDE: Record<Level['biome'], DecorKind[]> = { plains: ['fossil', 'painting'], jungle: ['fossil', 'painting'], desert: ['fossil', 'painting', 'painting'], winter: ['crystal', 'crystal', 'fossil'], volcano: ['ember', 'ember', 'ember', 'fossil'] };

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
      if (level.biome === 'desert' && !windAt(level, (a + b) / 2, f.y - 20, 60)) {
        // something always moves on open desert floor: sand lifting along it, a tumbleweed, a dust devil now and then
        if (b - a >= 70) put('sand', (a + b) / 2, fi);
        if (b - a >= 120) put('tumble', a + 30 + u01(fi, seed + 5) * Math.min(120, b - a - 60), fi + 1);
        if (b - a > 160 && !windAt(level, (a + b) / 2, f.y - 20, 150) && clearOfPlay(level, (a + b) / 2, f.y))
          out.push({ kind: 'devil', x: Math.round((a + b) / 2), y: f.y, left: a + 40, right: b - 40, v: fi % 6, mount: 'floor', dir: breeze });
      }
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

  // set into big rock faces, sparingly: fossils, cave paintings, crystals or ice veins, ember cracks (deep in the rock, any union of solids)
  const rock = (x: number, y: number) => level.solids.some(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
  for (let gy = 120; gy < level.height - 40; gy += 150) for (let gx = 60 + (seed % 90); gx < level.width - 40; gx += 170) {
    const hh = hash(gx, gy + seed), x = gx + (hh % 60) - 30, y = gy + ((hh >>> 6) % 50) - 25;
    if (hh % 7 > (level.biome === 'winter' ? 5 : 4) || !clearOfPlay(level, x, y, true)) continue;
    if (![[-45, -45], [45, -45], [-45, 45], [45, 45], [0, -60], [0, 60], [-60, 0], [60, 0]].every(([dx, dy]) => rock(x + dx!, y + dy!))) continue;
    // now and then a landmark: a giant skeleton (or a big crystal, a deep ember crack) set into the rock, where there is room for it
    const roomy = [[-70, -70], [70, -70], [-70, 70], [70, 70]].every(([dx, dy]) => rock(x + dx!, y + dy!));
    const lm = LANDMARK[level.biome], marks = out.filter(d => d.kind === lm && d.mount === 'inside');
    const ice = lm === 'mammoth'; // big winter faces always get their mammoths, never two on one screen
    const kind = roomy && (ice || (hh >>> 20) % 3 === 0) && marks.length < 2 && marks.every(d => Math.hypot(d.x - x, d.y - y) > (ice ? 600 : 400)) ? lm : INSIDE[level.biome][(hh >>> 8) % INSIDE[level.biome].length]!;
    out.push({ kind, x, y, left: x, right: x, v: (hh >>> 12) % 6, mount: 'inside' });
  }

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
        if (hot && level.water.some(w => x > w.x - 240 && x < w.x + w.w + 240 && Math.abs(w.y - y) < 300)) continue;
        out.push({ kind: wallKind, x, y, left: x, right: x, v: (ri + k + (side > 0 ? 3 : 0)) % 6, mount: 'wall', dir: side });
      }
    }
  }

  // pool beds, seen through the water: water plants and stones (hot springs: stones only), clear of the banks
  for (const [wi, w] of level.water.entries()) {
    const bed = w.y + w.h;
    if (!level.solids.some(s => s.y === bed && s.x < w.x + w.w && s.x + s.w > w.x)) continue;
    for (let x = w.x + 50 + u01(wi, seed + 21) * 30; x < w.x + w.w - 50; x += 40 + u01(Math.round(x), seed + 23) * 50) {
      if (level.caves.some(c => Math.abs(c.floor - bed) < 120 && x > c.x - 100 && x < c.x + c.w + 100)) continue;
      const kind: DecorKind = hot || hash(Math.round(x), seed + 25) % 3 === 0 ? 'bedrock' : 'weed';
      out.push({ kind, x: Math.round(x), y: bed, left: x, right: x, v: hash(Math.round(x), wi) % 6, mount: 'bed' });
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
      for (let i = 0; x < zb - 8; i++, x += 26 + (hash(i, hz) % 24)) {
        const hi = hash(i, hz);
        if (hi % 4 === 0) continue;
        out.push({ kind: PAD[level.biome][(hi >>> 4) % PAD[level.biome].length]!, x: Math.round(x), y: c.floor, left: x, right: x, v: (hi >>> 9) % 6, mount: 'pad', dir: breeze });
      }
    }
    // on the cave's roof and between its boulders (fitted onto the baked cave by fitToRock), off the door and the waiting cloud
    if (!level.race) for (let x = c.x + PAD_SIGN + 10; x < c.x + c.w - 80; x += 34 + (hash(Math.round(x), seed + 71) % 30)) { // race pads have no cave (and no fitting)
      if (Math.abs(x - door) < 24 || hash(Math.round(x), seed + 73) % 3 === 0) continue;
      out.push({ kind: ROOF[level.biome][hash(Math.round(x), seed + 75) % ROOF[level.biome].length]!, x: Math.round(x), y: c.floor - 260, left: x, right: x, v: hash(Math.round(x), ci) % 6, mount: 'roof', dir: breeze });
    }
  }

  // still no named prop on a plains level: a campfire (low) takes a filler's place on any floor
  if (level.biome === 'plains' && !out.some(d => d.kind === 'bones' || d.kind === 'campfire' || d.kind === 'fire')) {
    const spot = out.find(d => (d.mount === 'floor' || d.mount === 'pad') && FILLER.has(d.kind));
    if (spot) spot.kind = 'campfire';
  }

  // plains keep their running dinosaur when there is room for one
  if (level.biome === 'plains') {
    const plants = out.filter(d => d.mount === 'floor' && (d.kind === 'grass' || d.kind === 'flowers' || d.kind === 'bush') && clearOfPlay(level, d.x, d.y, false, PAD_CLEAR));
    if (plants.length >= 4 && !out.some(d => d.kind === 'runner')) plants[Math.floor(plants.length / 3)]!.kind = 'runner';
  }

  // the biome's showpieces (SpriteCook stills; after the runner, which keeps its plants), a few per level where a floor has room for one; the small pieces under it make way
  const spans = floors(level), show = SHOW[level.biome], nShow = level.biome === 'plains' || level.biome === 'jungle' ? 1 : 1 + Math.floor(level.width * level.height / 1.5e6); // green levels keep their steps for the running dinosaur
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

  // a few pieces in front of the copters: at the level's left/right edges or bottom floor, far from all action
  let fronts = 0;
  for (const d of out) {
    if (fronts >= 4 || !FRONTABLE.has(d.kind) || d.mount !== 'floor') continue;
    const edge = d.x < 150 || d.x > level.width - 150, bottom = d.y >= level.height - 150;
    const far = !level.caves.some(c => Math.abs(c.floor - d.y) < 260 && d.x > c.x - 260 && d.x < c.x + c.w + 260) && Math.hypot(d.x - level.start.x, d.y - level.start.y) > 300;
    if ((edge || bottom) && far && hash(d.x, seed + 13) % 3 === 0) { d.front = true; fronts++; }
  }
  return out.sort((a, b) => a.x - b.x);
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

// ---------- the running dinosaur (plains) ----------

/** A tiny ground dinosaur flees smoothly away from the nearest copter, within its ledge. */
export function runnerAt(d: Decor, copters: readonly Copter[], t: number) {
  const nearest = copters.filter(c => c.dead <= 0).sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0];
  const delta = nearest ? d.x - nearest.x : 0, near = nearest && Math.abs(delta) < 220 && Math.abs(nearest.y - (d.y - 30)) < 190;
  const flee = near ? Math.sign(delta || 1) * (220 - Math.abs(delta)) * 0.65 : 0;
  return { x: Math.max(d.left, Math.min(d.right, d.x + flee)), facing: near ? Math.sign(delta || 1) : 1, running: !!near, step: Math.floor(t * (near ? 16 : 3)) % 2 };
}

/** Where a running dinosaur is and which way it faces (1 right, -1 left); moved by stepRunner. */
export interface Runner { x: number; facing: 1 | -1 }
/** Its top speed, px/s: it heads for runnerAt's spot but never jumps there (a copter passing over flipped that spot). */
export const RUN_SPEED = 180;
export function stepRunner(r: Runner | undefined, d: Decor, copters: readonly Copter[], t: number, dt: number): Runner {
  const now = r ?? { x: d.x, facing: 1 }, to = runnerAt(d, copters, t).x, step = Math.max(-RUN_SPEED * dt, Math.min(RUN_SPEED * dt, to - now.x));
  return { x: now.x + step, facing: Math.abs(step) > 1e-6 ? (step > 0 ? 1 : -1) : now.facing };
}

/**
 * Moves each piece onto the baked rock: `solid(x, y)` says whether the terrain image is opaque there. Floor pieces sit on the
 * surface, hanging pieces start 2 px inside the underside, face pieces 2 px inside the face, pieces set into rock need rock
 * all round. A piece with no rock within reach is dropped. Run once per level, when the terrain image has loaded.
 */
/** Half-size (px) of the large pieces set into rock: fitToRock needs rock under all their corners. */
const INSIDE_REACH: Partial<Record<DecorKind, [number, number]>> = { mammoth: [70, 46] };

export function fitToRock(ds: readonly Decor[], solid: (x: number, y: number) => boolean): Decor[] {
  const out: Decor[] = [];
  for (const d of ds) {
    const x = Math.round(d.x);
    if (d.mount === 'ceiling') { // scan up from below the rect's bottom to the first rock in the stem column
      let y = d.y + 24;
      while (y > d.y - 30 && !solid(x, y)) y--;
      if (y > d.y - 30) out.push({ ...d, y: y - 1 });
    } else if (d.mount === 'wall') { // scan out of the rock along the row to the face
      const side = d.dir ?? 1;
      let fx = x - side * 30;
      if (!solid(fx, d.y + 2)) continue;
      while (Math.abs(fx - x) < 60 && solid(fx + side, d.y + 2)) fx += side;
      out.push({ ...d, x: fx - side * (d.kind === 'lava' ? 14 : 4) });
    } else if (d.mount === 'roof') { // down onto the cave's boulders; nothing there (open doorway, no roof) drops it
      let y = d.y;
      while (y < d.y + 230 && !solid(x, y)) y++;
      const top = (cx: number) => { let yy = d.y; while (yy < d.y + 230 && !solid(cx, yy)) yy++; return yy; };
      // only where the boulders are flat enough under the whole piece: a straight bottom across a curve looks cut out
      if (y < d.y + 230 && y > d.y + 4 && Math.abs(top(x - 12) - y) <= 3 && Math.abs(top(x + 12) - y) <= 3) out.push({ ...d, y: y + 2 });
    } else if (d.mount === 'inside') {
      const [rx, ry] = INSIDE_REACH[d.kind] ?? [24, 24]; // the piece's corners must all be rock
      if ([[-rx, -ry], [rx, -ry], [-rx, ry], [rx, ry], [0, 0]].every(([dx, dy]) => solid(x + dx!, d.y + dy!))) out.push(d);
    } else if (d.kind === 'devil' || d.kind === 'sand') out.push(d);
    else { // floor, pad, bed: down from above to the surface, the highest column under the piece's middle
      const top = (cx: number) => { let y = d.y - 30; while (y < d.y + 30 && !(solid(cx - 2, y) || solid(cx, y) || solid(cx + 2, y))) y++; return y; };
      const y = top(x), q = Math.round((WIDTH[d.kind] ?? 0) / 3);
      // a wide piece needs ground under its ends too, or one end floats over a dip or past the edge
      if (y < d.y + 30 && (q < 30 || (Math.abs(top(x - q) - y) <= 5 && Math.abs(top(x + q) - y) <= 5))) out.push({ ...d, y: y + 2 });
    }
  }
  return out;
}
