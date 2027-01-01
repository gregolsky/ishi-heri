import type { World } from '../core/world';
import type { Level } from '../core/level';
import { blit } from './shrunk';
import type { View } from './camera';
import * as A from './decorArt';
import { files } from './files';
import { Bats, drawBat } from './bats';
import { edgesFrom, setEdges } from './terrain/rockEdge';
import { decorFor, dinoAt, drowned, DINO_STEP, fitToRock, realRock, tumbleAt, type Decor } from './decor';
import { LEVEL_FILES, LEVELS } from '../level/levels';
import { terrainFiles } from './terrain/key';
import { critterAt, devilAt, flightAt, FLY, type Flight, dustDevil, eyesAt, sandLift, sparks, steam, type Dot } from './decorMotion';
import { nearCopter, sceneFigures, type Figure } from './scenes';
import { drawPlanted, frameAt, type SpriteSet } from './sprites';
import { waterNow } from '../core/water';

/** Art that comes as images (stills) rather than drawn in code. */
export const IMAGES: Partial<Record<Decor['kind'], string>> = {
  bones: 'bones', fire: 'grill', mammoth: 'mammoth', fallentree: 'fallentree', skeleton: 'skeleton', deadtree: 'deadtree',
  iceform: 'iceform', basalt: 'basalt', chartree: 'chartree', lavaflow: 'lavaflow',
}; // also 'tumble' (rolling tumbleweeds; the piece itself is the scrub they break from) and 'devil', drawn their own way
const decorFile = (name: string) => `./sprites/decor-${name}.png`;
/** The images a level's decoration needs. */
export function decorFiles(level: Level): string[] {
  const names = [...decorFor(level).map(d => IMAGES[d.kind] ?? (d.kind === 'tumble' || d.kind === 'devil' ? d.kind : '')), ...sceneFigures(level).map(f => f.sprite.startsWith('decor:') ? f.sprite.slice(6) : '')];
  return [...new Set(names)].filter(Boolean).map(decorFile);
}
const STEP_BACK: ReadonlySet<Decor['kind']> = new Set(['basalt', 'chartree', 'deadtree', 'iceform']);
/** Pieces that bend in the breeze, and how far their tip moves (px). */
const SWAY: Partial<Record<Decor['kind'], number>> = { grass: 1.4, flowers: 1.2, fern: 1.4, leaves: 1.2, vine: 2.2, scrub: 0.6, roots: 1, weed: 1.6, kelp: 3, reed: 1 };
/** Margin around the view (px): the widest piece's reach (half the 141 px lava flow plus its anchor slack), and a tumbleweed's hop. */
const M = 110;
/** The pieces that move about: drawn after the others so a prop never hides them. */
const MOVERS: ReadonlySet<Decor['kind']> = new Set(['runner', 'frog', 'lizard', 'beetle', 'crab', 'hare', 'bird']);
/** A picture's reach from its anchor (px): left, right, up, down. */
export interface Box { l: number; r: number; u: number; dn: number }
/**
 * How far a piece's drawing can reach from its anchor, for the cull: its picture's box (`box`; without one, M on every
 * side), widened by a mover's whole range, a scared bird's flight, a dust devil's column, the sparks and steam over a
 * fire or vent (50 px), a spring's bubbles up to `rise` px (to its pool's highest surface), and a few px of sway.
 */
export function extent(d: Decor, box?: Box | null, rise = 0): { rx: number; up: number; down: number } {
  const b = box ?? { l: M, r: M, u: M, dn: M }, roams = MOVERS.has(d.kind) || d.kind === 'devil' || d.kind === 'sand', range = roams ? Math.max(0, d.x - d.left, d.right - d.x) : 0;
  const rx = range + Math.max(b.l, b.r) + 8;
  if (d.kind === 'bird') return { rx: rx + 260, up: 360, down: b.dn + 8 };
  return { rx, up: Math.max(b.u + (d.kind === 'campfire' || d.kind === 'vent' ? 50 : 0), d.kind === 'devil' ? 260 : 0, rise) + 8, down: b.dn + 8 };
}
/** Is any of piece d on the view (x0..x1, y0..y1)? */
export const inView = (d: Decor, e: ReturnType<typeof extent>, x0: number, x1: number, y0: number, y1: number) =>
  d.mount === 'surface' || (d.x + e.rx >= x0 && d.x - e.rx <= x1 && d.y + e.down >= y0 && d.y - e.up <= y1);
