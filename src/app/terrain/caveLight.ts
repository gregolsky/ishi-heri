import type { Copter } from '../../core/copter';
import type { Rect } from '../../core/geom';
import type { Level, Torch } from '../../core/level';
import type { Tuning } from '../../core/tuning';
import type { World } from '../../core/world';
import type { View } from '../camera';
import { enterView } from '../debugRender';
import { decorFor } from '../decor';
import { alongOutline, edgesOf, type Edges } from './rockEdge';
import { facingOf } from '../look';

/**
 * The glowing caves are dark: outside the light the whole world view (rock, backdrop, water, sprites) is near black, so
 * a pilot sees only as far as a light reaches. Each copter's lantern lights a pool round it that shrinks the faster it
 * flies (lampSight); lit torches light for good, glowing pieces and waiting passengers faintly. Drawn as one coarse mask
 * with the lights cut out of it, scaled up pixel for pixel. Only pictures, worked out on each computer from the world
 * alone; a host tells its guest only which torches burn (`World.lit`). Nothing of it is in the rules.
 */
type RGB = readonly [number, number, number];

/** How dark the twilight band at the edge of a light is (the user's pick of the three rock shades: the middle one). */
export const CAVE_SHADE = 0.74;
/** The dark (the user's pick of three): how black it is, and how far a lantern lets a pilot see, from the copter's middle to where the light is still clear, hovering (`slow`) and at full speed (`fast`). */
export const DARK = { black: 0.94, slow: 300, fast: 190 } as const;
/** Up to this speed (px/s) the lantern lights its full pool. */
export const SLOW_SPEED = 120;
/** How far a lit torch lets one see, and how near a lantern lights a torch (px from its bowl). */
export const TORCH_SIGHT = 240, TORCH_REACH = 120;
/** Sight is where the light is still clear: the pool's edge (where the dark is full again) lies this much further out. */
export const EDGE = 1.15;
const BOWL = 36, DARK_RGB: RGB = [4, 8, 12], WARM: RGB = [255, 196, 110];
/** The mask's pixel, in screen px (twice as coarse once frames run slow). */
const MASK_PX = 4;
/** Two windows of FPS_WINDOW frames in a row with the median slower than this (ms) make the darkness simpler (coarser, no warm tint); it never goes. */
export const SLOW_FRAME = 24, FPS_WINDOW = 90;
/** Explored cells of the minimap's level (px). */
export const SEEN_CELL = 40;
const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const query = (k: string) => typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(k);
const css = (c: RGB, a = 1) => `rgba(${c.join(',')},${a})`;

/** The copter's top speed in still air: full lean, pedalling flat out (lift · sin maxTilt against drag). */
export const topSpeed = (T: Pick<Tuning, 'lift' | 'maxTilt' | 'dragX'>) => T.lift * Math.sin(T.maxTilt * Math.PI / 180) / T.dragX;

/** How far a lantern lets one see at `speed` (px/s): the full pool up to SLOW_SPEED, shrinking evenly to the smallest at top speed. */
export function lampSight(speed: number, T: Pick<Tuning, 'lift' | 'maxTilt' | 'dragX'>): number {
  const k = Math.min(1, Math.max(0, (speed - SLOW_SPEED) / (topSpeed(T) - SLOW_SPEED)));
  return DARK.slow + (DARK.fast - DARK.slow) * k;
}
/** The sight eased toward `want`: it shrinks fairly quickly (0.15 s) and grows back over about a second (0.33 s), without flicker. */
export function easeSight(now: number, want: number, dt: number): number {
  return want + (now - want) * Math.exp(-dt / (want < now ? 0.15 : 0.33));
}

/** Where a copter's lantern lights torches from: about its middle, ahead of the nose (the rule: the same for every picture of the copter). */
export function lampAt(c: Pick<Copter, 'x' | 'y' | 'ang'>, face: number) {
  const a = c.ang * Math.PI / 180, dx = 84 * face, dy = -4;
  return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) };
}

/** `sight`: the eased reach of its light (px). */
export interface Lamp { face: 1 | -1; swing: number; v: number; sight: number; /** the copter's vx a tick ago */ vx: number }
/**
 * `wall`: on a rock's side, the rock to its left (1) or right (-1): it stands on a peg out of the face; 0 on a floor. `rock`:
 * the solid it is on; `sink` (px): how far the painted rock lies inside that box there (fitTorch): a wall torch's peg is
 * that much longer, a floor torch stands that much lower. Its light stays where it was.
 */
