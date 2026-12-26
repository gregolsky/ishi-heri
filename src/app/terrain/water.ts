import { BIOMES } from './biomes.mjs';
import type { Rect } from '../../core/geom';
import type { Biome, Level } from '../../core/level';
import type { View } from '../camera';
import { drawFish, fishAt } from './fish';
import { bodyShade, FACE_CUT, rockTint, VEIL } from './waterShade.mjs';

type RGB = [number, number, number];
const css = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Where a water surface at height `top` meets rock: x of each meeting, which way the water lies (+1 right), and the rock's rect. */
export function shoreEdges(r: Rect, top: number, solids: Rect[]): { x: number; dir: 1 | -1; rock: Rect }[] {
  const out: { x: number; dir: 1 | -1; rock: Rect }[] = [];
  for (const s of solids) {
    if (s.y > top + 1 || s.y + s.h <= top + 1) continue; // must cross the row just under the surface
    const a = s.x, b = s.x + s.w;
    if (a > r.x && a <= r.x + r.w) out.push({ x: a, dir: -1, rock: s });
    if (b >= r.x && b < r.x + r.w) out.push({ x: b, dir: 1, rock: s });
  }
  return out;
}

/**
 * Where a full pool spills over its lip into a lower one beside it: the stream's x, its top and its foot. Only when the
 * upper pool's surface reaches within 3 px of its rect top (purely visual, the physics knows nothing of it).
 */
export function trickles(water: Rect[], tops: number[], solids: Rect[]): { x: number; y0: number; y1: number }[] {
  const out: { x: number; y0: number; y1: number }[] = [];
  water.forEach((a, i) => {
    const ta = tops[i]!;
    if (ta > a.y + 3) return;
    water.forEach((b, j) => {
      const tb = tops[j]!;
      if (j === i || tb <= ta + 8) return;
      const gapL = a.x - (b.x + b.w), gapR = b.x - (a.x + a.w); // b to the left of a, or to the right
      const lip = (x0: number, x1: number) => Math.min(...solids.filter(s => s.x < x1 && s.x + s.w > x0 && s.y + s.h > ta).map(s => s.y), Infinity);
      if (gapL >= 0 && gapL <= 40 && lip(b.x + b.w, a.x) >= ta - 3) out.push({ x: b.x + b.w - 3, y0: ta, y1: tb });
      if (gapR >= 0 && gapR <= 40 && lip(a.x + a.w, b.x) >= ta - 3) out.push({ x: b.x, y0: ta, y1: tb });
    });
  });
  return out;
}

/** Rows of a body (from its surface `ref`) shaded by the depth gradient; past this the colour no longer changes. */
export const HEAD = 156;
export { bodyShade, FACE_CUT, VEIL };

/**
 * Body i's row range [y0, y1) cut into bands where the same spans are filled: the rect minus earlier bodies that already
 * filled those rows (overlapping rects). `cuts`: extra rows a band must break at.
 */
export function bodyBands(water: readonly Rect[], surf: readonly number[], i: number, y0: number, y1: number, cuts: number[] = []): { y0: number; y1: number; spans: [number, number][] }[] {
  const r = water[i]!, at = new Set([y0, y1, ...cuts]);
  for (let j = 0; j < i; j++) at.add(surf[j]! + 2).add(water[j]!.y + water[j]!.h);
  const ys = [...at].filter(y => y >= y0 && y <= y1).sort((a, b) => a - b), out: { y0: number; y1: number; spans: [number, number][] }[] = [];
  for (let k = 0; k + 1 < ys.length; k++) {
    const y = ys[k]!;
    let spans: [number, number][] = [[r.x, r.x + r.w]];
    for (let j = 0; j < i; j++) {
      const o = water[j]!;
      if (y < surf[j]! + 2 || y >= o.y + o.h) continue;
      spans = spans.flatMap(([a, b]) => [[a, Math.min(b, o.x)], [Math.max(a, o.x + o.w), b]] as [number, number][]).filter(([a, b]) => b > a);
    }
    if (spans.length) out.push({ y0: y, y1: ys[k + 1]!, spans });
  }
  return out;
}