/** How near a copter sends the birds up (px), and how long they stay away after it has gone (s). */
const BIRD_NEAR = 170, BIRD_AWAY = 8;

const SNOWROCK = [A.rgb('#5e6e7e'), A.rgb('#7e90a0'), A.rgb('#a2b2c0')], CINDER = [A.rgb('#3a3038'), A.rgb('#584a52'), A.rgb('#7a6a6c')], CINDER_INK = A.rgb('#1a1418');
const SAND = ['#4a2a12', '#9a6634', '#e8c890'], STEAM = ['#8a8590', '#c8c4cc', '#f2f0f4'], SPARK = ['#a8401a', '#ff9a3a', '#ffe08a'];

/** How far a picture's opaque pixels reach either side of its anchor (px). */
export function halfWidth(p: A.Pix | null): number {
  let r = 0;
  if (p) for (let i = 0; i < p.px.length; i++) if (p.px[i]! >>> 24 > 128) r = Math.max(r, Math.abs((i % p.w) - p.ax));
  return r;
}
/** The still art of a piece (frame k where it animates). */
export function art(d: Decor, k: number, biome: Level['biome']): A.Pix | null {
  const v = d.v ?? 0;
  switch (d.kind) {
    case 'grass': return A.grassTuft(v);
    case 'bush': return A.bush(v % 6, undefined, undefined, false, v >= 6); // v 6+: the small one (decor.ts SMALL_BUSH)
    case 'flowers': return A.flowers(v);
    case 'campfire': return A.campfireBase(v % 2);
    case 'fern': return A.fern(v);
    case 'leaves': return A.broadleaf(v);
    case 'jbush': return A.bush(v % 6 + 5, A.RAMPS.jungle, A.RAMPS.inkJ, false, v >= 6);
    case 'vine': return A.vine(v);
    case 'scrub': case 'tumble': return A.scrub(v);
    case 'rocks': return A.rocks(v);
    case 'drift': return A.snowdrift(v);
    case 'frostbush': return A.bush(v % 6 + 11, A.RAMPS.frost, A.RAMPS.inkW, true, v >= 6);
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
    case 'kelp': return A.kelp(v, biome);
    case 'shell': return A.shell(v);
    case 'crust': return A.crust(v);
    case 'algae': return A.algae(v);
    case 'lily': return A.lily(v);
    case 'reed': return A.reeds(v, biome === 'desert');
    case 'floe': return A.floe(v);
    case 'driftwood': return A.driftwood(v);
    case 'scum': return A.scum(v);
    case 'ribcage': return A.ribcage(v);
    case 'cactus': return A.cactus(v);
    case 'mound': return A.mound(v);
    case 'pine': return A.pine(v);
    case 'spikes': return A.spikes(v);
    case 'fossil': return A.fossil(v);
    case 'trilobite': case 'leafprint': case 'footprint': case 'skull': case 'amber': case 'tooth': return A.fossilKind(d.kind, v);
    case 'hollow': return A.hollow(v, biome);
    case 'painting': return A.painting(v);
    case 'crystal': return A.crystal(v);
    case 'ember': return A.emberCrack(v);
    case 'shroom': return A.shroom(v);
    case 'bigshroom': return A.bigshroom(v);
    case 'crystals': return A.crystals(v, d.mount === 'ceiling');
    case 'geode': return A.geode(v, d.mount === 'ceiling');
    case 'roost': return null; // bats.ts draws the bats
    default: return null; // sand, devil: dots only; IMAGES kinds: images
  }
}