export interface TorchState extends Torch { flare: number; wall: number; rock?: Rect; sink: number }

/** A level's torch as drawn: on a floor where it stands, or on a peg 12 px out of a wall's face. */
export function torchAt(level: Pick<Level, 'solids'>, t: Torch): TorchState {
  const across = (r: Rect) => t.y >= r.y && t.y <= r.y + r.h, find = (f: (r: Rect) => boolean) => level.solids.find(f);
  const floor = find(r => t.y === r.y && t.x >= r.x && t.x <= r.x + r.w), left = floor ? undefined : find(r => r.x + r.w === t.x && across(r)), right = floor || left ? undefined : find(r => r.x === t.x && across(r));
  const wall = left ? 1 : right ? -1 : 0;
  return { ...t, x: t.x + wall * 12, y: t.y + (wall ? 14 : 0), wall, flare: 0, rock: floor ?? left ?? right, sink: 0 };
}
/** Fits a torch to the painted rock (rockEdge.ts): at its peg's row on a wall, under its foot on a floor. */
export function fitTorch(t: TorchState, edges: Edges) {
  if (!t.rock) return;
  const r = t.rock, face = t.x - t.wall * 12, y = Math.min(r.y + r.h, Math.max(r.y, t.y - 1));
  t.sink = Math.round(edges.inset(r, t.wall ? alongOutline(r, face, y) : alongOutline(r, t.x, r.y)));
}

/** Unlit torches a lantern comes within reach of catch fire (with a flare) and stay lit for the level; returns those just lit. */
export function lightTorches(torches: TorchState[], lamps: readonly { x: number; y: number }[], dt: number): TorchState[] {
  const now: TorchState[] = [];
  for (const t of torches) {
    t.flare = Math.max(0, t.flare - dt * 1.5);
    if (!t.lit && lamps.some(p => Math.hypot(p.x - t.x, p.y - (t.y - BOWL)) < TORCH_REACH)) { t.lit = true; t.flare = 1; now.push(t); }
  }
  return now;
}

/** The lantern hangs at the nose its copter is drawn with, and swings as a damped pendulum: left behind as its copter speeds up, on ahead as it brakes, trailing a little in the wind (still: hangs straight). A positive swing puts its foot to the left. */
export function swingLamp(l: Lamp, c: Copter, dt: number, still: boolean) {
  l.face = facingOf(c, l.face);
  const gained = c.vx - l.vx; l.vx = c.vx;
  if (still) { l.swing = 0; l.v = 0; return; }
  l.v += (-l.swing * 30 - l.v * 2.5 + c.vx * 0.008) * dt + gained * 0.01; l.swing = Math.max(-1, Math.min(1, l.swing + l.v * dt));
}

/** The full look stays while the median frame of a window is at most SLOW_FRAME ms. */
export function keepLook(frames: readonly number[]): boolean {
  const s = [...frames].sort((a, b) => a - b);
  return !s.length || s[s.length >> 1]! <= SLOW_FRAME;
}

/** The parts of a level seen by light so far (cells of SEEN_CELL px), for the minimap. */
export interface Seen { cols: number; rows: number; cells: Uint8Array; count: number }
export const newSeen = (level: Pick<Level, 'width' | 'height'>): Seen => {
  const cols = Math.ceil(level.width / SEEN_CELL), rows = Math.ceil(level.height / SEEN_CELL);
  return { cols, rows, cells: new Uint8Array(cols * rows), count: 0 };
};
/** Marks the cells whose middle lies within `r` of (x, y). */
export function see(s: Seen, x: number, y: number, r: number) {
  const C = SEEN_CELL;
  for (let j = Math.max(0, Math.floor((y - r) / C)); j <= Math.min(s.rows - 1, Math.floor((y + r) / C)); j++)
    for (let i = Math.max(0, Math.floor((x - r) / C)); i <= Math.min(s.cols - 1, Math.floor((x + r) / C)); i++)
      if (!s.cells[j * s.cols + i] && Math.hypot((i + 0.5) * C - x, (j + 0.5) * C - y) <= r) { s.cells[j * s.cols + i] = 1; s.count++; }
}
/** Has light shown the point (x, y)? */
export const seenAt = (s: Seen, x: number, y: number) => !!s.cells[Math.floor(y / SEEN_CELL) * s.cols + Math.floor(x / SEEN_CELL)] && x >= 0 && x < s.cols * SEEN_CELL;
/** What each game in the caves has seen (the minimap draws only that). */
export const seenOf = new WeakMap<World, Seen>();