/** Spans [a, b) of rows [y0, y1) less the solid rects that cover all those rows, each narrowed by `ext` on both sides: water drawn there is kept off the rock. */
export function offRock(spans: readonly [number, number][], y0: number, y1: number, solids: readonly Rect[], ext = 0): [number, number][] {
  let out = spans.slice() as [number, number][];
  for (const s of solids) {
    if (s.y > y0 || s.y + s.h < y1 || s.w <= 2 * ext) continue;
    const l = s.x + ext, r = s.x + s.w - ext;
    out = out.flatMap(([a, b]) => [[a, Math.min(b, l)], [Math.max(a, r), b]] as [number, number][]).filter(([a, b]) => b > a);
  }
  return out;
}

/** The parts of spans [a, b) that `open` (offRock of them) left out: the rock. */
export function rockSpans(spans: readonly [number, number][], open: readonly [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of spans) {
    let x = a;
    for (const [c, d] of open) if (c >= a && d <= b) { if (c > x) out.push([x, c]); x = d; }
    if (b > x) out.push([x, b]);
  }
  return out;
}

/**
 * A body alpha `a` split into the pass under the sprites and the veil over them, the same colour, so that bare water
 * composites back to `a` exactly: 1 - (1 - under)(1 - over) = a. What sits between (water life, swimmers) is only veiled.
 */
export function splitAlpha(a: number): [number, number] {
  const over = a * VEIL;
  return [1 - (1 - a) / (1 - over), over];
}

const canvas = (w: number, h: number): HTMLCanvasElement | OffscreenCanvas =>
  typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });

/**
 * The water, drawn live on the game canvas over the terrain (both the WebGL and the PNG terrain), at each body's current
 * surface: the body shaded by depth and a little see-through (the baked bed and wet rock show), drifting ripple dashes,
 * a lit surface line that ripples where something splashes in, foam where it meets rock, a wet band on the rock just
 * above the line, ice (winter), crust (desert), steam and bubbles (volcano hot springs), and a trickle where a full pool spills into a lower one.
 */
export class WaterPainter {
  private waves = new Map<number, { h: Float32Array; v: Float32Array }>();
  private t = 0;
  private level: Level | null = null;
  /** 1: see-through (the game); 0: the old near-opaque water, for before/after previews. */
  clarity = 1;
  /** Per biome and clarity: the depth gradient drawn once (a column per row phase) and the deep tail as a 4-row pattern. */
  private fills = new Map<string, { head: HTMLCanvasElement | OffscreenCanvas; tail: CanvasPattern | null }>();

  private ripCache = new Map<number, { top: number; cv: HTMLCanvasElement | OffscreenCanvas }>();
  /** Body i's ripple rows at no drift, 48 px wider than the body (the slide room), one canvas row per dash row. */
  private ripples(i: number, r: Rect, top: number, ramp: RGB[]) {
    const had = this.ripCache.get(i);
    if (had && had.top === top) return had.cv;
    const n = ramp.length, rows = Math.max(1, Math.ceil(70 / 3)), cv = canvas(r.w + 48, rows), c = cv.getContext('2d')! as CanvasRenderingContext2D;
    for (let k = 0; k < rows; k++) {
      const y = top + 4 + k * 3, d = (y - top) / 70;
      c.fillStyle = css(ramp[Math.min(n - 1, Math.round((0.8 - d * 0.4) * (n - 1)))]!, 0.75 - d * 0.6);
      for (let cx = -1; cx * 24 < r.w + 24; cx++) { // a dash per 24 px cell, starting at its cell's left edge
        const hsh = hash(cx, y);
        if (hsh > 0.45) continue;
        c.fillRect(24 + cx * 24, k, 3 + Math.floor(hsh * 18 * (1 - d)), 1);
      }
    }
    this.ripCache.set(i, { top, cv });
    return cv;
  }

