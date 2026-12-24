import type { World } from '../core/world';
import type { Level } from '../core/level';
import { blit } from './shrunk';
import type { View } from './camera';
import * as A from './decorArt';
import { decorFor, fitToRock, stepRunner, tumbleAt, type Decor, type Runner } from './decor';
import { LEVEL_FILES, LEVELS } from '../level/levels';
import { terrainFiles } from './terrain/key';
import { devilAt, dustDevil, sandLift, sparks, steam, type Dot } from './decorMotion';
import { nearCopter, sceneFigures, type Figure } from './scenes';
import { drawPlanted, frameAt, type SpriteSet } from './sprites';

/** Art fetched as images (stills) rather than drawn in code; each loads on first use. */
export const IMAGES: Partial<Record<Decor['kind'], string>> = {
  runner: 'compsognathus', bones: 'bones', fire: 'grill', mammoth: 'mammoth', fallentree: 'fallentree', skeleton: 'skeleton', deadtree: 'deadtree',
  iceform: 'iceform', basalt: 'basalt', chartree: 'chartree', lavaflow: 'lavaflow',
}; // also 'tumble' (rolling tumbleweeds; the piece itself is the scrub they break from) and 'devil', drawn their own way
const STEP_BACK: ReadonlySet<Decor['kind']> = new Set(['basalt', 'chartree', 'deadtree', 'iceform']);
/** Pieces that bend in the breeze, and how far their tip moves (px). */
const SWAY: Partial<Record<Decor['kind'], number>> = { grass: 1.4, flowers: 1.2, fern: 1.4, leaves: 1.2, vine: 2.2, scrub: 0.6, roots: 1, weed: 1.6 };
/** Margin around the view (px): the widest piece's reach (half the 141 px lava flow plus its anchor slack), and a tumbleweed's hop. */
const M = 110;

const SNOWROCK = [A.rgb('#5e6e7e'), A.rgb('#7e90a0'), A.rgb('#a2b2c0')], CINDER = [A.rgb('#3a3038'), A.rgb('#584a52'), A.rgb('#7a6a6c')], CINDER_INK = A.rgb('#1a1418');
const SAND = ['#4a2a12', '#9a6634', '#e8c890'], STEAM = ['#8a8590', '#c8c4cc', '#f2f0f4'], SPARK = ['#a8401a', '#ff9a3a', '#ffe08a'];

/** The still art of a piece (frame k where it animates). */
function art(d: Decor, k: number): A.Pix | null {
  const v = d.v ?? 0;
  switch (d.kind) {
    case 'grass': return A.grassTuft(v);
    case 'bush': return A.bush(v);
    case 'flowers': return A.flowers(v);
    case 'campfire': return A.campfireBase(v % 2);
    case 'fern': return A.fern(v);
    case 'leaves': return A.broadleaf(v);
    case 'jbush': return A.bush(v + 5, A.RAMPS.jungle, A.RAMPS.inkJ);
    case 'vine': return A.vine(v);
    case 'scrub': case 'tumble': return A.scrub(v);
    case 'rocks': return A.rocks(v);
    case 'drift': return A.snowdrift(v);
    case 'frostbush': return A.bush(v + 11, A.RAMPS.frost, A.RAMPS.inkW, true);
    case 'icicle': return A.icicles(v);
    case 'snowrock': return A.rocks(v + 3, SNOWROCK, A.RAMPS.inkW);
    case 'pebbles': return A.pebbles(v);
    case 'lump': return A.lavaLump(v);
    case 'cinder': return A.rocks(v + 5, CINDER, CINDER_INK);
    case 'vent': return A.vent(v);
    case 'lava': return A.lavaTongue(v, k);
    case 'roots': return A.roots(v);
    case 'moss': return A.moss(v);
    case 'rime': return A.moss(v + 7, A.RAMPS.snow, A.RAMPS.inkW);
    case 'weed': return A.weed(v);
    case 'bedrock': return A.rocks(v + 9, A.RAMPS.stoneD, A.RAMPS.inkD);
    case 'ribcage': return A.ribcage(v);
    case 'cactus': return A.cactus(v);
    case 'mound': return A.mound(v);
    case 'pine': return A.pine(v);
    case 'spikes': return A.spikes(v);
    case 'fossil': return A.fossil(v);
    case 'painting': return A.painting(v);
    case 'crystal': return A.crystal(v);
    case 'ember': return A.emberCrack(v);
    default: return null; // sand, devil: dots only; IMAGES kinds: images
  }
}

