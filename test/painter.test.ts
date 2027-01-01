// The painter's own output (tools/terrain/painter.cjs). It draws with the codixel pixel core, which lives outside the
// repository (~/.claude/skills/codixel): where that is missing (CI), these tests are skipped; the baked pictures are
// checked in terrain.test.ts, which runs everywhere.
import { describe, expect, it, vi } from 'vitest';
import { buildSurface, KINDS } from '../tools/terrain/surface.mjs';
import { BIOMES as RAMPS } from '../src/app/terrain/biomes.mjs';
import { BIOMES } from '../src/core/level';

vi.setConfig({ testTimeout: 60000 }); // painting takes seconds on a busy machine
const painter = await import('../tools/terrain/painter.cjs').catch(() => null);
const paintLevel = painter?.paintLevel ?? (() => { throw new Error('no painter'); });

describe.skipIf(!painter)(painter ? 'the painter' : 'the painter: SKIPPED, the codixel pixel core (~/.claude/skills/codixel/core/pixel.js) is not installed', () => {
  // the painter's own output: back walls fade into the distance, rock in a pool stays solid and reaches the bed
  const lum = (c: number) => 0.3 * (c & 255) + 0.59 * ((c >>> 8) & 255) + 0.11 * ((c >>> 16) & 255);
  const stats = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return { m, sd: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) }; };
  describe('what reads as solid', () => {
    const lv = { width: 700, height: 600, solids: [{ x: 0, y: 0, w: 120, h: 600 }, { x: 580, y: 0, w: 120, h: 600 }, { x: 120, y: 560, w: 460, h: 40 }, { x: 300, y: 380, w: 60, h: 100 }],
      caves: [], water: [{ x: 120, y: 500, w: 460, h: 60, rise: { to: 260 } }, { x: 120, y: 420, w: 460, h: 140 }] };
    for (const b of BIOMES) it(`${b}: back walls are faint and near the backdrop, rock keeps its contrast; rock in a pool is solid down to the bed`, () => {
      const S = buildSurface({ ...lv, biome: b }, RAMPS[b]), P = paintLevel({ ...lv, biome: b }, b), haze = (RAMPS[b] as { haze: number[] }).haze;
      const back: number[] = [], rock: number[] = [], dist = (c: number) => Math.hypot((c & 255) - haze[0]!, ((c >>> 8) & 255) - haze[1]!, ((c >>> 16) & 255) - haze[2]!);
      let dBack = 0, dRock = 0;
      for (let y = 0; y < 400; y++) for (let x = 0; x < 700; x++) { // dry rows: no water tint
        const i = y * 700 + x, cb = P.back.px[i]!, ct = P.terrain.px[i]!;
        if (S.haze[i] === 1 && cb >>> 24 === 255) { back.push(lum(cb)); dBack += dist(cb); }
        if (S.kind[i] === KINDS.K_TERRAIN && ct >>> 24) { rock.push(lum(ct)); dRock += dist(ct); }
      }
      if (b === 'caves') expect(back.length, 'no slabs out of the walls in a cave: its backdrop is the far wall').toBeLessThan(1000);
      else {
        expect(back.length).toBeGreaterThan(1000);
        expect(stats(back).sd, 'back wall contrast').toBeLessThan(stats(rock).sd * 0.6);
      }
      if (b !== 'volcano' && b !== 'caves') expect(dBack / back.length, 'back walls nearer the backdrop').toBeLessThan(dRock / rock.length); // the volcano's sky is as dark as its rock: there the ember rim tells them apart
      // the pillar in the pool: opaque rock in the rock layer from its top to its foot, and a base below it down to the bed
      for (let y = 425; y < 560; y++) { let solid = 0; for (let x = 315; x < 345; x++) if (P.terrain.px[y * 700 + x]! >>> 24 === 255) solid++; expect(solid, `row ${y}`).toBeGreaterThan(20); }
    });
    it('volcano: the rock wears an ember rim on its faces, much brighter than its body, so it reads on the dark sky', () => {
      const P = paintLevel({ ...lv, biome: 'volcano' }, 'volcano'), edge: number[] = [], body: number[] = [];
      for (let y = 60; y < 240; y++) { // the left wall's face; the first 2 px are rim wherever the face is drawn
        let x = 119; while (x > 100 && !(P.terrain.px[y * 700 + x]! >>> 24)) x--;
        edge.push(lum(P.terrain.px[y * 700 + x]!)); body.push(lum(P.terrain.px[y * 700 + 60]!));
      }
      expect(stats(edge).m).toBeGreaterThan(stats(body).m + 40);
    });
  });
  
  describe('rock under rising water', () => {
    it('is tinted live, not in the bake, so it is never tinted twice and its shade follows the surface', () => {
      const lv = { width: 700, height: 600, biome: 'desert', solids: [{ x: 0, y: 0, w: 120, h: 600 }, { x: 580, y: 0, w: 120, h: 600 }, { x: 120, y: 560, w: 460, h: 40 }, { x: 300, y: 300, w: 60, h: 260 }], caves: [] };
      const risen = paintLevel({ ...lv, water: [{ x: 120, y: 500, w: 460, h: 60, rise: { to: 200 } }] }, 'desert'), dry = paintLevel({ ...lv, water: [] }, 'desert');
      const still = paintLevel({ ...lv, water: [{ x: 120, y: 500, w: 460, h: 60 }] }, 'desert'), palette = new Set(dry.terrain.px);
      const dryShare = (P: typeof dry) => { let k = 0, n = 0; for (let y = 505; y < 555; y++) for (let x = 310; x < 350; x++) { n++; if (palette.has(P.terrain.px[y * 700 + x]!)) k++; } return k / n; };
      expect(dryShare(risen)).toBeGreaterThan(0.95); // dry rock colours: the tint comes live
      expect(dryShare(still)).toBeLessThan(0.3); // still water: tinted in the bake
    });
  });
});