const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });
/**
 * A light cut out of the dark, `r` mask pixels to its edge: clear, then a faint step (0.35) out to the sight, then a
 * thin twilight (CAVE_SHADE, then half way to black), each step's edge lightly dithered. Alpha: how much of the dark it takes.
 */
export function cutProfile(d: number, black: number): number {
  const levels = [0, 0.35, CAVE_SHADE, (CAVE_SHADE + black) / 2];
  const band = d < 0.7 ? 0 : d < 1 / EDGE ? 1 : d < (1 / EDGE + 1) / 2 ? 2 : d < 1 ? 3 : -1;
  return band < 0 ? 0 : Math.max(0, 1 - Math.min(black, levels[band]!) / black);
}
function cutSprite(r: number, black: number, color?: RGB, peak = 1) {
  const s = r * 2, cv = canvas(s, s), g = cv.getContext('2d')!, im = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r + (BAY[(y & 3) * 4 + (x & 3)]! / 16 - 0.5) * 0.04, i = (y * s + x) * 4;
    const a = color ? Math.max(0, 1 - d) * peak : cutProfile(d, black);
    if (color) { im.data[i] = color[0]; im.data[i + 1] = color[1]; im.data[i + 2] = color[2]; }
    im.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(im, 0, 0);
  return cv;
}

/** One light: where, how far one sees by it, how much of the dark it takes away (1: all), and a faint tint. */
export interface Light { x: number; y: number; sight: number; lift: number; tint?: RGB }

/** The glowing pieces: faint, small pools to find one's way by, not to fly by: the giant mushrooms, crystals, the fruit mushroom. */
function glowsOf(level: Level): Light[] {
  const out: Light[] = decorFor(level).flatMap(d => {
    const up = d.mount === 'ceiling' ? 1 : -1;
    if (d.kind === 'bigshroom') return [{ x: d.x, y: d.y - 30, sight: 45, lift: 0.5 }];
    if (d.kind === 'geode') return [{ x: d.x, y: d.y + up * 40, sight: 60, lift: 0.5 }];
    if (d.kind === 'crystals' && (d.v ?? 0) % 3 === 2) return [{ x: d.x, y: d.y + up * 20, sight: 30, lift: 0.4 }];
    return [];
  });
  if (level.tree) out.push({ x: level.tree.x, y: level.tree.y - 165, sight: 95, lift: 0.55 }); // the mushroom's cap and its face below it
  return out;
}

export class CaveLight {
  torches: TorchState[] = [];
  private lamps = new Map<number, Lamp>();
  private level: Level | null = null;
  private world: World | null = null;
  /** The torches are fitted to the painted rock (once its picture has been read). */
  private fitted = false;
  private glows: Light[] = [];
  private sprites = new Map<string, HTMLCanvasElement>();
  private mask: HTMLCanvasElement | null = null;
  /** The full look (fine mask, warm light); a simpler one once frames run slow, unless ?fulldark keeps it (for measuring). */
  full = query('simpledark') === null;
  private auto = query('fulldark') === null;
  private frames: number[] = [];
  private windows = 0;
  private slow = 0;
  private last = 0;
  /** Reduced motion: the lantern hangs still, the flames do not flicker (the light still shrinks with speed: that is play). */
  still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Once a frame, with the frame's game time step. */
  update(w: World, dt: number, now = performance.now()) {
    if (w.level !== this.level) {
      this.level = w.level; this.frames = []; this.last = 0; this.windows = 0; this.slow = 0;
      this.glows = glowsOf(w.level);
    }
    if (w !== this.world) { // also when the same level starts again: its torches are dark once more
      this.world = w; this.lamps.clear();
      this.torches = (w.level.torches ?? []).map(t => torchAt(w.level, t)); this.fitted = false;
    }
    for (const c of w.copters) {
      let l = this.lamps.get(c.id);
      const want = lampSight(Math.hypot(c.vx, c.vy), w.T);
      if (!l) this.lamps.set(c.id, l = { face: 1, swing: 0, v: 0, sight: want, vx: c.vx });
      swingLamp(l, c, dt, this.still); l.sight = easeSight(l.sight, want, dt);
    }
    this.torches.forEach((t, i) => { if (w.lit?.includes(i)) t.lit = true; }); // online: lit before we came
    lightTorches(this.torches, this.lampPoints(w), dt);
    if (this.torches.length) w.lit = this.torches.flatMap((t, i) => t.lit ? [i] : []); // for a guest who comes later
    let seen = seenOf.get(w);
    if (!seen) seenOf.set(w, seen = newSeen(w.level));
    for (const L of this.lights(w)) if (L.lift >= 1) see(seen, L.x, L.y, L.sight);
    // the first window is the level's start (its pictures being made): not counted; two slow windows in a row simplify the look
    if (this.full && this.auto && this.last && now - this.last < 1000) { // a page hidden a while is no slow frame
      this.frames.push(now - this.last);
      if (this.frames.length >= FPS_WINDOW) { this.slow = this.windows++ === 0 ? 0 : keepLook(this.frames) ? 0 : this.slow + 1; if (this.slow >= 2) this.full = false; this.frames = []; }
    }
    this.last = now;
  }

