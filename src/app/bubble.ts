/**
 * Comic bubbles over passengers (user, 2026-12-22): a puffy thought cloud holding the stop as a big Roman numeral, its
 * tail two or three shrinking puffs down to the head; the same cloud shaking when they are impatient. Whole pixels
 * only: every shape is a mask of ink, outline and fill rows, cached per shape.
 */

export type BubbleKind = 'cloud' | 'shaky';
export interface Box { x: number; y: number; w: number; h: number }

const INK = '#1a1420', FILL = '#fff6e0';
/** Numeral height: about 60% of the cloud's, strokes 2 px (user, 2026-12-22: bolder and larger). */
const TEXT_H = 22, GAP = 3;
/** Strokes as segments in pixels, [x0, y0, x1, y1]; I barred top and bottom so I, II and III count at a glance. */
const STROKES: Record<string, { w: number; segs: number[][] }> = {
  I: { w: 8, segs: [[4, 1, 4, 21], [1, 1, 7, 1], [1, 21, 7, 21]] },
  V: { w: 12, segs: [[1, 1, 6, 21], [11, 1, 6, 21]] },
  X: { w: 12, segs: [[1, 1, 11, 21], [11, 1, 1, 21]] },
  L: { w: 10, segs: [[2, 1, 2, 21], [1, 1, 4, 1], [1, 21, 9, 21]] },
};
const dist = (x: number, y: number, [x0, y0, x1, y1]: number[]) => {
  const dx = x1! - x0!, dy = y1! - y0!, u = Math.max(0, Math.min(1, ((x - x0!) * dx + (y - y0!) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x0! - u * dx, y - y0! - u * dy);
};
/** Each letter as rows of '#' and '.', 22 rows: every pixel within 1 px of a stroke's line. */
export const LETTERS: Record<string, string[]> = Object.fromEntries(Object.entries(STROKES).map(([ch, { w, segs }]) =>
  [ch, [...Array(TEXT_H)].map((_, y) => [...Array(w)].map((_, x) => segs.some(sg => dist(x + 0.5, y + 0.5, sg) <= 1) ? '#' : '.').join(''))]));
export const textWidth = (s: string) => [...s].reduce((n, ch) => n + (LETTERS[ch]?.[0]?.length ?? 8) + GAP, 0) - GAP;

const hash = (n: number) => { n = Math.imul(n ^ n >>> 15, 2246822519); n = Math.imul(n ^ n >>> 13, 3266489917); return (n ^ n >>> 16) >>> 0; };

/** A shape as rows of runs: [y, x0, x1, 0 outline | 1 fill]. */
type Mask = { w: number; h: number; runs: [number, number, number, number][] };

function toMask(w: number, h: number, inside: (x: number, y: number) => boolean, edge: number): Mask {
  const inn = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) inn[y * w + x] = inside(x + 0.5, y + 0.5) ? 1 : 0;
  const near = (x: number, y: number) => {
    for (let dy = -edge; dy <= edge; dy++) for (let dx = -edge; dx <= edge; dx++) {
      if (dx * dx + dy * dy > edge * edge + 1) continue;
      const u = x + dx, v = y + dy;
      if (u >= 0 && v >= 0 && u < w && v < h && inn[v * w + u]) return true;
    }
    return false;
  };
  const runs: Mask['runs'] = [];
  for (let y = 0; y < h; y++) {
    let start = -1, kind = -1;
    for (let x = 0; x <= w; x++) {
      const k = x === w ? -1 : inn[y * w + x] ? 1 : near(x, y) ? 0 : -1;
      if (k !== kind) { if (kind >= 0) runs.push([y, start, x, kind]); start = x; kind = k; }
    }
  }
  return { w, h, runs };
}

/** Room around the numeral to the cloud's core edge, so the scallops never crowd it. */
const PAD_X = 7, PAD_Y = 1, PUFF = 8, EDGE = 2;
/** The bubble's outer size for a text. */
export const bubbleSize = (text: string) => ({ w: textWidth(text) + 2 * (PAD_X + PUFF + EDGE), h: TEXT_H + 2 * (PAD_Y + PUFF + EDGE) - 6 });

const masks = new Map<string, Mask>();
function shape(text: string, seed: number): Mask {
  const key = `${textWidth(text)}:${seed % 7}`;
  let m = masks.get(key);
  if (m) return m;
  const { w, h } = bubbleSize(text), cx = w / 2, cy = h / 2, a = textWidth(text) / 2 + PAD_X, b = TEXT_H / 2 + PAD_Y;
  const inEllipse = (x: number, y: number, k = 1) => ((x - cx) / (a * k)) ** 2 + ((y - cy) / (b * k)) ** 2 <= 1;
  // puffs of uneven size round the ellipse (a hand-drawn cloud, not a flower)
  const n = Math.max(7, Math.round(2 * Math.PI * Math.sqrt((a * a + b * b) / 2) / 9));
  const puffs = [...Array(n)].map((_, i) => {
    const ang = (i + (hash(seed + i) % 3) / 10) * 2 * Math.PI / n;
    return { x: cx + Math.cos(ang) * a, y: cy + Math.sin(ang) * b, r: PUFF - 2 + (hash(seed * 7 + i) % 3) };
  });
  const tx = (w - textWidth(text)) / 2 - 2, ty = (h - TEXT_H) / 2 - 2; // the numeral always sits on fill
  m = toMask(w, h, (x, y) => inEllipse(x, y) || (x > tx && x < w - tx && y > ty && y < h - ty) || puffs.some(p => (x - p.x) ** 2 + (y - p.y) ** 2 <= p.r * p.r), EDGE);
  masks.set(key, m);
  return m;
}

function paint(g: CanvasRenderingContext2D, m: Mask, x0: number, y0: number, scale = 1) {
  const cx = m.w / 2, cy = m.h / 2;
  for (const [y, a, b, k] of m.runs) {
    g.fillStyle = k ? FILL : INK;
    if (scale === 1) { g.fillRect(x0 + a, y0 + y, b - a, 1); continue; }
    // the pop: nearest-neighbour scaled about the middle, still on whole pixels
    const ya = Math.round(cy + (y - cy) * scale), yb = Math.round(cy + (y + 1 - cy) * scale);
    const xa = Math.round(cx + (a - cx) * scale), xb = Math.round(cx + (b - cx) * scale);
    if (yb > ya && xb > xa) g.fillRect(x0 + xa, y0 + ya, xb - xa, yb - ya);
  }
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (const [c, rr] of [[INK, r + 1], [FILL, r]] as const) {
    g.fillStyle = c;
    for (let dy = -Math.ceil(rr); dy <= Math.ceil(rr); dy++) {
      const half = Math.floor(Math.sqrt(Math.max(0, rr * rr - dy * dy)));
      if (rr * rr - dy * dy >= 0) g.fillRect(Math.round(x) - half, Math.round(y) + dy, 2 * half + 1, 1);
    }
  }
}

export function drawText(g: CanvasRenderingContext2D, text: string, x: number, y: number, color = INK) {
  g.fillStyle = color;
  let at = x;
  for (const ch of text) {
    const rows = LETTERS[ch] ?? LETTERS.I!;
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') g.fillRect(at + i, y + j, 1, 1); });
    at += rows[0]!.length + GAP;
  }
}

/** Seconds a new bubble takes to pop up to size. */
export const POP = 0.18;
/** The pop's scale at `age` seconds: from half size up past full, then settling. */
export const popScale = (age: number) => age >= POP ? 1 : age < POP * 0.6 ? 0.5 + age / (POP * 0.6) * 0.65 : 1.15 - (age - POP * 0.6) / (POP * 0.4) * 0.15;

/**
 * Draws a bubble with its top-left at `box` and its tail puffs leading to (ax, ay), the speaker's head. `t` is the game
 * clock (the shaky cloud jitters by it), `age` the bubble's age (the pop).
 */
export function drawBubble(g: CanvasRenderingContext2D, kind: BubbleKind, text: string, box: Box, ax: number, ay: number, seed: number, t: number, age = 1) {
  const m = shape(text, seed), s = popScale(age);
  const j = kind === 'shaky' ? hash(Math.floor(t * 15) + seed) : 0, x0 = Math.round(box.x) + (kind === 'shaky' ? (j % 3) - 1 : 0), y0 = Math.round(box.y) + (kind === 'shaky' ? ((j >>> 4) % 3) - 1 : 0);
  if (s === 1) { // the tail: shrinking puffs from the cloud's edge toward the head
    const bx = Math.max(box.x + 10, Math.min(box.x + box.w - 10, ax)), by = box.y + box.h - EDGE - 3;
    [[0.3, 3], [0.6, 2], [0.85, 1]].forEach(([u, r]) => disc(g, bx + (ax - bx) * u!, by + (ay - by) * u!, r!));
  }
  paint(g, m, x0, y0, s);
  if (s === 1) drawText(g, text, x0 + Math.round((m.w - textWidth(text)) / 2), y0 + Math.round((m.h - TEXT_H) / 2));
}