  /** pass 0: the whole body; 1: its part under the sprites; 2: the veil over them (splitAlpha); 3: the tint on rock (as baked); 4: what 3 adds to the veil. */
  private fill(g: CanvasRenderingContext2D, biome: string, ramp: RGB[], pass: 0 | 1 | 2 | 3 | 4) {
    const key = `${biome}|${this.clarity}|${pass}`, tint = (a: number, t: number) => a * rockTint(t);
    const alpha = (a: number, t: number) => pass === 4 ? Math.max(0, 1 - (1 - tint(a, t)) / (1 - a * VEIL)) : pass === 3 ? tint(a, t) : pass ? splitAlpha(a)[pass - 1]! : a;
    let f = this.fills.get(key);
    if (!f) {
      const n = ramp.length, head = canvas(4, HEAD), tail = canvas(1, 4), hg = head.getContext('2d')!, tg = tail.getContext('2d')!;
      for (let p = 0; p < 4; p++) for (let t = 0; t < HEAD; t++) { // column p: a surface at a row with y & 3 = p
        const [idx, a] = bodyShade(t, p + t, n, this.clarity);
        hg.fillStyle = css(ramp[idx]!, alpha(a, t)); hg.fillRect(p, t, 1, 1);
      }
      for (let y = 0; y < 4; y++) { const [idx, a] = bodyShade(HEAD, y, n, this.clarity); tg.fillStyle = css(ramp[idx]!, alpha(a, HEAD)); tg.fillRect(0, y, 1, 1); }
      f = { head, tail: g.createPattern(tail as CanvasImageSource, 'repeat') };
      this.fills.set(key, f);
    }
    return f;
  }

  /** Something hit the water at x: the surface there dips and the dip runs out along it. */
  splash(x: number, vDown: number) {
    this.level?.water.forEach((r, i) => {
      if (x < r.x || x >= r.x + r.w) return;
      const s = this.wave(i, r), c = Math.floor((x - r.x) / 4);
      for (let k = -2; k <= 2; k++) if (s.v[c + k] !== undefined) s.v[c + k]! += vDown * 0.05 * (1 - Math.abs(k) / 3);
    });
  }

  private wave(i: number, r: Rect) {
    let s = this.waves.get(i);
    if (!s) { const n = Math.ceil(r.w / 4) + 1; s = { h: new Float32Array(n), v: new Float32Array(n) }; this.waves.set(i, s); }
    return s;
  }

  /** Each body's surface now: `tops[i]` (default its rect top); rising water may climb above its rect. */
  private surfaces(level: Level, tops?: readonly number[]) {
    return level.water.map((r, i) => Math.max(r.rise?.to ?? r.y, Math.min(r.y + r.h, Math.round(tops?.[i] ?? r.y))));
  }

  /**
   * The body, darker with depth, a little see-through near the top so the bed and wet rock read through it. The gradient
   * is drawn once and stretched across each span (one draw per band, not one per row); the deep rest is a pattern.
   * Called inside the world transform.
   */
  private body(g: CanvasRenderingContext2D, level: Level, view: View, surf: readonly number[], pass: 0 | 1 | 2) {
    const ramp = (BIOMES[level.biome as Biome] as unknown as { water: RGB[] }).water, ox = Math.round(view.x), oy = Math.round(view.y);
    level.water.forEach((r, i) => {
      const top = surf[i]!, bot = r.y + r.h;
      if (top >= bot || r.x > ox + view.w || r.x + r.w < ox || top > oy + view.h || bot < oy) return;
      const above = this.basinAbove(level, surf, i), ref = above >= 0 ? surf[above]! : top;
      const y0 = Math.max(above >= 0 ? r.y : top + 2, oy), y1 = Math.min(bot, oy + view.h), fill = this.fill(g, level.biome, ramp, pass);
      // under the sprites the body lies behind the rock (drawn after it); the veil over them is kept off the rock
      // the veil reaches FACE_CUT over the rock's edge, to its painted face (the bake allows for it); rising water's rock isn't
      // tinted in the bake (its surface moves): over the sprites it gets the baked tint live, less the veil where that lies
      const rock = pass === 1 ? [] : level.solids, cuts = [ref + HEAD, ...rock.flatMap(s => [s.y, s.y + s.h])], ext = pass === 2 ? FACE_CUT : 0;
      const tint = r.rise && pass !== 1 ? this.fill(g, level.biome, ramp, 3) : null, rest = tint && ext ? this.fill(g, level.biome, ramp, 4) : null;
      const lay = (f: typeof fill, a: number, b: number, y0: number, y1: number) => {
        if (y0 < ref + HEAD) g.drawImage(f.head as CanvasImageSource, ref & 3, y0 - ref, 1, y1 - y0, a, y0, b - a, y1 - y0);
        else if (f.tail) { g.fillStyle = f.tail; g.fillRect(a, y0, b - a, y1 - y0); }
      };
      for (const band of bodyBands(level.water, surf, i, y0, y1, cuts)) {
        const open = offRock(band.spans, band.y0, band.y1, rock, ext);
        for (const [a, b] of open) lay(fill, a, b, band.y0, band.y1);
        if (tint) for (const [a, b] of rockSpans(band.spans, open)) lay(tint, a, b, band.y0, band.y1);
        if (rest) for (const [a, b] of rockSpans(open, offRock(band.spans, band.y0, band.y1, rock))) lay(rest, a, b, band.y0, band.y1);
      }
    });
  }