/** A pixel buffer as a canvas (once; then it is cached). */
function toCanvas(p: A.Pix): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = p.w; c.height = p.h;
  const img = new ImageData(p.w, p.h);
  new Uint32Array(img.data.buffer).set(p.px);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/** `s`: canvas pixels to the world's one; shrunk, a dot is under a pixel on screen and every second one will do. */
function drawDots(g: CanvasRenderingContext2D, ds: Dot[], pal: readonly string[], s: number) {
  for (const [i, d] of ds.entries()) { if (s < 1 && i % 2) continue; g.globalAlpha = d.a ?? 1; g.fillStyle = pal[d.c]!; g.fillRect(d.x, d.y, d.len ?? 2, 2); }
  g.globalAlpha = 1;
}

/** The terrain image's opaque pixels, as a lookup (read once per level). */
function rockMask(img: HTMLImageElement): (x: number, y: number) => boolean {
  const W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const a = g.getImageData(0, 0, W, H).data;
  return (x, y) => x >= 0 && y >= 0 && x < W && y < H && a[(Math.round(y) * W + Math.round(x)) * 4 + 3]! > 128;
}

/** Decor off (?nodecor), for before/after comparisons. */
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nodecor');

/** Does open air lie just past x on the floor at y (a ledge end sand can spill over)? */
const ledgeEnd = (level: Level, x: number, y: number, dir: number) => !level.solids.some(r => r.y <= y + 2 && r.y + r.h > y + 2 && x + dir * 6 >= r.x && x + dir * 6 <= r.x + r.w);

/**
 * The level's decoration (decor.ts), drawn from cached canvases: only what is on camera, behind the actors or, for the
 * few front pieces, over them. Swaying pieces are cached per whole-pixel lean, animated ones per frame.
 */
export class DecorLayer {
  private decor: Decor[] = [];
  private tumbles: Decor[] = [];
  private level: Level | null = null;
  private runners = new Map<Decor, Runner>();
  private spill = new Map<Decor, boolean>();
  private cache = new Map<string, HTMLCanvasElement>();
  private images = new Map<string, HTMLImageElement>();
  private figures: Figure[] = [];
  /** Canvas pixels to the world's one, this frame. */
  private s = 1;
  /** The game's sprites (the renderer sets them): scene figures are our passengers. */
  sprites?: SpriteSet;

  update(w: World, dt: number) {
    if (w.level !== this.level) {
      const level = this.level = w.level, raw = decorFor(level);
      this.figures = sceneFigures(level);
      this.use([]);
      // pieces wait for the baked terrain so they can sit on its real edges (undersides and faces are uneven)
      // shortcut: race courses are baked in columns (key.ts imageParts), so their decor is not fitted to the rock; fit per column if pieces float
      const i = LEVELS.findIndex(l => l.name === level.name), file = LEVEL_FILES[i], img = new Image();
      img.onload = () => { if (this.level === level) this.use(fitToRock(raw, rockMask(img))); };
      img.onerror = () => { if (this.level === level) this.use(raw); };
      if (file) img.src = terrainFiles(file).png; else this.use(raw);
    }
    for (const d of this.decor) if (d.kind === 'runner') this.runners.set(d, stepRunner(this.runners.get(d), d, w.copters, w.t, dt));
  }

  private use(ds: Decor[]) {
    const level = this.level!;
    this.decor = ds.sort((a, b) => a.x - b.x); this.runners.clear(); this.spill.clear();
    this.tumbles = ds.filter(d => d.kind === 'tumble');
    for (const d of ds) if (d.kind === 'sand') this.spill.set(d, ledgeEnd(level, d.dir! > 0 ? Math.min(d.right, d.x + 75) : Math.max(d.left, d.x - 75), d.y, d.dir!));
  }

