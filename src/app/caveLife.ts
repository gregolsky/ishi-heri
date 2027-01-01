import type { Point, Rect } from '../core/geom';
import type { Level } from '../core/level';
import { decorFor } from './decor';
import { drawFrame, frameAt, type SpriteSet } from './sprites';
import { openRuns } from './terrain/fish';
import { NORMAL, outlineAt, type Edges } from './terrain/rockEdge';

/**
 * The caves' small life, harmless and silent: glowing spiders, crawlers and the odd centipede walking on the rock (floors,
 * faces, undersides, round the corners), axolotls in the deeper water. Only a picture, worked out on each computer from
 * the level, the clock and where the copters are: placed by code from the level's rock and water (seeded by its name),
 * so every cave map has them without edits; nothing of it is in the rules or the protocol. A copter or its lantern coming
 * near sends the walkers scuttling off along their rock and the axolotls darting away or turning to look; it all comes
 * back when the copter has gone. In the dark only their `-glow` pixels show, dim, lighting nothing.
 */
export type LifeKind = 'glow-spider' | 'crawler' | 'centipede' | 'axolotl';

/** A walker's stretch of rock: one rect's outline from `s0` to `s1` (px round it, clockwise from its top-left corner), all of it open air beside. */
export interface Walk { rect: Rect; s0: number; s1: number }
/**
 * Where a creature lives: a walker on its range (`walk`) of a stretch of rock (`lim`: the whole stretch, which a scuttle or a
 * centipede's tail may use), an axolotl in a band of pool `pool` (y fixed, x from `a` to `b`).
 */
export interface Home { kind: LifeKind; seed: number; walk?: Walk; lim?: [number, number]; swim?: { pool: number; a: number; b: number; y: number }; sprite: string }
/** A creature now: where (anchor: its feet on the rock, or its middle in the water), turned by `ang` (0: on a floor), facing (`dir` 1: its picture as drawn, walking right), which clip and how far into it. Centipedes: `body`, the segments behind the head. */
export interface Critter { kind: LifeKind; sprite: string; x: number; y: number; ang: number; dir: 1 | -1; clip: string; at: number; body?: { x: number; y: number; ang: number }[] }

/** How near a copter sends them off (px); how far a walker scuttles at most (px); how far an axolotl darts (px). */
export const SCARE = 170, SCUTTLE = 70, DART = 60;
/** About how many show on one screen (960x540): the level's count is its area over the screen's, times this. */
export const PER_SCREEN = 2.5;
const SPEED: Record<LifeKind, number> = { 'glow-spider': 22, crawler: 14, centipede: 10, axolotl: 12 };
/** Each walker's own range along its stretch (px); the shortest stretch it takes. */
const RANGE: Record<LifeKind, number> = { 'glow-spider': 180, crawler: 110, centipede: 160, axolotl: 160 };
const SEG = 9; // a centipede's segment (px)
const BOB = 2; // an axolotl's slow bob (px)
const STEP = 4, GAP = 180; // outline samples (px); creatures at least this far apart
/** A walker keeps this far from a corner (px), and turns back where the painted edge steps more than JUMP px from one px to the next. */
const CORNER = 16, JUMP = 3;
/** At most this many creatures on one screen (960x540), wherever on their ranges they are. */
export const MOST_ON_SCREEN = 5;
/** How far a walker may stray from the middle of its range, a scuttle included (px): the per-screen count allows for it. */
const STRAY = Math.max(...Object.values(RANGE)) / 2 + SCUTTLE;

const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const seedOf = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) | 0;
const inRect = (r: Rect, x: number, y: number) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

/** Places where nothing may walk: the landing strips with their caves and signs, torches, big marks, crystals, roosts, the big spiders' threads, the start, the stone and the tree. */
function keepOut(level: Level): (x: number, y: number) => boolean {
  const spots: [number, number, number][] = [
    ...(level.torches ?? []).map(t => [t.x, t.y - 20, 70] as [number, number, number]),
    ...(level.marks ?? []).map(m => [m.x, m.y, 110] as [number, number, number]),
    ...decorFor(level).filter(d => d.kind === 'crystals' || d.kind === 'geode' || d.kind === 'bigshroom' || d.kind === 'roost').map(d => [d.x, d.y, 50] as [number, number, number]),
    [level.start.x, level.start.y, 120], ...(level.stone ? [[level.stone.x, level.stone.y, 80] as [number, number, number]] : []), ...(level.tree ? [[level.tree.x, level.tree.y - 60, 140] as [number, number, number]] : []),
  ];
  return (x, y) => level.caves.some(c => x > c.x - 50 && x < c.x + c.w + 50 && y > c.floor - 190 && y < c.floor + 30)
    || (level.spiders ?? []).some(s => Math.abs(x - s.x) < 50 && y > s.top - 30 && y < s.low + 70)
    || spots.some(([sx, sy, r]) => Math.hypot(x - sx, y - sy) < r);
}

