import { overlaps, type Rect } from '../core/geom';

/** Where comic bubbles go. Apart from bubble.ts, which the terrain painter loads in plain Node for its letters. */

/** Gap kept between the head and the bubble for the tail puffs. */
const TAIL = 10, MARGIN = 4;

/**
 * Where bubbles go: above each speaker's head (ax, ay = the top of the head), a little to `side`, kept on screen, off
 * each other and off the `avoid` boxes (the anime marks, the HUD) and an item's own, and never over a face: near the top edge they move
 * beside the head instead. A speaker off the screen has theirs at the edge, the way to them. Earlier items win their spot.
 */
export function placeBubbles(items: readonly { ax: number; ay: number; w: number; h: number; side?: -1 | 1; avoid?: readonly Rect[] }[], view: Rect, avoid: readonly Rect[] = []): Rect[] {
  const placed: Rect[] = [];
  const clampX = (x: number, w: number) => Math.max(view.x + MARGIN, Math.min(view.x + view.w - MARGIN - w, x));
  const clampY = (y: number, h: number) => Math.max(view.y + MARGIN, Math.min(view.y + view.h - MARGIN - h, y));
  for (const it of items) {
    const side = it.side ?? -1, cands: Rect[] = [];
    for (let up = 0; up < 4; up++) for (const dx of [side * 14, 0, -side * 14, side * (it.w / 2 + 6), -side * (it.w / 2 + 6)])
      cands.push({ x: clampX(it.ax + dx - it.w / 2, it.w), y: clampY(it.ay - TAIL - it.h - up * (it.h + 2), it.h), w: it.w, h: it.h });
    // beside the head, for a speaker near the top of the screen
    for (const s of [side, -side]) cands.push({ x: clampX(s < 0 ? it.ax - 22 - it.w : it.ax + 22, it.w), y: clampY(it.ay - it.h / 2, it.h), w: it.w, h: it.h });
    const taken = [{ x: it.ax - 14, y: it.ay, w: 28, h: 30 }, ...placed, ...avoid, ...(it.avoid ?? [])]; // their face first; `it.avoid`: more for this one
    const free = (b: Rect) => !taken.some(o => overlaps(b, o));
    placed.push(cands.find(free) ?? nearestFree(cands[0]!, taken, clampX, clampY, free));
  }
  return placed;
}

/** The free spot nearest to `want`: it lies level with `want` or right beside one of the taken boxes. `want` if there is none. */
function nearestFree(want: Rect, taken: readonly Rect[], clampX: (x: number, w: number) => number, clampY: (y: number, h: number) => number, free: (b: Rect) => boolean): Rect {
  const { w, h } = want, xs = [want.x, ...taken.flatMap(o => [o.x - w - 1, o.x + o.w + 1])], ys = [want.y, ...taken.flatMap(o => [o.y - h - 1, o.y + o.h + 1])];
  const spots = xs.flatMap(x => ys.map(y => ({ x, y, w, h }))).filter(b => clampX(b.x, w) === b.x && clampY(b.y, h) === b.y);
  const far = (b: Rect) => Math.hypot(b.x - want.x, b.y - want.y);
  return spots.sort((a, b) => far(a) - far(b)).find(free) ?? want;
}