  /** The pieces behind the actors (front false) or in front of them (front true) within the view. g is already in world space. */
  draw(g: CanvasRenderingContext2D, w: World, view: View, front: boolean) {
    if (OFF) return;
    this.s = view.s ?? 1;
    const ds = this.decor, x0 = view.x - M, x1 = view.x + view.w + M, y0 = view.y - M, y1 = view.y + view.h + M;
    let lo = 0, hi = ds.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ds[m]!.x < x0) lo = m + 1; else hi = m; }
    for (let i = lo; i < ds.length && ds[i]!.x <= x1; i++) {
      const d = ds[i]!;
      if (!!d.front === front && d.y >= y0 && d.y <= y1) this.piece(g, d, w.t);
    }
    if (!front) this.drawFigures(g, w, x0, x1, y0, y1);
    if (!front) for (const d of this.tumbles) {
      const p = tumbleAt(d.route!, w.t);
      if (!p || p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      const k = ((Math.floor(p.spin * (d.dir ?? 1)) % 8) + 8) % 8, c = this.spun(k);
      if (!c) continue;
      if (p.broken > 0) g.globalAlpha = Math.max(0, 1 - p.broken);
      g.drawImage(c, Math.round(p.x) - (c.width >> 1), Math.round(p.y) - (c.height + c.ay!) / 2 + (p.broken > 0 ? Math.round(p.broken * 4) : 0)); // ball's bottom on p.y
      g.globalAlpha = 1;
    }
  }

  private canvas(key: string, make: () => A.Pix | null): HTMLCanvasElement & { ax?: number; ay?: number } {
    let c = this.cache.get(key) as (HTMLCanvasElement & { ax?: number; ay?: number }) | undefined;
    if (!c) { const p = make()!; c = Object.assign(toCanvas(p), { ax: p.ax, ay: p.ay }); this.cache.set(key, c); }
    return c;
  }

  /** A frame hazed a little towards the air (lower contrast than the copters), mirrored for face -1; cached. */
  private hazed(key: string, src: CanvasImageSource, f: { x: number; y: number; w: number; h: number; ax: number; ay: number }, flip: boolean): HTMLCanvasElement & { ax?: number; ay?: number } {
    key = `fig:${key}:${+flip}`;
    const hit = this.cache.get(key) as (HTMLCanvasElement & { ax?: number; ay?: number }) | undefined;
    if (hit) return hit;
    const c = Object.assign(document.createElement('canvas'), { width: f.w, height: f.h, ax: flip ? f.w - f.ax : f.ax, ay: f.ay }), g = c.getContext('2d')!;
    if (flip) { g.translate(f.w, 0); g.scale(-1, 1); }
    g.drawImage(src, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(150,160,176,0.28)'; g.fillRect(0, 0, f.w, f.h);
    this.cache.set(key, c);
    return c;
  }

  /** The race scenes' people: idle, nodding, cheering, seated; one turns to a copter passing close and waves. */
  private drawFigures(g: CanvasRenderingContext2D, w: World, x0: number, x1: number, y0: number, y1: number) {
    const s = this.sprites;
    if (!s) return;
    for (const f of this.figures) {
      if (f.x < x0 - 60 || f.x > x1 + 60 || f.y < y0 || f.y > y1 + 200) continue; // trees reach further than M
      if (f.pose === 'prop') { this.prop(g, f, w.t); continue; }
      const sp = s.m.sprites[f.sprite];
      if (!sp) continue;
      const c = nearCopter(f, w.copters), toward = (x: number): 1 | -1 => (x < f.x ? -1 : 1);
      let anim = 'idle', t = w.t + f.phase, face = f.face;
      if (f.pose === 'cheer') { anim = 'P2'; if (c) face = toward(c.x); }
      else if (f.pose === 'stand' || f.pose === 'chat') {
        if (c) { anim = 'P2'; face = toward(c.x); } // waves at a copter passing close
        else if (f.pose === 'chat' && t % 4 < 1.12) { anim = 'P6'; t %= 4; } // nods along, now and then
      } else { anim = 'seated'; if (c && f.pose === 'stone') face = toward(c.x); }
      const a = sp.anims[anim] ?? sp.anims.idle!, fr = frameAt(a, t), img = this.hazed(`${f.sprite}:${anim}:${a.frames.indexOf(fr)}`, s.sheets[a.sheet]!, fr, face < 0);
      let x = f.x, y = f.y;
      if (f.pose === 'stone') { // on a stone as tall as the legs, so the feet reach the ground
        const legs = fr.h - fr.ay, st = this.canvas(`seat:${legs}`, () => A.seatStone(Math.max(8, legs - 2)));
        g.drawImage(st, f.x - face * 3 - st.ax!, f.y - st.ay!);
        y = f.y - legs + 2;
      } else if (f.pose === 'edge' || f.pose === 'fish') { x = f.x - face * (f.pose === 'edge' ? 16 : 10); y = f.y + 2; } // on the ledge end (painted a little inside its rect), legs over it
      blit(g, img, x - img.ax!, y - img.ay!, this.s);
      if (f.pose === 'fish') this.rod(g, x, y, face, w.t + f.phase);
    }
  }

  /** A scene's tree, behind its people: a game sprite (the fruit tree, its fruit left off) or a decor image, hazed and a step back. */
  private prop(g: CanvasRenderingContext2D, f: Figure, t: number) {
    const s = this.sprites!, sp = s.m.sprites[f.sprite];
    let img;
    if (sp) { const a = sp.anims.idle!, fr = frameAt(a, t + f.phase); img = this.hazed(`${f.sprite}:idle:${a.frames.indexOf(fr)}`, s.sheets[a.sheet]!, fr, false); }
    else {
      const src = this.img(f.sprite.replace('decor:', ''));
      if (!src) return;
      const w = src.naturalWidth, h = src.naturalHeight;
      img = this.hazed(f.sprite, src, { x: 0, y: 0, w, h, ax: w >> 1, ay: h }, f.face < 0);
    }
    g.globalAlpha = 0.9;
    const put = (dy: number) => blit(g, img, f.x - img.ax!, f.y - img.ay! + dy, this.s);
    if (sp && this.level) drawPlanted(g, f.x, f.y, this.level.solids, put); // the fruit tree, as in play
    else put(0);
    g.globalAlpha = 1;
  }

  /** A fishing rod from the seated angler's hands, its line down to the water with a bobbing float. */
  private rod(g: CanvasRenderingContext2D, x: number, y: number, face: 1 | -1, t: number) {
    const hx = x + face * 12, hy = y - 22, tx = x + face * 50, ty = y - 48;
    const pool = this.level?.water.find(p => tx >= p.x && tx <= p.x + p.w && p.y >= y - 10), wy = pool ? pool.y : y + 24;
    const seg = (ax: number, ay: number, bx: number, by: number, col: string) => {
      g.fillStyle = col;
      const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
      for (let i = 0; i <= n; i++) g.fillRect(Math.round(ax + (bx - ax) * i / n), Math.round(ay + (by - ay) * i / n), 1, 1);
    };
    seg(hx, hy, tx, ty, '#5a3a1e');
    const bob = Math.round(Math.sin(t * 2.2) * 1.2);
    g.globalAlpha = 0.7; seg(tx, ty, tx + face * 3, wy - 2 + bob, '#ece6d8'); g.globalAlpha = 1;
    g.fillStyle = '#d83a2a'; g.fillRect(Math.round(tx + face * 3) - 1, wy - 3 + bob, 3, 2);
  }

  /** public/sprites/decor-<file>.png, fetched on first use; null until it has loaded. */
  private img(file: string): HTMLImageElement | null {
    let img = this.images.get(file);
    if (!img) { img = new Image(); img.src = `./sprites/decor-${file}.png`; this.images.set(file, img); }
    return img.complete && img.naturalWidth ? img : null;
  }

  /** The tumbleweed turned by k eighths of a turn (whole pixels, no smoothing); ay = the ball's own height. */
  private spun(k: number): (HTMLCanvasElement & { ay?: number }) | null {
    const key = `tw:${k}`, hit = this.cache.get(key);
    if (hit) return hit;
    const img = this.img('tumble');
    if (!img) return null;
    const w = img.naturalWidth, h = img.naturalHeight, s = Math.ceil(Math.hypot(w, h)), c = Object.assign(document.createElement('canvas'), { width: s, height: s, ay: h });
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false; g.translate(s / 2, s / 2); g.rotate(k * Math.PI / 4); g.drawImage(img, -w / 2, -h / 2);
    this.cache.set(key, c);
    return c;
  }

  /** A dust devil: its sprite in 2 px rows, each nudged by the sway and a twist running up it, squashed while it rises and sinks; then its loose sand. */
  private devil(g: CanvasRenderingContext2D, d: Decor, t: number) {
    const seed = (d.v ?? 0) + d.x * 0.01, range = Math.min(80, (d.right - d.left) / 2), s = devilAt(d.x, t, seed, range, 8, 2.5), img = this.img('devil');
    if (!s) return;
    if (img) {
      const W = img.naturalWidth, H = img.naturalHeight;
      for (let sy = H - 2; sy >= 0; sy -= 2) {
        const hy = H - sy, dx = Math.round(s.sway * hy + Math.sin(t * 9 - hy * 0.13) * (0.5 + 2 * hy / H));
        g.drawImage(img, 0, sy, W, 2, Math.round(s.x - W / 2) + dx, d.y - hy * s.grow - 2, W, 2);
      }
    }
    drawDots(g, dustDevil(d.x, d.y, t, seed, range, 8, 2.5), SAND, this.s);
  }

  private piece(g: CanvasRenderingContext2D, d: Decor, t: number) {
    const ph = (d.x * 0.037) % 6.283;
    switch (d.kind) {
      case 'sand': return drawDots(g, sandLift(Math.max(d.left, d.x - 75), Math.min(d.right, d.x + 75), d.y, t, d.x, d.dir ?? 1, this.spill.get(d)), SAND, this.s);
      case 'devil': return this.devil(g, d, t);
    }
    if (IMAGES[d.kind]) return this.image(g, d, t);
    // the frame: lava creeps (8 frames, ~4 fps), swaying pieces lean by whole pixels with the breeze or a dino's wind
    let k = 0, lean = 0;
    if (d.kind === 'lava') k = Math.floor(t * 4 + ph) % A.LAVA_FRAMES;
    const amp = SWAY[d.kind];
    if (amp) lean = Math.round(d.windy ? (d.dir ?? 1) * (2 + Math.sin(t * 5 + ph)) : amp * Math.sin(t * 1.6 + ph));
    const hang = d.mount === 'ceiling' || d.kind === 'roots', c = this.canvas(`${d.kind}:${d.v}:${k}:${lean}`, () => {
      const p = art(d, k)!;
      return lean ? A.shear(p, y => lean * Math.pow(hang ? y / p.h : 1 - y / p.h, 1.5)) : p;
    });
    if (d.mount === 'inside') g.globalAlpha = d.kind === 'ember' ? 0.8 : 0.55; // set into the rock: low contrast, never a ledge
    else if (d.mount === 'pad' || d.mount === 'roof') g.globalAlpha = 0.85; // on a pad or its cave: a step back from the characters
    blit(g, c, d.x - c.ax!, d.y - c.ay!, this.s);
    g.globalAlpha = 1;
    if (d.kind === 'campfire') {
      const f = this.canvas(`flame:${(d.v ?? 0) % 2}:${Math.floor(t * 10 + ph) % 4}`, () => A.campfireFlame((d.v ?? 0) % 2, Math.floor(t * 10 + ph) % 4));
      g.drawImage(f, d.x - f.ax!, d.y - 6 - f.ay!);
      drawDots(g, sparks(d.x, d.y, t, d.v ?? 0), SPARK, this.s);
    } else if (d.kind === 'vent') drawDots(g, steam(d.x, d.y - c.ay! + 4, t, d.v ?? 0), STEAM, this.s);
  }

  private image(g: CanvasRenderingContext2D, d: Decor, t: number) {
    const img = this.img(IMAGES[d.kind]!);
    if (!img) return;
    const inside = d.mount === 'inside', ax = img.naturalWidth >> 1, ay = inside ? img.naturalHeight >> 1 : img.naturalHeight;
    if (d.kind !== 'runner') {
      if (inside) g.globalAlpha = 0.8; // set into the rock: a step back, never a ledge
      else if (STEP_BACK.has(d.kind)) g.globalAlpha = 0.85; // tall showpieces: background, never something to dodge
      blit(g, img, d.x - ax, d.y - ay, this.s); g.globalAlpha = 1; return;
    }
    const r = this.runners.get(d) ?? { x: d.x, facing: 1 }, x = Math.round(r.x), hop = Math.floor(t * (Math.abs(r.x - d.x) > 2 ? 16 : 3)) % 2;
    g.save(); g.translate(x, d.y - hop); if (r.facing < 0) g.scale(-1, 1);
    g.drawImage(img, -ax, -ay); g.restore();
  }
}