/**
 * The stretches of rock a walker may use: open air beside them (not rock, not water at its highest, inside the level), off
 * the keep-outs; each straight, on one side of its rock, short of the corners, and (`edges`: the painted rock known) only
 * where the painted edge runs smoothly, so a walker never rounds a corner or jumps a step: it turns back there.
 */
export function walksOf(level: Level, edges?: Edges): Walk[] {
  const out = keepOut(level), wet = level.water.map(w => ({ x: w.x, y: Math.min(w.y, w.rise?.to ?? w.y), w: w.w, h: w.y + w.h - Math.min(w.y, w.rise?.to ?? w.y) }));
  const open = (x: number, y: number) => x > 0 && y > 0 && x < level.width && y < level.height && !level.solids.some(r => inRect(r, x, y)) && !wet.some(w => x >= w.x - 4 && x <= w.x + w.w + 4 && y >= w.y - 6 && y <= w.y + w.h);
  const walks: Walk[] = [];
  for (const r of level.solids) {
    const P = 2 * (r.w + r.h), n = Math.floor(P / STEP), ok: boolean[] = [];
    for (let i = 0; i < n; i++) {
      const p = outlineAt(r, i * STEP), [nx, ny] = NORMAL[p.side]!;
      ok.push(open(p.x + nx * 4, p.y + ny * 4) && open(p.x + nx * 14, p.y + ny * 14) && !out(p.x, p.y)); // room for its body too
    }
    if (ok.every(Boolean)) { walks.push({ rect: r, s0: 0, s1: P }); continue; } // all round it: a loop (outlineAt wraps)
    const start = ok.indexOf(false); // the open runs, going round the loop from a closed sample
    let a = -1;
    for (let i = 1; i <= n; i++) {
      const open = i < n && ok[(start + i) % n];
      if (open && a < 0) a = i;
      if (!open && a >= 0) { if ((i - 1 - a) * STEP >= RANGE.crawler) walks.push({ rect: r, s0: (start + a) * STEP, s1: (start + i - 1) * STEP }); a = -1; }
    }
  }
  // ends pulled in two samples: open air is only checked every STEP px, and a rock meeting this one may lie between
  return walks.flatMap(wk => straight({ ...wk, s0: wk.s0 + 2 * STEP, s1: wk.s1 - 2 * STEP }, edges)).filter(wk => wk.s1 - wk.s0 >= RANGE.crawler);
}

/** A stretch cut into its straight, smooth pieces (see walksOf). */
function straight(wk: Walk, edges?: Edges): Walk[] {
  const r = wk.rect, P = 2 * (r.w + r.h), corners = [0, r.w, r.w + r.h, 2 * r.w + r.h, P], out: Walk[] = [];
  const good = (q: number) => {
    const m = ((q % P) + P) % P;
    if (corners.some(c => Math.abs(m - c) < CORNER)) return false;
    if (!edges) return true;
    for (let x = q - STEP + 1; x <= q; x++) { const d = edges.edge(r, x), before = edges.edge(r, x - 1); if (!(Math.abs(d - before) <= JUMP)) return false; } // false on NaN too: no rock in reach
    return true;
  };
  let a = -1;
  for (let q = wk.s0; q <= wk.s1 + STEP; q += STEP) {
    const ok = q <= wk.s1 && good(q);
    if (ok && a < 0) a = q;
    if (!ok && a >= 0) { out.push({ rect: r, s0: a, s1: q - STEP }); a = -1; }
  }
  return out;
}

