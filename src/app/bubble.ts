/**
 * Comic bubbles over passengers (user, 2026-12-22): a puffy thought cloud holding the stop as a big Roman numeral, its
 * tail two or three shrinking puffs down to the head; the same cloud shaking when they are impatient. Whole pixels
 * only: every shape is a mask of ink, outline and fill rows, cached per shape.
 */

export type BubbleKind = 'cloud' | 'shaky';
export interface Box { x: number; y: number; w: number; h: number }
/** A picture a cloud holds: `w` x `h` px, drawn with its top-left at (x, y). */
export interface Pic { w: number; h: number; draw: (g: CanvasRenderingContext2D, x: number, y: number) => void }
/**
 * What a cloud holds: a stop number (`text`), or a picture (`pic`, glyphs.ts); a stop number may wear a `badge` on its
 * top-right corner, on a cream puff of its own. `small`: the pilot's cloud, tighter round its picture.
 */
export interface Content { text?: string; pic?: Pic; badge?: Pic; small?: boolean }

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

/** Room around the numeral to the cloud's core edge, so the scallops never crowd it; a picture's, and the pilot's smaller cloud's. */
const PAD = { text: [7, 1, 8], pic: [4, 1, 8], small: [3, 0, 6] } as const, EDGE = 2;
/** A badge's cream puff: its radius over half the badge's size, and how far it stands out of the cloud right and up. */
const BADGE_RIM = 2, BADGE_OUT = { x: 11, y: 9 };
const inner = (c: Content) => c.pic ? { w: c.pic.w, h: c.pic.h, pad: PAD[c.small ? 'small' : 'pic'] } : { w: textWidth(c.text ?? ''), h: TEXT_H, pad: PAD.text };
const cloudOnly = (c: Content) => { const { w, h, pad: [px, py, puff] } = inner(c); return { w: w + 2 * (px + puff + EDGE), h: h + 2 * (py + puff + EDGE) - 6 }; };
const asContent = (c: string | Content): Content => typeof c === 'string' ? { text: c } : c;
/** The bubble's outer size: the cloud, and its badge's puff standing out of the corner. */
export function bubbleSize(content: string | Content) {
  const c = asContent(content), { w, h } = cloudOnly(c);
  return c.badge ? { w: w + BADGE_OUT.x, h: h + BADGE_OUT.y } : { w, h };
}
/** Where a badge goes in a bubble at (0, 0): its puff's middle and radius, and the picture's top-left (whole pixels). */
export function badgeAt(content: Content) {
  const b = content.badge!, { w } = cloudOnly(content), r = Math.ceil(Math.max(b.w, b.h) / 2) + BADGE_RIM, cx = w + BADGE_OUT.x - r - 2, cy = r + 1;
  return { cx, cy, r, x: cx - Math.floor(b.w / 2), y: cy - Math.floor(b.h / 2) };
}
/** Where the content's middle (the numeral or picture) sits in a bubble at (0, 0). */
export function innerAt(content: Content) {
  const c = content, { w, h } = cloudOnly(c), i = inner(c), top = c.badge ? BADGE_OUT.y : 0;
  return { x: Math.round((w - i.w) / 2), y: top + Math.round((h - i.h) / 2), w: i.w, h: i.h };
}

const masks = new Map<string, Mask>();
function shape(c: Content, seed: number): Mask {
  const { w: iw, h: ih, pad: [PAD_X, PAD_Y, PUFF] } = inner(c), key = `${iw}x${ih}:${PAD_X}:${seed % 7}`;
  let m = masks.get(key);
  if (m) return m;
  const { w, h } = cloudOnly(c), cx = w / 2, cy = h / 2, a = iw / 2 + PAD_X, b = ih / 2 + PAD_Y;
  const inEllipse = (x: number, y: number, k = 1) => ((x - cx) / (a * k)) ** 2 + ((y - cy) / (b * k)) ** 2 <= 1;
  // puffs of uneven size round the ellipse (a hand-drawn cloud, not a flower)
  const n = Math.max(7, Math.round(2 * Math.PI * Math.sqrt((a * a + b * b) / 2) / 9));
  const puffs = [...Array(n)].map((_, i) => {
    const ang = (i + (hash(seed + i) % 3) / 10) * 2 * Math.PI / n;
    return { x: cx + Math.cos(ang) * a, y: cy + Math.sin(ang) * b, r: PUFF - 2 + (hash(seed * 7 + i) % 3) };
  });
  const tx = (w - iw) / 2 - 2, ty = (h - ih) / 2 - 2; // the numeral always sits on fill
  m = toMask(w, h, (x, y) => inEllipse(x, y) || (x > tx && x < w - tx && y > ty && y < h - ty) || puffs.some(p => (x - p.x) ** 2 + (y - p.y) ** 2 <= p.r * p.r), EDGE);
  masks.set(key, m);
  return m;
}

const painted = new Map<Mask, HTMLCanvasElement>();
function paint(g: CanvasRenderingContext2D, m: Mask, x0: number, y0: number, scale = 1) {
  if (scale === 1) { // at rest: painted once onto a canvas of its own (a cloud is a hundred fills)
    let cv = painted.get(m);
    if (!cv) { cv = document.createElement('canvas'); cv.width = m.w; cv.height = m.h; const c = cv.getContext('2d')!; for (const [y, a, b, k] of m.runs) { c.fillStyle = k ? FILL : INK; c.fillRect(a, y, b - a, 1); } painted.set(m, cv); }
    g.drawImage(cv, x0, y0);
    return;
  }
  const cx = m.w / 2, cy = m.h / 2;
  for (const [y, a, b, k] of m.runs) {
    g.fillStyle = k ? FILL : INK;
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
export function drawBubble(g: CanvasRenderingContext2D, kind: BubbleKind, content: string | Content, box: Box, ax: number, ay: number, seed: number, t: number, age = 1) {
  const c = asContent(content), m = shape(c, seed), s = popScale(age), top = c.badge ? BADGE_OUT.y : 0;
  const j = kind === 'shaky' ? hash(Math.floor(t * 15) + seed) : 0, x0 = Math.round(box.x) + (kind === 'shaky' ? (j % 3) - 1 : 0), y0 = Math.round(box.y) + (kind === 'shaky' ? ((j >>> 4) % 3) - 1 : 0);
  if (s === 1) { // the tail: shrinking puffs from the cloud's edge toward the head
    const bx = Math.max(box.x + 10, Math.min(box.x + m.w - 10, ax)), by = box.y + box.h - EDGE - 3, small = c.small ? 1 : 0;
    [[0.3, 3 - small], [0.6, 2 - small / 2], [0.85, 1]].forEach(([u, r]) => disc(g, bx + (ax - bx) * u!, by + (ay - by) * u!, r!));
  }
  paint(g, m, x0, y0 + top, s);
  if (s !== 1) return;
  const at = innerAt(c);
  if (c.pic) c.pic.draw(g, x0 + at.x, y0 + at.y); else drawText(g, c.text ?? '', x0 + at.x, y0 + at.y);
  if (c.badge) { const b = badgeAt(c); disc(g, x0 + b.cx, y0 + b.cy, b.r); c.badge.draw(g, x0 + b.x, y0 + b.y); }
}