/** A pixel buffer as a canvas (once; then it is cached). */
export function toCanvas(p: A.Pix): HTMLCanvasElement {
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
function rockMask(img: ImageBitmap): (x: number, y: number) => boolean {
  const alpha = alphaOf(img);
  return (x, y) => alpha(x, y) > 128;
}
/** A picture's alpha (0-255) as a lookup, 0 outside it. */
function alphaOf(img: ImageBitmap): (x: number, y: number) => number {
  const W = img.width, H = img.height, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const a = g.getImageData(0, 0, W, H).data;
  return (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < W && y < H ? a[(y * W + x) * 4 + 3]! : 0; };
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
  private spill = new Map<Decor, boolean>();
  /** Birds that took off from a copter (local and cosmetic only, never the world): when, and which way. */
  /** @internal exposed for tests */
  readonly flight = new Map<Decor, Flight>();
  private cache = new Map<string, HTMLCanvasElement>();
  /** The caves' bats (bats.ts): pictures only, woken by copters near their roosts. */
  readonly bats = new Bats();
  private figures: Figure[] = [];
  private extents = new Map<Decor, ReturnType<typeof extent>>();
  /** The widest reach of any piece (px): the sorted scan starts this far left of the view. */
  private reach = 0;
  /** Canvas pixels to the world's one, this frame. */
  private s = 1;
  /** The game's sprites (the renderer sets them): scene figures are our passengers. */
  sprites?: SpriteSet;

  update(w: World, dt: number) {
    if (w.level !== this.level) {
      const level = this.level = w.level, raw = decorFor(level);
      this.figures = sceneFigures(level);
      // the pieces sit on the baked terrain's real edges (undersides and faces are uneven)
      // shortcut: race courses are baked in columns (key.ts imageParts), so their decor is not fitted to the rock; fit per column if pieces float
      const i = LEVELS.findIndex(l => l.name === level.name), file = LEVEL_FILES[i], rock = file ? files.picture(terrainFiles(file).png) : null;
      const back = file ? files.picture(terrainFiles(file).back) : null, opaque = rock && rockMask(rock); // the cave heaps are in the back picture
      this.use(opaque ? fitToRock(raw, realRock(level, opaque), back ? alphaOf(back) : () => 0, d => halfWidth(art(d, 0, level.biome))) : raw);
      if (opaque && level.biome === 'caves') setEdges(level, edgesFrom(level, opaque)); // torches and creatures keep to the painted rock too (rockEdge.ts)
    }
    for (const d of this.decor) {
      if (d.kind === 'bird') this.flee(d, w);
    }
    if (w.level.biome === 'caves') this.bats.update(w.level, this.decor, w.copters, dt);
  }

  private use(ds: Decor[]) {
    const level = this.level!;
    this.decor = ds.sort((a, b) => a.x - b.x); this.spill.clear(); this.flight.clear();
    const boxes = new Map<string, Box | null>(), boxOf = (d: Decor) => { const k = `${d.kind}:${d.v}:${d.mount}`; if (!boxes.has(k)) boxes.set(k, this.box(d, level)); return boxes.get(k)!; };
    const rise = (d: Decor) => { const w = d.kind === 'crust' ? level.water[d.pool ?? -1] : undefined; return w ? d.y - Math.min(w.y, w.rise?.to ?? w.y) : 0; };
    this.extents = new Map(ds.map(d => [d, extent(d, boxOf(d), rise(d))])); this.reach = Math.max(0, ...[...this.extents.values()].map(e => e.rx));
    this.tumbles = ds.filter(d => d.kind === 'tumble');
    for (const d of ds) if (d.kind === 'sand') this.spill.set(d, ledgeEnd(level, d.dir! > 0 ? Math.min(d.right, d.x + 75) : Math.max(d.left, d.x - 75), d.y, d.dir!));
  }

  /** The pieces behind the actors (front false) or in front of them (front true) within the view. g is already in world space. */
  draw(g: CanvasRenderingContext2D, w: World, view: View, front: boolean) {
    if (OFF) return;
    this.s = view.s ?? 1;
    const ds = this.decor, x0 = view.x - M, x1 = view.x + view.w + M, y0 = view.y - M, y1 = view.y + view.h + M, vx0 = view.x, vx1 = view.x + view.w;
    let lo = 0, hi = ds.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ds[m]!.x < vx0 - this.reach) lo = m + 1; else hi = m; }
    for (const movers of [false, true]) for (let i = lo; i < ds.length && ds[i]!.x <= vx1 + this.reach; i++) { // the animals after the rest: never behind a prop
      const d = ds[i]!;
      if (MOVERS.has(d.kind) === movers && !!d.front === front && inView(d, this.extents.get(d)!, vx0, vx1, view.y, view.y + view.h)) this.piece(g, d, w.t, w.level); // surface pieces: the water may have risen far from where they started
    }
    if (!front) this.drawFigures(g, w, x0, x1, y0, y1);
    if (!front && w.level.biome === 'caves') for (const b of this.bats.bats) // eyes glint near a lantern
      if (b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1) drawBat(g, b, w.t, w.copters.some(c => Math.hypot(c.x - b.x, c.y - b.y) < 220));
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
      const w = src.width, h = src.height;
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

  private img(name: string) { return files.picture(decorFile(name)); }
  /** The box of what piece() draws for d, where that is one picture: its still or its code-drawn art (null: drawn its own way). */
  private box(d: Decor, level: Level): Box | null {
    if (MOVERS.has(d.kind) || d.kind === 'devil' || d.kind === 'sand' || d.kind === 'tumble') return null;
    if (IMAGES[d.kind]) {
      const img = this.img(IMAGES[d.kind]!);
      if (!img) return null;
      const w = img.width / 2;
      return d.mount === 'inside' ? { l: w, r: w, u: img.height / 2, dn: img.height / 2 } : { l: w, r: w, u: img.height, dn: 0 };
    }
    const p = art(d, 0, level.biome);
    return p && { l: p.ax, r: p.w - p.ax, u: p.ay, dn: p.h - p.ay };
  }

  /** The tumbleweed turned by k eighths of a turn (whole pixels, no smoothing); ay = the ball's own height. */
  private spun(k: number): (HTMLCanvasElement & { ay?: number }) | null {
    const key = `tw:${k}`, hit = this.cache.get(key);
    if (hit) return hit;
    const img = this.img('tumble');
    if (!img) return null;
    const w = img.width, h = img.height, s = Math.ceil(Math.hypot(w, h)), c = Object.assign(document.createElement('canvas'), { width: s, height: s, ay: h });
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
      const W = img.width, H = img.height;
      for (let sy = H - 2; sy >= 0; sy -= 2) {
        const hy = H - sy, dx = Math.round(s.sway * hy + Math.sin(t * 9 - hy * 0.13) * (0.5 + 2 * hy / H));
        g.drawImage(img, 0, sy, W, 2, Math.round(s.x - W / 2) + dx, d.y - hy * s.grow - 2, W, 2);
      }
    }
    drawDots(g, dustDevil(d.x, d.y, t, seed, range, 8, 2.5), SAND, this.s);
  }

  /** A copter coming near sends the birds up and away; a while after it has gone they fly the same way home. */
  /** @internal exposed for tests */
  flee(d: Decor, w: World) {
    const near = w.copters.find(c => !c.dead && Math.abs(c.x - d.x) < BIRD_NEAR && Math.abs(c.y - d.y) < BIRD_NEAR);
    let fl = this.flight.get(d);
    if (fl && w.t < fl.t0) { this.flight.delete(d); fl = undefined; } // the clock went back (a restart): that flight never happened
    if (!fl) { if (near) this.flight.set(d, { t0: w.t, dir: near.x < d.x ? 1 : -1 }); return; }
    if (fl.back === undefined) { if (!near && w.t - fl.t0 > BIRD_AWAY) fl.back = w.t; return; }
    const u = Math.max(0, FLY - (w.t - fl.back)); // how far out it still is on the way home
    if (near) this.flight.set(d, { t0: w.t - u, dir: fl.dir }); // scared again on the way: off again from where it is
    else if (u === 0) this.flight.delete(d);
  }

  /** A small animal (a bird piece is a little flock of 1-3) where decorMotion.critterAt has it now; birds in flight after flee. */
  private critter(g: CanvasRenderingContext2D, d: Decor, t: number, level: Level) {
    const n = d.kind === 'bird' ? 1 + (d.v ?? 0) % 3 : 1, fl = d.kind === 'bird' ? this.flight.get(d) : undefined;
    for (let i = 0; i < n; i++) {
      const s = critterAt(d.kind, d.left, d.right, t, d.x * 0.011 + (d.v ?? 0) + i * 0.37);
      let x = s.x + i * 9 - (n - 1) * 4, y = d.y - s.lift, frame = s.frame, dir = s.dir;
      const f = fl && flightAt(fl, t);
      if (fl && !f) continue; // away
      if (f && (f.dx || f.dy)) { x += f.dx + fl!.dir * i * 6 * Math.min(1, Math.abs(f.dx) / 90); y += f.dy; frame = 2 + (Math.floor(t * 12 + i) % 2); dir = f.dir; }
      const c = this.canvas(`crit:${d.kind}:${frame}:${dir}:${level.biome}`, () => { const p = A.critter(d.kind, frame, level.biome); return dir < 0 ? A.mirror(p) : p; });
      if (f) g.globalAlpha = f.alpha;
      blit(g, c, x - c.ax!, y - c.ay!, this.s);
      g.globalAlpha = 1;
    }
  }

  private piece(g: CanvasRenderingContext2D, d: Decor, t: number, level: Level) {
    const sea = d.kind === 'lava' ? waterNow(level, t).find(r => d.x > r.x - 20 && d.x < r.x + r.w + 20 && r.y < d.y + 100) : undefined;
    if (!sea) return this.draw1(g, d, t, level);
    if (sea.y <= d.y) return; // the water has come over its crack
    g.save(); g.beginPath(); g.rect(d.x - 200, d.y - 200, 400, sea.y - d.y + 200); g.clip(); // lava ends at the water's surface
    this.draw1(g, d, t, level);
    g.restore();
  }

  private draw1(g: CanvasRenderingContext2D, d: Decor, t: number, level: Level) {
    const ph = (d.x * 0.037) % 6.283;
    if ((d.kind === 'devil' || d.kind === 'sand') && drowned(level, d.x, d.y, t)) return; // the flood came over its floor
    switch (d.kind) {
      case 'frog': case 'lizard': case 'beetle': case 'crab': case 'hare': case 'bird': return this.critter(g, d, t, level);
      case 'runner': return this.dino(g, d, t);
      case 'sand': return drawDots(g, sandLift(Math.max(d.left, d.x - 75), Math.min(d.right, d.x + 75), d.y, t, d.x, d.dir ?? 1, this.spill.get(d)), SAND, this.s);
      case 'devil': return this.devil(g, d, t);
      case 'roost': return; // nothing itself: draw() draws its bats (bats.ts)
    }
    if (IMAGES[d.kind]) return this.image(g, d, t);
    // the frame: lava creeps (8 frames, ~4 fps), swaying pieces lean by whole pixels with the breeze or a dino's wind
    let k = 0, lean = 0;
    if (d.kind === 'lava') k = Math.floor(t * 4 + ph) % A.LAVA_FRAMES;
    const amp = SWAY[d.kind];
    if (amp) lean = Math.round(d.windy ? (d.dir ?? 1) * (2 + Math.sin(t * 5 + ph)) : amp * Math.sin(t * (d.mount === 'bed' ? 0.7 : 1.6) + ph)); // under water: slow
    const hang = d.mount === 'ceiling' || d.kind === 'roots', c = this.canvas(`${d.kind}:${d.v}:${d.mount}:${k}:${lean}:${level.biome}`, () => {
      const p = art(d, k, level.biome)!;
      return lean ? A.shear(p, y => lean * Math.pow(hang ? y / p.h : 1 - y / p.h, 1.5)) : p;
    });
    let x = d.x, y = d.y;
    if (d.mount === 'surface') { // riding the water as it stands now, bobbing a pixel; floes, flakes and twigs drift a little
      const r = waterNow(level, t)[d.pool!];
      if (!r) return;
      y = r.y + (Math.sin(t * 1.3 + ph) > 0.6 ? 1 : 0);
      if (d.kind !== 'lily' && d.kind !== 'reed') x += Math.round(Math.sin(t * 0.25 + ph) * 6);
    }
    if (d.mount === 'inside') g.globalAlpha = d.kind === 'hollow' ? 1 : d.kind === 'ember' || d.kind === 'amber' ? 0.8 : 0.55; // set into the rock: low contrast, never a ledge (a hollow is a real recess)
    else if (d.mount === 'pad' || d.mount === 'roof') g.globalAlpha = 0.85; // on a pad or its cave: a step back from the characters
    blit(g, c, x - c.ax!, y - c.ay!, this.s);
    g.globalAlpha = 1;
    if (d.kind === 'hollow' && A.hollowHolds(level.biome, d.v ?? 0) === 'eyes') { // something looking out, blinking now and then
      const e = eyesAt(t, d.x * 0.013 + d.y * 0.007);
      if (e) { g.fillStyle = A.EYES[level.biome] ?? '#f0d060'; for (const s of [-3, 2]) g.fillRect(x + s + e.look, y - 1, 2, e.open ? 2 : 1); }
    }
    if (d.kind === 'crust') { // the spring breathes: bubbles wobbling up from the vent all the way to the surface, growing as they rise
      const vent = y - c.ay!, top = (waterNow(level, t)[d.pool ?? -1]?.y ?? vent - 40) + 2, rise = vent - top;
      if (rise > 4) for (let b = 0; b < 4; b++) { // a pale ring with a lit fleck, bigger as it rises
        const k = (t * 30 / rise + ph + b / 4) % 1, by = Math.round(vent - k * rise), sz = k > 0.5 ? 4 : k > 0.2 ? 3 : 2, bx = x + Math.round(Math.sin(t * 4 + ph + b * 2) * 1.5);
        g.fillStyle = 'rgba(236,232,214,0.85)'; g.fillRect(bx, by, sz, sz);
        if (sz > 2) { g.fillStyle = 'rgba(70,110,96,0.7)'; g.fillRect(bx + 1, by + 1, sz - 2, sz - 2); g.fillStyle = '#ffffff'; g.fillRect(bx, by, 1, 1); }
      }
    }
    if (d.kind === 'campfire') {
      const f = this.canvas(`flame:${(d.v ?? 0) % 2}:${Math.floor(t * 10 + ph) % 4}`, () => A.campfireFlame((d.v ?? 0) % 2, Math.floor(t * 10 + ph) % 4));
      g.drawImage(f, d.x - f.ax!, d.y - 6 - f.ay!);
      drawDots(g, sparks(d.x, d.y, t, d.v ?? 0), SPARK, this.s);
    } else if (d.kind === 'vent') drawDots(g, steam(d.x, d.y - c.ay! + 4, t, d.v ?? 0), STEAM, this.s);
  }

  private image(g: CanvasRenderingContext2D, d: Decor, t: number) {
    const img = this.img(IMAGES[d.kind]!);
    if (!img) return;
    const inside = d.mount === 'inside', ax = img.width >> 1, ay = inside ? img.height >> 1 : img.height;
    if (inside) g.globalAlpha = 0.8; // set into the rock: a step back, never a ledge
    else if (STEP_BACK.has(d.kind)) g.globalAlpha = 0.85; // tall showpieces: background, never something to dodge
    blit(g, img, d.x - ax, d.y - ay, this.s); g.globalAlpha = 1;
  }

  /** The little dinosaur, from its manifest clips (run, look, peck; the still is look's first frame), where dinoAt has it. */
  private dino(g: CanvasRenderingContext2D, d: Decor, t: number) {
    const s = this.sprites, sp = s?.m.sprites.compsognathus;
    if (!s || !sp) return;
    const { run, look, peck } = sp.anims, len = (a?: { frames: { ms: number }[] }) => (a?.frames.reduce((n, f) => n + f.ms, 0) ?? 0) / 1000;
    if (!run || !look) return;
    const speed = DINO_STEP * run.frames.length / len(run), st = dinoAt(d, t, { look: len(look), peck: peck ? len(peck) : 0, speed });
    const a = st.clip === 'run' ? run : st.clip === 'peck' && peck ? peck : look, fr = st.clip === 'still' ? look.frames[0]! : frameAt(a, st.at);
    const img = this.hazed(`dino:${st.clip === 'still' ? 'look' : st.clip}:${a.frames.indexOf(fr)}`, s.sheets[a.sheet]!, fr, st.dir < 0);
    blit(g, img, st.x - img.ax!, d.y - img.ay!, this.s);
  }
}