  /** Body i's surface line, riding the springs. `under`: drawn before the rock picture, unclipped, so it meets the painted face; else kept off the rects. */
  private surfaceLine(g: CanvasRenderingContext2D, level: Level, r: Rect, i: number, top: number, under: boolean) {
    const B = BIOMES[level.biome as Biome] as unknown as { water: RGB[]; waterHi: RGB }, ramp = B.water, n = ramp.length, hi = B.waterHi, s = this.wave(i, r), cols = s.h.length;
    // runs of columns at the same height (and light) are one rect: calm water is a few rects, not hundreds
    const base = new Path2D(), lit = new Path2D(), dim = new Path2D();
    let k0 = 0;
    for (let k = 1; k <= cols; k++) {
      const x0 = r.x + k0 * 4, y = top + Math.round(s.h[k0]!), on = hash(k0, Math.floor(this.t * 2 + k0 * 0.3)) > 0.25;
      if (k < cols && r.x + k * 4 < r.x + r.w && top + Math.round(s.h[k]!) === y && (hash(k, Math.floor(this.t * 2 + k * 0.3)) > 0.25) === on) continue;
      const x1 = Math.min(r.x + r.w, r.x + k * 4);
      if (x1 > x0) { base.rect(x0, Math.min(y, top), x1 - x0, Math.max(1, top + 2 - Math.min(y, top))); (on ? lit : dim).rect(x0, y, x1 - x0, 1); }
      k0 = k;
    }
    g.save();
    if (!under) { g.beginPath(); for (const [a, b] of offRock([[r.x, r.x + r.w]], top - 2, top + 3, level.solids)) g.rect(a, top - 8, b - a, 16); g.clip(); } // a rock standing in the pool keeps its face
    g.fillStyle = css(ramp[n - 3]!); g.fill(base);
    g.fillStyle = css(hi); g.fill(lit);
    g.fillStyle = css(ramp[n - 2]!); g.fill(dim);
    g.restore();
  }

  /** Foam (ice in winter, pale mineral crust in the desert and at hot springs) where the surface meets rock, from `reach` px inside the rect. */
  private foam(g: CanvasRenderingContext2D, level: Level, r: Rect, top: number, reach: number) {
    const B = BIOMES[level.biome as Biome] as unknown as { top: RGB[] };
    for (const e of shoreEdges(r, top, level.solids)) {
      if (level.biome === 'winter') { // an ice shelf frozen out from the rock
        const len = 8 + Math.floor(hash(e.x, top) * 16) + reach, x0 = e.x - e.dir * reach;
        g.fillStyle = css(B.top[5]!); g.fillRect(e.dir > 0 ? x0 : x0 - len, top - 1, len, 2);
        g.fillStyle = css(B.top[3]!); g.fillRect(e.dir > 0 ? x0 : x0 - len + 2, top + 1, len - 2, 1);
        continue;
      }
      const hot = level.biome === 'volcano', foam: RGB = hot ? [214, 206, 176] : level.biome === 'desert' ? [236, 222, 196] : [228, 236, 240];
      g.fillStyle = css(foam);
      const f = Math.floor(this.t * 6);
      for (let j = -reach; j < 16; j++) { // a churn of foam against the rock, thinning outward (from inside the rect: the rock picture covers what lies on it)
        const k = Math.max(0, j);
        if (hash(j + e.x, f + (j >> 2)) > 0.95 - k * 0.05) continue;
        const x = e.x + e.dir * j + (e.dir > 0 ? 0 : -1);
        g.fillRect(x, top - (k < 4 && hash(j, f) < 0.5 ? 1 : 0), 1, 1);
        if (k < 9 && hash(j * 3 + e.x, f) < 0.6) g.fillRect(x, top + 1, 1, 1);
        if (k < 4 && hash(j * 7 + e.x, f) < 0.5) g.fillRect(x, top + 2, 1, 1);
      }
    }
  }

