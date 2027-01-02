import { clamp, type Rect } from '../core/geom';
import type { World } from '../core/world';
import { cardOffset } from './cards';
import { Layer } from './layer';
import { drawKept, STONE } from './pixelFont';
import { SpriteRenderer } from './spriteRender';
import type { SpriteSet } from './sprites';

/** The journey map: a level's first title card. The copter flies over the island from the last level's stop to this one's. */

export const JOURNEY = './journey.png';
type Stop = readonly [x: number, y: number];
/** Every level's stop on the picture, in the order they are played, a land a line. More levels: their stops at the end, and a picture that has the place. */
const LANDS: readonly (readonly Stop[])[] = [
  /* plains */ [[94, 448], [127, 432], [156, 411], [189, 399], [195, 371], [161, 359], [127, 344]],
  /* jungle */ [[160, 313], [189, 279], [131, 260], [181, 230], [191, 194], [248, 184], [309, 179]],
  /* desert */ [[372, 182], [433, 186], [494, 196], [443, 214], [394, 240], [453, 251], [515, 258]],
  /* winter */ [[479, 287], [429, 290], [378, 300], [364, 335], [414, 352], [415, 391], [446, 397]],
  /* volcano */ [[508, 379], [573, 338], [636, 288], [700, 253], [781, 245], [853, 269], [920, 312]],
  /* caves */ [[819, 405], [791, 404], [765, 408], [742, 422], [713, 423], [715, 398], [716, 369]],
];
export const STOPS: readonly Stop[] = LANDS.flat();

/** The copter on the map: its share of the game's size, its box, where in that its anchor is (the ground under the mast), and the gap between two. */
const SHARE = 0.34, COPTER = { w: 78, h: 58, ax: 42, ay: 55 }, GAP = 4;
/** Where the heading is, above every copter. */
export const HEADING: Rect = { x: 280, y: 26, w: 400, h: 70 };
/** Seconds the copter waits at the last stop, and flies. */
const WAIT = 0.4, FLIGHT = 1.9;

export const stateOf = (stop: number, level: number) => stop < level ? 'done' : stop === level ? 'current' : 'coming';
/** How far the flight is, 0 to 1, `t` s into the card; gentle at both ends. */
export const flown = (t: number) => { const u = clamp((t - WAIT) / FLIGHT, 0, 1); return u * u * (3 - 2 * u); };

/** The trail from the stop before `level` to its own, through both, bending as their neighbours ask (Catmull-Rom). */
function trail(level: number, u: number): Stop {
  const at = (i: number) => STOPS[clamp(i, 0, STOPS.length - 1)]!, [a, b, c, d] = [at(level - 2), at(level - 1), at(level), at(level + 1)];
  const along = (k: 0 | 1) => b[k] + u / 2 * (c[k] - a[k] + u * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + u * (3 * (b[k] - c[k]) + d[k] - a[k])));
  return [along(0), along(1)];
}
/** The box of `n` copters side by side, `u` of the way to this level's stop: above the trail, so that the ring at its end stays in sight. */
export function placed(level: number, n: number, u: number): Rect {
  const [x, y] = level ? trail(level, u) : STOPS[0]!, w = n * COPTER.w + (n - 1) * GAP;
  return { x: clamp(x - w / 2, 4, 956 - w), y: y - 12 - COPTER.h, w, h: COPTER.h };
}

const MARKS: Record<ReturnType<typeof stateOf>, readonly (readonly [radius: number, colour: string])[]> = {
  done: [[5, '#241614'], [4, '#d69628'], [3, '#f6c850']],
  current: [[9, '#241614'], [8, '#fff0d2'], [6, '#241614'], [5, '#dc3228'], [2, '#ffc8b4']],
  coming: [[4, '#e6dcc8'], [3, '#322c34']],
};
function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string) {
  g.fillStyle = colour;
  for (let d = -r; d <= r; d++) { const half = Math.floor(Math.sqrt(r * r + r - d * d)); g.fillRect(x - half, y + d, 2 * half + 1, 1); }
}

