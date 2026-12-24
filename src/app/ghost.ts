import type { GameEvent } from '../core/events';
import { clamp, type Point } from '../core/geom';
import type { World } from '../core/world';
import type { View } from './camera';
import { castOf } from './look';
import type { SpriteSet } from './sprites';

/**
 * The ghost of a passenger whose fall was fatal: made from their own pixels, it rises from where they hit the ground, sways,
 * fades and is gone. A drawing only: the game has already let go of the passenger.
 */

/** How far it rises and sways (px), sways a second, how many shapes the wisp waves through and how often it changes; clear pixels round the art. */
const RISE = 120, SWAY = 6, SWAYS = 0.6, WAVES = 4, WAVE_RATE = 6, ROOM = 6;
/** Room for a whole ghost in the picture: half its width with the sway, its height, clear px under it, and the screen px the display takes at the top. */
const HALF = 46, TALL = 90, FOOT = 8, DISPLAY = 160;
/** Where the body starts to narrow into the wisp, as a share of its height. */
const WAIST = 0.5;
const DEEP = [74, 106, 178] as const, PALE = [238, 248, 255] as const, RIM = [30, 40, 84] as const;

/** `age` seconds after the impact of a ghost that lasts `life`: whole px from the spot, how solid, and the wisp's shape. Null once it is gone. */
export function ghostAt(age: number, life: number): { dx: number; dy: number; alpha: number; wave: number } | null {
  const u = age / life;
  if (u < 0 || u >= 1) return null;
  return { dx: Math.round(SWAY * Math.sin(age * SWAYS * 2 * Math.PI)), dy: -Math.round(RISE * u), alpha: Math.min(1, (1 - u) * 2), wave: Math.floor(age * WAVE_RATE) % WAVES };
}

/** The place in the picture nearest to `at` (feet) from where a ghost is seen whole for all its rise, clear of the display. */
const inside = (at: Point, v: View): Point => ({
  x: clamp(at.x, v.x + HALF, v.x + v.w - HALF), y: clamp(at.y, v.y + DISPLAY / (v.z ?? 1) + RISE + TALL, v.y + v.h - FOOT) });

/**
 * A still (RGBA, w by h) as a ghost, ROOM px bigger on every side: its light and dark in pale blue, see-through, the legs
 * drawn together into a waving wisp, and a thin dark rim that keeps it readable on snow and sky.
 */
export function ghostPixels(src: Uint8ClampedArray, w: number, h: number, wave: number) {
  const W = w + 2 * ROOM, H = h + 2 * ROOM, px = new Uint8ClampedArray(W * H * 4), mid = (w - 1) / 2;
  for (let y = 0; y < h; y++) {
    const t = Math.max(0, (y / h - WAIST) / (1 - WAIST)), wide = 1 - 0.95 * t, bend = Math.round(ROOM * 0.8 * t * Math.sin(y * 0.16 + wave * 2 * Math.PI / WAVES));
    for (let x = -ROOM; x < w + ROOM; x++) {
      const sx = Math.round(mid + (x - bend - mid) / wide), i = (y * w + sx) * 4;
      if (sx < 0 || sx >= w || src[i + 3]! < 128) continue;
      const light = Math.pow((0.3 * src[i]! + 0.59 * src[i + 1]! + 0.11 * src[i + 2]!) / 255, 0.42), o = ((y + ROOM) * W + x + ROOM) * 4;
      for (let k = 0; k < 3; k++) px[o + k] = DEEP[k]! + (PALE[k]! - DEEP[k]!) * light;
      px[o + 3] = 235 * (1 - 0.6 * t);
    }
  }
  const body = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H && px[(y * W + x) * 4 + 3]! > 80;
  const rim: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!body(x, y) && (body(x - 1, y) || body(x + 1, y) || body(x, y - 1) || body(x, y + 1))) rim.push((y * W + x) * 4);
  for (const o of rim) { px.set(RIM, o); px[o + 3] = 190; }
  return { w: W, h: H, px };
}

export class Ghosts {
  /** `off`: they hit the ground out of the picture, so the ghost keeps to its edge until the camera gets to the spot. */
  private list: { sprite: string; x: number; y: number; age: number; off?: boolean }[] = [];
  private world: World | null = null;
  /** Each character's wisp shapes, painted once. */
  private art = new Map<string, HTMLCanvasElement[]>();

  update(w: World, events: readonly GameEvent[], dt: number) {
    if (w !== this.world) { this.world = w; this.list = []; }
    for (const s of this.list) s.age += dt;
    this.list = this.list.filter(s => s.age < w.T.overboard.ghost);
    for (const e of events) if (e.type === 'passengerFell') this.list.push({ sprite: castOf({ id: e.passenger, weight: e.weight }), x: e.x, y: e.y, age: 0 });
  }

  /** The ghosts in this picture: their feet in whole px. */
  shown(v: View) {
    return this.list.flatMap(s => {
      const at = ghostAt(s.age, this.world!.T.overboard.ghost);
      if (!at) return [];
      s.off ??= s.x < v.x || s.x > v.x + v.w || s.y < v.y || s.y > v.y + v.h;
      const from = s.off ? inside(s, v) : s;
      if (from.x === s.x && from.y === s.y) s.off = false; // the spot is in the picture now: it stays there
      return [{ sprite: s.sprite, alpha: at.alpha, wave: at.wave, x: Math.round(from.x) + at.dx, y: Math.round(from.y) + at.dy }];
    });
  }

  draw(g: CanvasRenderingContext2D, set: SpriteSet, view: View) {
    for (const s of this.shown(view)) {
      const f = set.m.sprites[s.sprite]!.anims.idle!.frames[0]!;
      g.globalAlpha = s.alpha;
      g.drawImage(this.shapes(set, s.sprite)[s.wave]!, s.x - f.ax - ROOM, s.y - f.ay - ROOM);
      g.globalAlpha = 1;
    }
  }

  private shapes(set: SpriteSet, id: string): HTMLCanvasElement[] {
    let shapes = this.art.get(id);
    if (!shapes) {
      const a = set.m.sprites[id]!.anims.idle!, f = a.frames[0]!, still = canvas(f.w, f.h);
      still.drawImage(set.sheets[a.sheet]!, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
      const src = still.getImageData(0, 0, f.w, f.h).data;
      shapes = Array.from({ length: WAVES }, (_, k) => {
        const { w, h, px } = ghostPixels(src, f.w, f.h, k), g = canvas(w, h);
        g.putImageData(new ImageData(px, w, h), 0, 0);
        return g.canvas;
      });
      this.art.set(id, shapes);
    }
    return shapes;
  }
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c.getContext('2d')!;
}