  private lampPoints(w: World) { return w.copters.filter(c => c.dead <= 0).map(c => lampAt(c, this.lamps.get(c.id)?.face ?? 1)); }

  private sprite(key: string, make: () => HTMLCanvasElement) { let s = this.sprites.get(key); if (!s) this.sprites.set(key, s = make()); return s; }

  /** Every light now: the lanterns (round the copter's middle, so sight is the same either way), torches, glows, waiting passengers. */
  lights(w: World): Light[] {
    const out: Light[] = w.copters.filter(c => c.dead <= 0).map(c => ({ x: c.x, y: c.y, sight: this.lamps.get(c.id)?.sight ?? DARK.slow, lift: 1, tint: WARM }));
    for (const t of this.torches) if (t.lit) out.push({ x: t.x, y: t.y - BOWL - 8, sight: TORCH_SIGHT, lift: 1, tint: WARM });
    // a passenger waiting or in the water, and the pad under them, show faintly in the dark: their cloud says where they go
    for (const p of w.passengers) if (p.state === 'waiting' || p.state === 'swimming' || p.state === 'drowning') out.push({ x: p.x, y: p.y - 30, sight: 70, lift: 0.85 });
    return [...out, ...this.glows];
  }

  /**
   * Over the whole world view, under the HUD and the thought clouds: the dark, with every light cut out of it; then the
   * embers of the unlit torches, so they can be found.
   */
  drawDark(g: CanvasRenderingContext2D, w: World, view: View) {
    if (w.level.biome !== 'caves') return;
    const z = view.z ?? 1, px = (this.full ? MASK_PX : MASK_PX * 2) / z, mw = Math.ceil(view.w / px) + 1, mh = Math.ceil(view.h / px) + 1, black = DARK.black;
    if (!this.mask || this.mask.width !== mw || this.mask.height !== mh) this.mask = canvas(mw, mh);
    const m = this.mask.getContext('2d')!, ox = Math.floor(view.x / px) * px, oy = Math.floor(view.y / px) * px; // whole mask pixels: it does not swim as the view moves
    m.globalCompositeOperation = 'copy'; m.globalAlpha = 1; m.fillStyle = css(DARK_RGB, black); m.fillRect(0, 0, mw, mh);
    const lights = this.lights(w);
    m.globalCompositeOperation = 'destination-out';
    for (const L of lights) {
      const r = Math.max(2, Math.round(L.sight * EDGE / px)), x = Math.round((L.x - ox) / px), y = Math.round((L.y - oy) / px);
      if (x + r < 0 || y + r < 0 || x - r > mw || y - r > mh) continue;
      m.globalAlpha = L.lift; m.drawImage(this.sprite(`c${r} ${black}`, () => cutSprite(r, black)), x - r, y - r);
    }
    if (this.full) { // the flames' warmth on what they light
      m.globalCompositeOperation = 'source-over';
      for (const L of lights) if (L.tint) { const r = Math.max(2, Math.round(L.sight / px)); m.globalAlpha = 0.1; m.drawImage(this.sprite(`w${r}`, () => cutSprite(r, black, L.tint)), Math.round((L.x - ox) / px) - r, Math.round((L.y - oy) / px) - r); }
    }
    m.globalAlpha = 1;
    enterView(g, view);
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false; g.drawImage(this.mask, ox, oy, mw * px, mh * px);
    g.globalCompositeOperation = 'lighter';
    for (const t of this.torches) if (!t.lit) { const h = this.sprite('ember', () => cutSprite(7, 1, [255, 110, 40], 1)); g.drawImage(h, t.x - 7, drawnY(t) - BOWL - 7, 14, 8); }
    g.globalCompositeOperation = 'source-over';
    for (const t of this.torches) if (!t.lit) { const y = drawnY(t) - BOWL - 2; g.fillStyle = '#c84a18'; g.fillRect(t.x - 4, y, 8, 2); g.fillStyle = '#ffa040'; g.fillRect(t.x - 2, y, 2, 2); } // glowing coals in the cold bowl: findable, no flame
    g.imageSmoothingEnabled = smooth;
    g.restore();
  }

