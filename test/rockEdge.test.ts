import { describe, expect, it, vi } from 'vitest';
import type { Rect } from '../src/core/geom';
import { lifeAt } from '../src/app/caveLife';
import { fitTorch, pegLength, torchAt } from '../src/app/terrain/caveLight';
import { alongOutline, edgesFrom, edgesOf, insetAt, profile, STEP, type Opaque } from '../src/app/terrain/rockEdge';
import { LEVELS } from '../src/level/levels';
import { newWorld } from '../src/core/world';
import { T } from './helpers';

const box: Rect = { x: 100, y: 100, w: 200, h: 100 };
/** The bake's ragged rock inside the box: its top 1 to 9 px down, its right face 20 px in, its left face flush. */
const topIn = (x: number) => (Math.floor(x / 6) % 3) * 4 + 1;
const painted: Opaque = (x, y) => x >= box.x && x < box.x + box.w - 20 && y >= box.y + topIn(x) && y < box.y + box.h;

describe('how far the painted rock lies inside the box', () => {
  it('measures from each side inward to the first painted pixel', () => {
    expect(insetAt(painted, 150, 100, 0, -1)).toBe(topIn(150));
    expect(insetAt(painted, 300, 150, 1, 0)).toBe(20);
    expect(insetAt(painted, 100, 150, -1, 0)).toBe(0);
    expect(insetAt(() => false, 150, 100, 0, -1)).toBe(0); // no rock within reach: nothing to go by
  });
  it('smoothed, it is never less than the raw inset (no gap) and steps only a little from sample to sample (no jitter)', () => {
    const p = profile(box, painted);
    for (let i = 0; i < p.length; i++) {
      const s = i * STEP, side = s < box.w ? [0, -1] : s < box.w + box.h ? [1, 0] : s < 2 * box.w + box.h ? [0, 1] : [-1, 0];
      const pt = s < box.w ? [box.x + s, box.y] : s < box.w + box.h ? [box.x + box.w, box.y + s - box.w] : null;
      if (pt) expect(p[i]!).toBeGreaterThanOrEqual(insetAt(painted, pt[0]!, pt[1]!, side[0]!, side[1]!));
    }
    const top = Array.from(p.slice(5, Math.floor(box.w / STEP) - 5));
    expect(Math.max(...top.map((v, i) => (i ? Math.abs(v - top[i - 1]!) : 0)))).toBeLessThanOrEqual(3);
  });
});