/** How far an axolotl's picture reaches from its anchor (px): left, right, up, down (the renderer reads it from the sprites). */
export interface Reach { l: number; r: number; u: number; d: number }
/** Until the sprites are known (and in a picture-less test): the drawn axolotl, 60x40 with its anchor at the body's middle. */
export const AXOLOTL: Reach = { l: 30, r: 30, u: 20, d: 20 };
const homes = new WeakMap<Level, Map<string, Home[]>>();
const edgeIds = new WeakMap<Edges, number>();
let edgeCount = 0;
const edgeId = (e: Edges) => { let id = edgeIds.get(e); if (!id) edgeIds.set(e, id = ++edgeCount); return id; };
/** The level's creatures, once per level (and axolotl size `axo`, and painted rock `edges` once known): none outside the caves. */
export function homesOf(level: Level, axo: Reach = AXOLOTL, edges?: Edges): Home[] {
  const key = `${axo.l},${axo.r},${axo.u},${axo.d},${edges ? edgeId(edges) : 0}`, byLevel = homes.get(level) ?? new Map<string, Home[]>();
  homes.set(level, byLevel);
  let hs = byLevel.get(key);
  if (hs) return hs;
  hs = [];
  if (level.biome === 'caves') {
    const seed = seedOf(level.name), want = Math.max(2, Math.round(level.width * level.height / (960 * 540) * PER_SCREEN)), walks = walksOf(level, edges);
    // apart from the others, and never a sixth on a screen: any screen holding this one and five more would hold all six
    // within a screen of each other, even strayed to the ends of their ranges
    const taken: Point[] = [], free = (x: number, y: number) => taken.every(p => Math.hypot(p.x - x, p.y - y) >= GAP)
      && taken.filter(p => Math.abs(p.x - x) < 960 + 2 * STRAY && Math.abs(p.y - y) < 540 + 2 * STRAY).length < MOST_ON_SCREEN;
    // axolotls: wholly in water (its picture under its lowest surface, which only rises, and above the bed, bobbing BOB px
    // either way), in an open band clear of rock as wide as it is, either way it faces
    const half = Math.max(axo.l, axo.r), top = axo.u + BOB + 2, foot = axo.d + BOB + 2;
    level.water.forEach((w, i) => {
      const room = w.h - top - foot;
      if (room < 4 || w.w < 2 * half + 60) return;
      for (let k = 0; k < Math.min(2, Math.floor(w.w / 260) + 1); k++) {
        const y = Math.round(w.y + top + hash(seed + i, k) * room), runs = openRuns(w.x, w.x + w.w, y - axo.u - BOB, y + axo.d + BOB, level.solids).map(([a, b]) => [a + half, b - half] as const).filter(([a, b]) => b - a >= 40);
        const run = runs[Math.floor(hash(seed + i, k + 9) * runs.length)];
        if (!run) continue;
        const x = (run[0] + run[1]) / 2;
        if (!free(x, y)) continue;
        taken.push({ x, y }); hs!.push({ kind: 'axolotl', seed: seed + i * 31 + k, swim: { pool: i, a: Math.max(run[0], x - RANGE.axolotl / 2), b: Math.min(run[1], x + RANGE.axolotl / 2), y }, sprite: k % 2 ? 'axolotl-b' : 'axolotl' });
      }
    });
    // a centipede where the lantern passes: on the long enough stretch nearest a landing place
    let centipedes = 0;
    const padNear = (wk: Walk) => { const p = outlineAt(wk.rect, (wk.s0 + wk.s1) / 2); return Math.min(...level.caves.map(c => Math.hypot(c.x + c.w / 2 - p.x, c.floor - 60 - p.y))); };
    const long = walks.filter(wk => wk.s1 - wk.s0 >= RANGE.centipede).sort((a, b) => padNear(a) - padNear(b));
    for (const wk of long) {
      const half = RANGE.centipede / 2, mid = wk.s0 + half + hash(seed, 5) * (wk.s1 - wk.s0 - 2 * half), p = outlineAt(wk.rect, mid);
      if (!free(p.x, p.y)) continue;
      taken.push(p); centipedes++;
      hs.push({ kind: 'centipede', seed: seed + 11, walk: { rect: wk.rect, s0: mid - half, s1: mid + half }, lim: [wk.s0, wk.s1], sprite: 'centipede' });
      break;
    }
    // walkers: mostly crawlers and glowing spiders, a centipede now and then (at most two a level), spread over the stretches
    for (let k = 0, tries = 0; hs.length < want + (hs.filter(h => h.kind === 'axolotl').length) && tries < want * 12 && walks.length; tries++) {
      const wk = walks[Math.floor(hash(seed, tries * 7 + 1) * walks.length)]!, u = hash(seed, tries * 7 + 2), pick = hash(seed, tries * 7 + 3);
      const kind: LifeKind = pick < 0.08 && centipedes < 2 ? 'centipede' : pick < 0.45 ? 'glow-spider' : 'crawler', half = RANGE[kind] / 2;
      if (wk.s1 - wk.s0 < RANGE[kind]) continue;
      const mid = wk.s0 + half + u * (wk.s1 - wk.s0 - 2 * half), p = outlineAt(wk.rect, mid);
      if (!free(p.x, p.y)) continue;
      taken.push(p); k++; if (kind === 'centipede') centipedes++;
      hs.push({ kind, seed: seed + tries * 13, walk: { rect: wk.rect, s0: mid - half, s1: mid + half }, lim: [wk.s0, wk.s1], sprite: kind });
    }
  }
  byLevel.set(key, hs);
  return hs;
}