const LEVEL = { fill: '#f4ead2', low: '#d8c8a8', outline: '#241a1c', lowFrom: 4 };

/** What main.ts knows of this moment: `left` s of the card's `whole`; `still`: no motion is wanted. */
export interface Moment { level: number; left: number; whole: number; still: boolean }

export class JourneyMap {
  private picture = new Layer();
  private sprites: SpriteRenderer;
  private world: World | null = null;
  private last = 0;
  private full = document.createElement('canvas');
  private half = document.createElement('canvas');
  private small = document.createElement('canvas');

  constructor(s: SpriteSet) {
    this.sprites = new SpriteRenderer(s); // its own: the game's goes on with the copters behind the map
    Object.assign(this.full, { width: 280, height: 200 }); Object.assign(this.half, { width: 140, height: 100 }); Object.assign(this.small, { width: COPTER.w, height: COPTER.h });
  }

  /** `like`: the game's own renderer, for the golden copters and the second pilot's blue. */
  draw(g: CanvasRenderingContext2D, map: ImageBitmap, w: World, like: SpriteRenderer, { level, left, whole, still }: Moment) {
    const t = whole - left, off = cardOffset(left), crew = [...w.copters].sort((a, b) => a.id - b.id); // both sides of a room see them in the same places
    const u = still ? 1 : flown(t), at = placed(level, crew.length, u), before = placed(level, crew.length, still ? 1 : flown(t - 0.05));
    const fresh = this.world?.level !== w.level || t < this.last, dt = fresh ? 0 : t - this.last;
    this.last = t;
    const vx = (at.x - before.x) * 20, flying = Math.abs(vx) > 12;
    this.world = { ...w, passengers: [], baskets: undefined, t, copters: crew.map(c => ({ ...c, x: 140, y: 180 - w.T.copter.h / 2, vx, vy: 0, ang: flying ? clamp(vx / 12, -8, 8) : 0, ground: false, dead: 0, hurt: 0, load: 0, wait: 0, stamina: w.T.stamina.max })) };
    this.sprites.gold = like.gold; this.sprites.marked = like.marked;
    if (!still) this.sprites.update(this.world, [], dt);

    this.picture.draw(g, `${level}`, own => {
      own.drawImage(map, 0, 0);
      STOPS.forEach(([x, y], i) => { for (const [r, colour] of MARKS[stateOf(i, level)]) disc(own, x, y, r, colour); });
    }, -off);
    crew.forEach((_, i) => {
      const bob = still || u < 1 && u > 0 ? 0 : 2 * Math.sin(t * 5 + i * 2);
      this.copter(g, this.world!, i, Math.round(at.x + i * (COPTER.w + GAP)), Math.round(at.y + bob - off));
    });
    drawKept(g, `Level ${level + 1}`, 480, HEADING.y + 4 - off, 4, LEVEL);
    drawKept(g, w.level.name, 480, HEADING.y + 42 - off, 3, STONE);
  }

  /** One copter, made small in two steps (in one, some browsers skip pixels), with a dark edge that keeps it readable on any land. */
  private copter(g: CanvasRenderingContext2D, w: World, i: number, x: number, y: number) {
    const fresh = (cv: HTMLCanvasElement) => { const c = cv.getContext('2d')!; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, cv.width, cv.height); return c; };
    const full = fresh(this.full), half = fresh(this.half), small = fresh(this.small);
    full.imageSmoothingEnabled = false; this.sprites.drawCopter(full, w, w.copters[i]!);
    half.drawImage(this.full, 0, 0, 140, 100);
    const put = (dx: number, dy: number) => small.drawImage(this.half, COPTER.ax - 140 * SHARE + dx, COPTER.ay - 180 * SHARE + dy, 280 * SHARE, 200 * SHARE);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) put(dx, dy);
    small.globalCompositeOperation = 'source-in'; small.fillStyle = '#241614'; small.fillRect(0, 0, COPTER.w, COPTER.h);
    small.globalCompositeOperation = 'source-over'; put(0, 0);
    g.drawImage(this.small, x, y);
  }
}