  /** A stepped basin: the body right over body i (filled), whose depth i carries on, with no surface of its own; or -1. */
  private basinAbove(level: Level, surf: readonly number[], i: number) {
    const r = level.water[i]!;
    return level.water.findIndex((o, j) => j !== i && Math.abs(o.y + o.h - r.y) <= 1 && o.x < r.x + r.w && o.x + o.w > r.x && surf[j]! < r.y);
  }

  /** Set by drawUnder for the draw that follows it this frame: that draw lays only the veil. */
  private veil = false;

  /**
   * Before the sprites (the game): most of the body's opacity, then the fish in it. The water life the decor draws next
   * and the swimmers after it sit between this and draw's veil, so they read clearly, only lightly tinted.
   */
  drawUnder(g: CanvasRenderingContext2D, level: Level, view: View, tops?: readonly number[], clock?: number) {
    const surf = this.surfaces(level, tops), ox = Math.round(view.x), oy = Math.round(view.y);
    g.save();
    g.imageSmoothingEnabled = false;
    g.translate(-ox, -oy);
    this.body(g, level, view, surf, 1);
    if (clock !== undefined) for (const f of fishAt(level.water, surf, clock, level.solids)) if (f.x > ox - 40 && f.x < ox + view.w + 40 && f.y > oy && f.y < oy + view.h) drawFish(g, f, level.biome);
    level.water.forEach((r, i) => { // the surface and foam reach under the rock picture, to its painted face
      const top = surf[i]!;
      if (top >= r.y + r.h || r.x > ox + view.w || r.x + r.w < ox || top > oy + view.h || r.y + r.h < oy || this.basinAbove(level, surf, i) >= 0) return;
      this.surfaceLine(g, level, r, i, top, true);
      this.foam(g, level, r, top, FACE_CUT);
    });
    g.restore();
    this.veil = true;
  }