  /** Behind the sprites: the torches with their flames and halos. */
  drawProps(g: CanvasRenderingContext2D, w: World, view: View) {
    const t = this.still ? 0 : w.t;
    enterView(g, view);
    g.imageSmoothingEnabled = false;
    const edges = !this.fitted && edgesOf(w.level);
    if (edges) { for (const tc of this.torches) fitTorch(tc, edges); this.fitted = true; }
    for (const tc of this.torches) torch(g, tc.x, drawnY(tc), tc.lit, tc.wall, tc.sink);
    g.globalCompositeOperation = 'lighter';
    for (const tc of this.torches) if (tc.lit) { const r = 15 + Math.round(tc.flare * 6), h = this.sprite(`h${r}`, () => cutSprite(r, 1, WARM, 0.5)); g.drawImage(h, tc.x - r * 2, drawnY(tc) - BOWL - 14 - r * 2, r * 4, r * 4); }
    g.globalCompositeOperation = 'source-over';
    for (const tc of this.torches) if (tc.lit) flame(g, tc.x, drawnY(tc), t, tc.flare);
    g.restore();
  }

  /** Over the sprites: each copter's lantern, its flame and halo smaller the faster it flies (the wind on the flame). */
  /** Where the renderer draws a copter's lantern hook (on its nose, in its drawn view); without it, as the light goes (lampAt). */
  hook?: (w: World, c: Copter) => readonly [number, number] | undefined;

  drawLanterns(g: CanvasRenderingContext2D, w: World, view: View) {
    enterView(g, view);
    g.imageSmoothingEnabled = false;
    const { slow, fast } = DARK;
    for (const c of w.copters) {
      if (c.dead > 0) continue;
      const l = this.lamps.get(c.id) ?? { face: 1, swing: 0, v: 0, sight: slow, vx: 0 }, k = Math.max(0, Math.min(1, (l.sight - fast) / (slow - fast)));
      const at = this.hook?.(w, c), p = at ? { x: at[0], y: at[1] } : lampAt(c, l.face);
      const r = Math.round(7 + 9 * k), h = this.sprite(`h${r}`, () => cutSprite(r, 1, WARM, 0.6));
      g.globalCompositeOperation = 'lighter'; g.drawImage(h, p.x - r * 2, p.y + PEG + 18 - r * 2, r * 4, r * 4); g.globalCompositeOperation = 'source-over';
      peg(g, p.x, p.y);
      lantern(g, p.x, p.y + PEG, l.swing + (this.still ? 0 : Math.sin(w.t * 2.3 + c.id) * 0.04), this.still ? 0 : w.t, k);
    }
    g.restore();
  }
}