/** Where a creature is along its range at t, without a copter near: it waits a while, then goes to its next spot, and so on. */
export function rangeAt(seed: number, a: number, b: number, speed: number, t: number): { s: number; moving: boolean; dir: 1 | -1 } {
  const P = (b - a) / speed + 6, k = Math.floor(t / P), u = t - k * P, spot = (j: number) => a + hash(seed, j) * (b - a);
  const from = spot(k - 1), to = spot(k), wait = 2 + hash(seed, k + 99) * 4, go = Math.abs(to - from) / speed;
  if (u < wait) return { s: from, moving: false, dir: hash(seed, k + 7) < 0.5 ? 1 : -1 };
  if (u < wait + go) return { s: from + (to - from) * (u - wait) / go, moving: true, dir: to >= from ? 1 : -1 };
  return { s: to, moving: false, dir: to >= from ? 1 : -1 };
}

/**
 * The creatures now, `near`: the live copters (or their lanterns). `still` (reduced motion): each stays on its spot. `edges`:
 * how far the painted rock lies inside the boxes (rockEdge.ts, once its picture is read): the walkers keep to the painted rock.
 */
export function lifeAt(level: Level, t: number, near: readonly Point[], still = false, axo: Reach = AXOLOTL, edges?: Edges): Critter[] {
  return homesOf(level, axo, edges).map(h => {
    const time = still ? 0 : t;
    if (h.swim) { // the axolotl: hovering and swimming its band; a copter near: it darts off, or turns to look
      const r = rangeAt(h.seed, h.swim.a, h.swim.b, SPEED.axolotl, time);
      let x = r.s, dir = r.dir, clip = r.moving ? 'swim' : 'hover';
      const c = near.find(p => Math.hypot(p.x - x, p.y - h.swim!.y) < SCARE);
      if (c && !still) {
        const k = 1 - Math.hypot(c.x - x, c.y - h.swim.y) / SCARE, away = x >= c.x ? 1 : -1;
        if (h.seed % 2) { x = Math.max(h.swim.a, Math.min(h.swim.b, x + away * DART * k)); dir = away; clip = 'swim'; } else { dir = (c.x >= x ? 1 : -1); clip = 'hover'; }
      }
      const y = h.swim.y + (still ? 0 : Math.sin(t * 0.9 + h.seed) * BOB); // under its lowest surface already: the water only rises
      return { kind: h.kind, sprite: h.sprite, x: Math.round(x), y: Math.round(y), ang: 0, dir: dir as 1 | -1, clip, at: time };
    }
    const wk = h.walk!, [lo, hi] = h.lim!, r = rangeAt(h.seed, wk.s0, wk.s1, SPEED[h.kind], time), keep = (q: number) => Math.max(lo, Math.min(hi, q));
    let s = r.s, dir = r.dir, moving = r.moving;
    const here = outlineAt(wk.rect, s), c = near.find(p => Math.hypot(p.x - here.x, p.y - here.y) < SCARE);
    if (c && !still) { // off along its rock, away from the copter, the nearer the further
      const ahead = outlineAt(wk.rect, s + 4), along = (ahead.x - here.x) * (here.x - c.x) + (ahead.y - here.y) * (here.y - c.y) >= 0 ? 1 : -1;
      s = keep(s + along * SCUTTLE * (1 - Math.hypot(c.x - here.x, c.y - here.y) / SCARE)); dir = along; moving = true;
    }
    const at = (q: number) => { const p = outlineAt(wk.rect, q), [nx, ny] = NORMAL[p.side]!, d = (edges && edges.edge(wk.rect, q)) || 0; return { x: p.x - nx * d, y: p.y - ny * d, ang: p.side * Math.PI / 2 }; }, p = at(s);
    const crit: Critter = { kind: h.kind, sprite: h.sprite, x: p.x, y: p.y, ang: p.ang, dir: dir as 1 | -1, clip: moving ? 'walk' : 'sit', at: time };
    if (h.kind === 'centipede') crit.body = Array.from({ length: 7 }, (_, i) => at(keep(s - dir * SEG * (i + 1)))); // its segments behind it, round the corners too, bunched at its stretch's end
    return crit;
  });
}

