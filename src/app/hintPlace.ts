import { overlaps, type Rect } from '../core/geom';
import { hintBox, H, W } from './cards';
import { calmly } from './debugRender';

/** The room between a hint and the screen's edge, and between it and what it keeps clear of. */
const EDGE = 12, NEAR = 8;
const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where a hint goes, the same rule for every one: at the bottom, else near the top, else half way up; there in the middle, else at the
 * right, else at the left (one of two pilots' own: at their own side at any height, then the same in the middle and at the other side). The first place clear of the display and
 * of everything a pilot looks for, or the least covered one.
 */
export function placeHint(lines: readonly string[], things: readonly Rect[], display: readonly Rect[], pilot: number | null, top: number): Rect {
  const { w, h } = hintBox(lines, 0, pilot !== null), mid = (W - w) / 2, xs = pilot === 0 ? [EDGE, mid, W - EDGE - w] : pilot === 1 ? [W - EDGE - w, mid, EDGE] : [mid, W - EDGE - w, EDGE], ys = [H - EDGE - h, top, (H - h) / 2];
  let best: Rect | null = null, least = Infinity;
  for (const [x, y] of pilot === null ? ys.flatMap(y => xs.map(x => [x, y] as const)) : xs.flatMap(x => ys.map(y => [x, y] as const))) {
    const r = { x: Math.round(x), y: Math.round(y), w, h }, wide = { x: r.x - NEAR, y: r.y - NEAR, w: w + 2 * NEAR, h: h + 2 * NEAR };
    const hidden = things.reduce((n, t) => n + area(wide, t), 0) + 10 * display.reduce((n, t) => n + area(r, t), 0);
    if (hidden < least) { best = r; least = hidden; }
  }
  return best!;
}

/** One hint on the screen: it stays where it came up for as long as it shows, and turns see-through when something comes behind it. */
export class HintSpot {
  private key = '';
  private at: { lines: readonly string[]; box: Rect; solid: number } | null = null;
  /** Once a frame; where to draw it and how solid, or null for no hint. */
  update(lines: readonly string[] | null, things: readonly Rect[], display: readonly Rect[], pilot: number | null, top: number, dt: number) {
    const key = lines?.join() ?? '';
    if (key !== this.key) { this.key = key; this.at = lines && { lines, box: placeHint(lines, things, display, pilot, top), solid: 1 }; }
    if (this.at) this.at.solid = calmly(this.at.solid, things.some(t => overlaps(t, this.at!.box)) ? 0.5 : 1, dt);
    return this.at;
  }
}
