import { hash } from '../core/geom';
import type { Biome, Level } from '../core/level';
import type { View } from './camera';
import { BIOMES } from './terrain/biomes.mjs';

/** The rock round a level smaller than the picture two pilots share: what the level's edges, which nobody can fly through, look like. */

const TILE = 252, CELL = 63;
type RGB = [number, number, number];

/** A square of rough stones that repeats without a seam: each pixel its nearest stone's tone, dark in the joints. */
export function stoneTile(ramp: readonly RGB[]): Uint8ClampedArray<ArrayBuffer> {
  const n = TILE / CELL, px = new Uint8ClampedArray(TILE * TILE * 4); // a size that is whole at SMALL and TINY too
  const stone = (i: number, j: number) => { const a = (i + n) % n, b = (j + n) % n, h = hash(a + 1, b * 7 + 3); return { x: (i + 0.2 + (h % 60) / 100) * CELL, y: (j + 0.2 + (h >>> 8) % 60 / 100) * CELL, tone: (h >>> 16) % 3 }; };
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    let d1 = Infinity, d2 = Infinity, near = { x: 0, y: 0, tone: 0 };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const s = stone(Math.floor(x / CELL) + i, Math.floor(y / CELL) + j), d = Math.hypot(x - s.x, (y - s.y) * 1.3);
      if (d < d1) { d2 = d1; d1 = d; near = s; } else if (d < d2) d2 = d;
    }
    const joint = d2 - d1, lit = (near.x - x + (near.y - y) * 1.4) / CELL; // light from the upper left, as on the baked rock
    const c = joint < 3 ? ramp[0]! : ramp[1]!, k = joint < 3 ? 0.75 : joint < 7 ? 0.8 : 0.86 + near.tone * 0.05 + (lit > 0.45 ? 0.14 : 0);
    px.set([c[0] * k, c[1] * k, c[2] * k, 255], (y * TILE + x) * 4);
  }
  return px;
}

/** The parts of the view outside the level. The sky goes on above a level open to it; one with rock at its top gets more of it. */
export function outside(level: Pick<Level, 'width' | 'height' | 'solids'>, view: View) {
  const { width, height } = level, x0 = Math.floor(view.x), y0 = Math.floor(view.y), x1 = Math.ceil(view.x + view.w), y1 = Math.ceil(view.y + view.h), roof = level.solids.some(r => r.y <= 0);
  return [
    { x: x0, y: y0, w: -x0, h: y1 - y0 }, { x: width, y: y0, w: x1 - width, h: y1 - y0 },
    { x: Math.max(0, x0), y: height, w: Math.min(width, x1) - Math.max(0, x0), h: y1 - height },
    ...(roof ? [{ x: Math.max(0, x0), y: y0, w: Math.min(width, x1) - Math.max(0, x0), h: -y0 }] : []),
  ].filter(r => r.w > 0 && r.h > 0);
}

const patterns = new Map<string, CanvasPattern | null>();
function stones(g: CanvasRenderingContext2D, biome: Biome, k: number) {
  const key = `${biome}${k}`;
  if (!patterns.has(key)) {
    const c = document.createElement('canvas'); c.width = c.height = TILE;
    c.getContext('2d')!.putImageData(new ImageData(stoneTile(BIOMES[biome].rock as RGB[]), TILE, TILE), 0, 0);
    const small = document.createElement('canvas'); small.width = small.height = TILE * k;
    small.getContext('2d')!.drawImage(c, 0, 0, TILE * k, TILE * k);
    patterns.set(key, g.createPattern(small, 'repeat'));
  }
  return patterns.get(key)!;
}

/** Drawn over the terrain, in the world's coordinates. */
export function drawSurround(g: CanvasRenderingContext2D, level: Level, view: View) {
  const parts = outside(level, view);
  if (!parts.length) return;
  const k = view.s ?? 1;
  g.save(); g.scale(1 / k, 1 / k); // pixel for pixel
  g.fillStyle = stones(g, level.biome, k) ?? '#1a1420';
  for (const r of parts) g.fillRect(Math.floor(r.x * k), Math.floor(r.y * k), Math.ceil(r.w * k) + 1, Math.ceil(r.h * k) + 1);
  g.restore();
  // an edge that reads as an edge: a dark line with a paler one behind it
  const { width: w, height: h } = level, ramp = BIOMES[level.biome].rock as RGB[], top = Math.min(0, view.y);
  for (const [c, d, t] of [[ramp[2]!, 4, 6], [ramp[0]!, 0, 4]] as const) {
    g.fillStyle = `rgb(${c.join(',')})`;
    g.fillRect(-d - t, top, t, h - top); g.fillRect(w + d, top, t, h - top); g.fillRect(-d - t, h + d, w + 2 * (d + t), t);
    if (parts.some(r => r.x >= 0 && r.y < 0 && r.x < w)) g.fillRect(-d - t, -d - t, w + 2 * (d + t), t);
  }
}
