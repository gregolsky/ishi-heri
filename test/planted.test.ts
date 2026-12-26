import { describe, expect, it } from 'vitest';
import { drawPlanted, ROOTS, rootColumns } from '../src/app/sprites';
import { LEVELS } from '../src/level/levels';

// user, 2026-12-24: "The tree should have its roots deeper in the ground"
describe('the fruit tree is planted, roots in the ground', () => {
  const ground = [{ x: 0, y: 900, w: 2000, h: 300 }];
  it('over rock the roots stop raggedly a few px under its top, where the fringe is drawn over them', () => {
    const b = rootColumns(ground, 500, 900).map(c => c.bottom);
    expect(Math.max(...b)).toBe(900 + ROOTS.cut);
    expect(Math.min(...b)).toBeGreaterThanOrEqual(900);
    expect(new Set(b).size).toBeGreaterThan(1); // not a flat cut
    expect(ROOTS.sink).toBeGreaterThan(ROOTS.cut); // the root tips end up in the ground, not on it
  });
  it('past a ledge\'s end they hang over the edge, never below the ledge; on a thin ledge never below it at all', () => {
    const ledge = [{ x: 400, y: 900, w: 150, h: 40 }], c = rootColumns(ledge, 500, 900);
    expect(c.filter(k => k.x > 560).every(k => k.bottom === 940)).toBe(true);
    expect(rootColumns([{ x: 400, y: 900, w: 300, h: 2 }], 500, 900).every(k => k.bottom <= 902)).toBe(true);
  });
  it('the crown and face are drawn where they were; only the part under the split moves down', () => {
    const calls: { rects: number[][]; dy: number }[] = [];
    let rects: number[][] = [];
    const g = { save() {}, restore() {}, beginPath() { rects = []; }, clip() {}, rect(x: number, y: number, w: number, h: number) { rects.push([x, y, w, h]); } } as unknown as CanvasRenderingContext2D;
    drawPlanted(g, 500, 900, ground, dy => calls.push({ rects, dy }));
    expect(calls[0]).toEqual({ rects: [[-1e6, -1e6, 2e6, 1e6 + 900 - ROOTS.split]], dy: 0 });
    expect(calls[1]!.dy).toBe(ROOTS.sink);
    expect(calls[1]!.rects.every(([, y]) => y === 900 - ROOTS.split)).toBe(true);
  });
});

// coordinator, 2026-12-24: The Big Valley's tree had its roots hanging over the island's edge
describe('every level\'s tree has its whole root spread on rock', () => {
  const ROOT_HALF = 76; // how far each side of the foot tree-a's roots spread at the ground (sprites.ts LIP_HALF)
  it.each(LEVELS.filter(l => l.tree).map(l => [l.name, l] as const))('%s', (_, l) => {
    const t = l.tree!, bare: number[] = [];
    for (let x = t.x - ROOT_HALF; x <= t.x + ROOT_HALF; x += 2) if (!l.solids.some(r => r.y === t.y && r.x <= x && r.x + r.w >= x)) bare.push(x);
    expect(bare.length ? `${bare[0]}..${bare.at(-1)} (${bare.length})` : "", `tree at ${t.x},${t.y}`).toBe("");
  });
});