describe('fitted to the painted rock', () => {
  const level = { solids: [box] }, edges = edgesFrom(level, painted);
  it('a wall torch\'s peg reaches the painted face; the light stays put', () => {
    const t = torchAt(level, { x: 300, y: 150, lit: false }), x = t.x;
    fitTorch(t, edges);
    expect(t.sink).toBe(20);
    expect(2 * pegLength(t.sink)).toBeGreaterThanOrEqual(12 + t.sink); // from the torch (12 px out of the box) to the painted rock
    expect(t.x).toBe(x);
  });
  it('a floor torch stands on the painted top', () => {
    const t = torchAt(level, { x: 150, y: 100, lit: true });
    fitTorch(t, edges);
    expect(t.sink).toBeGreaterThanOrEqual(topIn(150));
  });
  it('the walkers keep to the painted rock: never a gap between their feet and it', () => {
    const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
    for (const l of LEVELS.filter(v => v.biome === 'caves')) {
      // a bake 6 px in from every box (the thinnest rock keeps some)
      const rock: Opaque = (x, y) => l.solids.some(r => x >= r.x + 6 && x < r.x + r.w - 6 && y >= r.y + 6 && y < r.y + r.h - 6), e = edgesFrom(l, rock);
      const bare = lifeAt(l, 3, []), fitted = lifeAt(l, 3, [], false, undefined, e);
      fitted.forEach((c, i) => {
        if (c.kind === 'axolotl') return;
        const [nx, ny] = NORMAL[Math.round(c.ang / (Math.PI / 2)) & 3]!;
        expect(Math.hypot(c.x - bare[i]!.x, c.y - bare[i]!.y), `${l.name} ${c.kind}`).toBeGreaterThanOrEqual(6 - 1e-9); // moved onto it
        expect(insetAt(rock, c.x, c.y, nx, ny), `${l.name} ${c.kind} at ${c.x},${c.y}`).toBe(0); // and nothing open in front of its feet
      });
    }
  });
  it('on a stepped, ragged bake (all caves, 90 s at 60 Hz): walkers never jump and keep to the painted edge, round no corner', () => {
    const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
    const h = (a: number, b: number) => { let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
    for (const l of LEVELS.filter(v => v.biome === 'caves')) {
      // each side painted in 16 px blocks, each block 0 to 22 px in (but never more than a third of the rock)
      const step = (r: Rect, side: number, along: number) => Math.min(Math.floor(h(r.x * 7 + r.y + side, Math.floor(along / 16)) * 23), Math.floor(Math.min(r.w, r.h) / 3));
      const rock: Opaque = (x, y) => l.solids.some(r => x >= r.x + step(r, 3, y) && x < r.x + r.w - step(r, 1, y) && y >= r.y + step(r, 0, x) && y < r.y + r.h - step(r, 2, x));
      const e = edgesFrom(l, rock);
      let prev = lifeAt(l, 0, [], false, undefined, e), worst = 0, far = 0, where = '', off = '';
      for (let n = 1; n < 90 * 60; n++) {
        const cur = lifeAt(l, n / 60, [], false, undefined, e);
        cur.forEach((c, i) => { const d = Math.hypot(c.x - prev[i]!.x, c.y - prev[i]!.y); if (d > worst) { worst = d; where = `${c.kind} ${Math.round(c.x)},${Math.round(c.y)}`; } });
        if (n % 10 === 0) for (const c of cur) for (const p of c.kind === 'axolotl' ? [] : [c, ...(c.body ?? [])]) {
          const [nx, ny] = NORMAL[Math.round(p.ang / (Math.PI / 2)) & 3]!, feet = [-6, -3, 0, 3, 6].map(t => insetAt(rock, Math.round(p.x) + (ny ? t : 0), Math.round(p.y) + (nx ? t : 0), nx, ny));
          // it rests on the highest bump under its feet: no gap there, and not sunk into the rock
          const gap = Math.min(...feet), sunk = rock(p.x + nx * 4, p.y + ny * 4) && rock(p.x + nx * 5, p.y + ny * 5);
          if (gap > 2 || sunk) { far++; off ||= `${c.kind} ${Math.round(p.x)},${Math.round(p.y)} gap ${gap} sunk ${sunk}`; }
        }
        prev = cur;
      }
      expect(worst, `${l.name}: a jump at ${where}`).toBeLessThanOrEqual(4); // a fast scuttle is about 3 px a frame
      expect(far, `${l.name}: off the painted edge, e.g. ${off}`).toBe(0);
    }
  }, 60000);
  it('alongOutline is outline position on every side', () => {
    expect([alongOutline(box, 150, 100), alongOutline(box, 300, 150), alongOutline(box, 250, 200), alongOutline(box, 100, 150)]).toEqual([50, 250, 350, 550]);
  });
});

describe('the level\'s rock picture', () => {
  it('is read when a cave level begins, so that torches and creatures keep to the painted rock; other levels need none', async () => {
    const pic = { width: 4, height: 4 }, g = { drawImage: () => {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }) };
    const any = new Proxy(g as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => any }) }); vi.stubGlobal('ImageData', class { data = []; });
    const { files } = await import('../src/app/files'), { DecorLayer } = await import('../src/app/decorLayer');
    const spy = vi.spyOn(files, 'picture').mockReturnValue(pic as never);
    for (const [name, read] of [['Glow Cave', true], [LEVELS[0]!.name, false]] as const) {
      const level = { ...LEVELS.find(l => l.name === name)! }; new DecorLayer().update(newWorld(level, ['a'], T), 0);
      expect(!!edgesOf(level), name).toBe(read);
    }
    spy.mockRestore(); vi.unstubAllGlobals();
  });
});