const px = (g: CanvasRenderingContext2D, c: string, x: number, y: number, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** Draws in art pixels (2 screen pixels, as the sprites) round a point of the world. */
function art(g: CanvasRenderingContext2D, x: number, y: number, draw: () => void) { g.save(); g.translate(Math.round(x / 2) * 2, Math.round(y / 2) * 2); g.scale(2, 2); draw(); g.restore(); }

/** A wall torch's peg (art px, 2 screen px each): out of the box face and on to the painted rock `sink` px further in. */
export const pegLength = (sink: number) => 7 + Math.ceil(sink / 2);
/** Where a torch's foot is drawn: a floor torch sinks onto the painted rock. */
const drawnY = (t: TorchState) => t.y + (t.wall ? 0 : t.sink);
/** A torch stuck in the floor: a stick, a stone bowl, and cold char when not burning. (x, y): its foot. `wall`: on a wall instead, that way out. */
function torch(g: CanvasRenderingContext2D, x: number, y: number, lit: boolean, wall = 0, sink = 0) {
  art(g, x, y, () => {
    const n = pegLength(sink);
    if (wall) { px(g, '#3a2618', wall > 0 ? -n : 1, -1, n, 2); px(g, '#6a4628', wall > 0 ? -n : 1, -1, n, 1); } // the peg out of the rock
    px(g, '#2a1a10', -1, -15, 3, 15); px(g, '#6a4628', 0, -15, 1, 15); px(g, '#1a100a', -2, -1, 5, 1); px(g, '#4a3220', -1, -10, 3, 1); px(g, '#4a3220', -1, -6, 3, 1);
    px(g, '#1c1a20', -4, -18, 9, 3); px(g, '#5a5660', -4, -18, 9, 1); px(g, '#2c2a32', -3, -15, 7, 1);
    if (!lit) { px(g, '#0e0a08', -3, -19, 7, 1); px(g, '#3a2e26', -1, -19, 2, 1); px(g, '#241e1a', 1, -20, 1, 1); }
  });
}
function flame(g: CanvasRenderingContext2D, x: number, y: number, t: number, flare: number) {
  const k = Math.floor(t * 10 + x) % 3, h = 8 + (k === 1 ? 1 : 0) + Math.round(flare * 3), b = -18;
  art(g, x, y, () => {
    px(g, '#b8361a', -3, b - h + 3, 7, h - 3); px(g, '#e8681e', -2, b - h + 1, 5, h - 1); px(g, '#ffa636', -1, b - h + 3 + (k & 1), 3, h - 4);
    px(g, '#ffe27a', -1, b - 4, 3, 3); px(g, '#fffbe0', 0, b - 3, 1, 2);
    px(g, '#e8681e', k - 1, b - h - 1, 1, 2); px(g, '#ffa636', 1 - k, b - h, 1, 1);
  });
}
/** The wooden hook under the nose the lantern's thong is tied to (PEG px long), from its top (x, y). */
export const PEG = 4;
function peg(g: CanvasRenderingContext2D, x: number, y: number) {
  art(g, x, y, () => { px(g, '#3a2618', -1, 0, 2, PEG / 2); px(g, '#8a5a30', -1, 0, 1, 1); px(g, '#2a1a10', 0, PEG / 2 - 1, 1, 1); });
}
/** A clay lantern on a thong, its panes glowing all through. */
function lantern(g: CanvasRenderingContext2D, x: number, y: number, swing: number, t: number, big = 1) {
  const k = Math.floor(t * 9) % 2, fh = Math.round(1 + 3 * big); // the flame: blown small at speed
  g.save(); g.translate(Math.round(x / 2) * 2, Math.round(y / 2) * 2); g.rotate(swing); g.scale(2, 2);
  px(g, '#3a2c22', 0, 0, 1, 4); px(g, '#6a5040', 0, 1, 1, 1); // the thong
  px(g, '#4a2e1c', -2, 3, 5, 1); px(g, '#7a4a2a', -4, 4, 9, 2); px(g, '#b87440', -3, 4, 4, 1); // lid
  px(g, '#ffb040', -4, 6, 9, 7); // panes
  px(g, '#ffe070', -3, 12 - fh, 7, fh + 1); px(g, '#fff6c8', -1, 13 - fh - k, 3, fh); px(g, '#ffffff', 0, 14 - fh - k, 1, Math.max(1, fh - 2)); // the flame
  px(g, '#5a3418', -4, 6, 1, 7); px(g, '#5a3418', 4, 6, 1, 7); px(g, '#6a3e1e', -2, 6, 1, 7); px(g, '#6a3e1e', 2, 6, 1, 7); // clay ribs
  px(g, '#7a4a2a', -4, 13, 9, 1); px(g, '#4a2e1c', -3, 14, 7, 1); px(g, '#2a1a10', -2, 15, 5, 1); // foot
  g.restore();
}