/** How far the axolotls' frames reach from their anchor, from the sprites (AXOLOTL until they are loaded). */
export function axolotlReach(s: SpriteSet | undefined): Reach {
  const fs = ['axolotl', 'axolotl-b'].flatMap(n => Object.values(s?.m.sprites[n]?.anims ?? {}).flatMap(a => a.frames));
  return fs.length ? { l: Math.max(...fs.map(f => f.ax)), r: Math.max(...fs.map(f => f.w - f.ax)), u: Math.max(...fs.map(f => f.ay)), d: Math.max(...fs.map(f => f.h - f.ay)) } : AXOLOTL;
}

/** Stand-ins until the pictures are in: a small dark body and its glowing dots. */
const STAND_IN: Record<LifeKind, [number, number, string]> = { 'glow-spider': [24, 10, '#7ae0ff'], crawler: [12, 6, '#b8ff7a'], centipede: [9, 8, '#ffb070'], axolotl: [57, 33, '#ff9ad0'] };

/**
 * Draws the creatures in the world's view (`g` already in it), behind the actors. `glow`: only their glowing pixels (their
 * `-glow` twins), over the caves' dark and dimmed, so they show as a few faint dots, never as a light; else the whole creature.
 */
export function drawLife(g: CanvasRenderingContext2D, s: SpriteSet | undefined, cs: readonly Critter[], view: Rect, glow: boolean) {
  const part = (name: string, clip: string, at: number, x: number, y: number, ang: number, dir: number, kind: LifeKind) => {
    if (x < view.x - 60 || x > view.x + view.w + 60 || y < view.y - 60 || y > view.y + view.h + 60) return;
    const sp = s?.m.sprites[glow ? `${name}-glow` : name], a = sp?.anims[clip] ?? sp?.anims.walk ?? sp?.anims.swim ?? (sp && Object.values(sp.anims)[0]);
    g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate(ang);
    if (a && s) {
      // the crawlers are tiny and grey: their spots glow whole and once more over that, so one is noticed
      if (glow && kind === 'crawler') { g.globalAlpha = 1; drawFrame(g, s, a, frameAt(a, at), 0, 0, dir < 0); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.6; }
      drawFrame(g, s, a, frameAt(a, at), 0, 0, dir < 0);
      g.globalCompositeOperation = 'source-over'; if (glow) g.globalAlpha = 0.7;
    } else { const [w, h, c] = STAND_IN[kind], top = kind === 'axolotl' ? -h / 2 : -h; if (!glow) { g.fillStyle = '#20182a'; g.fillRect(-w / 2, top, w, h); } g.fillStyle = c; g.fillRect(dir > 0 ? w / 2 - 4 : -w / 2 + 2, top + 2, 2, 2); }
    g.restore();
  };
  if (glow) g.globalAlpha = 0.7;
  for (const c of cs) {
    if (c.body) c.body.forEach((b, i) => part(i === c.body!.length - 1 ? 'centipede-tail' : 'centipede-body', c.clip, c.at + i * 0.08, b.x, b.y, b.ang, c.dir, c.kind));
    part(c.kind === 'centipede' ? 'centipede-head' : c.sprite, c.clip, c.at, c.x, c.y, c.ang, c.dir, c.kind);
  }
  g.globalAlpha = 1;
}