  /**
   * Drawn after the sprites: the body is see-through, so the bed, the back rock and whatever is under the surface show
   * through it, dimmer and bluer with depth. `tops[i]`: water body i's surface now (default: its rect top); its rect
   * bottom stays the floor of the body. `clock`: game time, for the fish (the same for every player).
   */
  draw(g: CanvasRenderingContext2D, level: Level, view: View, dt: number, tops?: readonly number[], clock?: number) {
    if (this.level !== level) { this.level = level; this.waves.clear(); this.ripCache.clear(); }
    this.t += dt;
    const B = BIOMES[level.biome as Biome] as unknown as { water: RGB[]; waterHi: RGB; top: RGB[] };
    const ramp = B.water, n = ramp.length, hi = B.waterHi, hot = level.biome === 'volcano', ox = Math.round(view.x), oy = Math.round(view.y);
    const surf = this.surfaces(level, tops), pass = this.veil ? 2 : 0;
    this.veil = false;
    g.save();
    g.imageSmoothingEnabled = false; // the gradient column is stretched sideways: no blur into its neighbours
    g.translate(-ox, -oy);
    if (!pass && clock !== undefined) for (const f of fishAt(level.water, surf, clock, level.solids)) if (f.x > ox - 40 && f.x < ox + view.w + 40 && f.y > oy && f.y < oy + view.h) drawFish(g, f, level.biome);
    this.body(g, level, view, surf, pass);
    level.water.forEach((r, i) => {
      const top = surf[i]!, bot = r.y + r.h;
      if (top >= bot || r.x > ox + view.w || r.x + r.w < ox || top > oy + view.h || bot < oy) return;
      const s = this.wave(i, r), cols = s.h.length;
      for (let k = 0; k < cols; k++) { // springs: each column pulled back and by its neighbours, damped
        const l = s.h[k - 1] ?? 0, rr = s.h[k + 1] ?? 0;
        s.v[k]! += ((l + rr - 2 * s.h[k]!) * 30 - s.h[k]! * 8 - s.v[k]! * 2.5) * dt;
      }
      for (let k = 0; k < cols; k++) s.h[k]! += s.v[k]! * dt;
      if (this.basinAbove(level, surf, i) >= 0) return;
      // ripple dashes drifting along, thinner and fainter with depth: each row is a fixed run of dashes that slides, so
      // the rows are drawn once per body (and surface height) and each frame blits one slice per row
      const rip = this.ripples(i, r, top, ramp), rows = Math.ceil((Math.min(bot, top + 70) - top - 4) / 3);
      for (let k = 0; k < rows; k++) {
        const y = top + 4 + k * 3, drift = Math.round((this.t * (8 + (y % 7)) * ((y >> 1) & 1 ? 1 : -1)) % 24);
        for (const [a, b] of offRock([[r.x, r.x + r.w]], y, y + 1, level.solids)) g.drawImage(rip as CanvasImageSource, 24 - drift + a - r.x, k, b - a, 1, a, y, b - a, 1);
      }
      this.surfaceLine(g, level, r, i, top, false);
      // where the surface meets rock: a wet band above (over the rock); foam and ice under the rock picture (drawUnder), so they start at its painted face
      // the wet band lies on the rock's face, flush at a still pool's line (surface.mjs); rising water's line meets uneven rock, so none there
      if (!r.rise) for (const e of shoreEdges(r, top, level.solids)) { // dark (a warm line read as a seam of lava)
        const band = (w: number, y: number, h: number) => { const y0 = Math.max(y, e.rock.y), ww = Math.min(w, e.rock.w); if (y + h > y0) g.fillRect(e.dir > 0 ? e.x - ww : e.x, y0, ww, y + h - y0); }; // on the rock's rect only
        for (let k = 0; k < 3; k++) { g.fillStyle = `rgba(8,12,22,${hot ? 0.12 : 0.2})`; band(8 * (k + 1), top - 6 + k, 6 - k); }
        g.fillStyle = 'rgba(8,12,22,0.25)'; band(30, top - 1, 1);
      }
      if (!pass) this.foam(g, level, r, top, 0);
      if (hot) { // hot springs: bubbles rising and popping, steam drifting up off the surface
        for (let k = 0; k * 26 < r.w; k++) {
          const ph = (this.t * 0.6 + hash(k, i)) % 1, bx = r.x + k * 26 + Math.floor(hash(k, i + 3) * 20), by = Math.round(top + 2 + (1 - ph) * 22);
          if (hash(k, i + 5) > 0.5 || by >= bot) continue;
          g.fillStyle = css(ramp[n - 1]!, 0.7); g.fillRect(bx, by, ph > 0.9 ? 2 : 1, 1);
        }
        for (let k = 0; k * 34 < r.w; k++) {
          const ph = (this.t * 0.25 + hash(k, i + 7)) % 1, sx = r.x + k * 34 + Math.round(Math.sin(this.t + k) * 3 + ph * 6);
          g.fillStyle = `rgba(236,236,228,${(0.22 * (1 - ph)).toFixed(3)})`;
          g.fillRect(sx, Math.round(top - 4 - ph * 26), 3 + Math.round(ph * 5), 2);
        }
      }
    });
    for (const tr of trickles(level.water, surf, level.solids)) { // a full pool spilling over its lip into a lower one
      for (let y = tr.y0; y < tr.y1; y++) for (let k = 0; k < 3; k++) {
        const lit = hash(k, Math.floor(y / 3 - this.t * 14)) > 0.6;
        g.fillStyle = css(lit ? hi : ramp[n - 2 - (k & 1)]!, 0.85); g.fillRect(tr.x + k, y, 1, 1);
      }
      g.fillStyle = 'rgba(230,238,242,1)';
      for (let k = -4; k < 7; k++) if (hash(k, Math.floor(this.t * 8)) < 0.5) g.fillRect(tr.x + k, tr.y1 - (hash(k, 5) < 0.4 ? 1 : 0), 1, 1);
    }
    g.restore();
  }
}
