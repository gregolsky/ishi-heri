import type { Rect } from '../core/geom';

/** Does the player use a touch screen now? touch.ts keeps it up to date; words, tap targets and the buttons follow it. */
export const using = { touch: false };

/** `n` tiles for a finger in rows of `cols`, filling the box. */
export function tiles(n: number, cols: number, box: Rect, gap = 10): Rect[] {
  const rows = Math.ceil(n / cols), w = (box.w - (cols - 1) * gap) / cols, h = (box.h - (rows - 1) * gap) / rows;
  return Array.from({ length: n }, (_, i) => ({ x: Math.round(box.x + (i % cols) * (w + gap)), y: Math.round(box.y + Math.floor(i / cols) * (h + gap)), w: Math.floor(w), h: Math.floor(h) }));
}
export const within = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** What a tile looks like, so that it reads as something to tap. */
export function plate(g: CanvasRenderingContext2D, r: Rect, lit = false) {
  g.fillStyle = '#241a1c'; g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = lit ? '#a8683c' : '#7a4a30'; g.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  g.fillStyle = lit ? '#c8885a' : '#94603e'; g.fillRect(r.x + 3, r.y + 3, r.w - 6, 3);
}

/** Text for a screen reader: with touch, without the parts that say which key to press. */
export const spoken = (text: string) => !using.touch ? text :
  text.replace(/(,)?\s*\b(?:Up and Down|Left and Right|Enter|Escape|Up|X) (?:to|goes|starts|again)\b[^.]*\./g, (_, comma) => comma ? '.' : '').replace('?.', '?').trim();
