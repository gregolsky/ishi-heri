import { describe, expect, it } from 'vitest';
import { BACKDROP, backdropFile, backdropOffset } from '../src/app/backdrop';
import { BIOMES } from '../src/core/level';
import { LEVELS } from '../src/level/levels';

const built = Object.keys(import.meta.glob('../public/backgrounds/*.png'));

const img = { w: 1344, h: 756 }, view = (x: number, y: number) => ({ x, y, w: 960, h: 540 });

describe('biome backdrop', () => {
  it('each biome has its image, built in public/backgrounds', () => {
    for (const b of BIOMES) expect(built, b).toContain(`../public/${backdropFile(b).slice(2)}`);
    expect(backdropFile('winter')).toBe('./backgrounds/winter.png');
  });
  it('scrolls at 15 % of camera x and 5 % of camera y', () => {
    const o = backdropOffset(view(1000, 200), { width: 2880, height: 1080 }, img);
    expect(o.x).toBeCloseTo(-1000 * BACKDROP.px);
    expect(o.y).toBeCloseTo(-200 * BACKDROP.py);
  });
  it('never shows an edge, even at the far corner of the widest and tallest levels', () => {
    for (const lv of LEVELS) {
      const o = backdropOffset(view(lv.width - 960, lv.height - 540), lv, img);
      expect(o.x + img.w, lv.name).toBeGreaterThanOrEqual(960);
      expect(o.y + img.h, lv.name).toBeGreaterThanOrEqual(540);
      expect(backdropOffset(view(0, 0), lv, img)).toEqual({ x: -0, y: -0 });
    }
  });
  it('a level no bigger than the screen holds it still', () => expect(backdropOffset(view(0, 0), { width: 960, height: 540 }, img)).toEqual({ x: -0, y: -0 }));
});

describe('world sprites stand on the ground', () => {
  const manifest = Object.values(import.meta.glob('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0] as {
    sprites: Record<string, { base?: number; sink?: number; anims: Record<string, { frames: { ay: number }[] }> }>;
  };
  it('the tree, stone and dino are anchored on their foot line (from the pixels), the tree sunk a little by its roots', () => {
    for (const id of ['tree-a', 'stone', 'dino-a']) {
      const s = manifest.sprites[id]!;
      expect(s.base, id).toBeGreaterThan(0);
      // the dino's idle is only its eye, drawn over breath frame 0 at the same anchor (see decorAnims.test.ts)
      for (const [n, a] of Object.entries(s.anims)) if (!(id === 'dino-a' && n === 'idle')) for (const f of a.frames) expect(f.ay, id).toBe(s.base! - s.sink!);
    }
    expect(manifest.sprites['tree-a']!.sink).toBeGreaterThanOrEqual(2);
  });
});

describe('backdrop redraws', () => {
  it('on a canvas of its own it skips frames where it has not moved a pixel; on a shared canvas it always draws', async () => {
    const { Backdrop } = await import('../src/app/backdrop');
    const lv = { width: 4000, height: 2000 }, at = (x: number) => ({ x, y: 0, w: 960, h: 540 });
    const count = (own: boolean, xs: number[]) => {
      let n = 0;
      const g = { canvas: { width: 960, height: 540 }, imageSmoothingEnabled: true, drawImage: () => { n++; } } as unknown as CanvasRenderingContext2D;
      const b = new Backdrop(own, { picture: () => ({ width: 672, height: 378 }) as ImageBitmap });
      for (const x of xs) b.draw(g, 'plains', at(x), lv);
      return n;
    };
    expect(count(true, [100, 101, 102, 103])).toBe(1); // 0.15 of 3 px is under a pixel
    expect(count(true, [100, 200])).toBe(2);
    expect(count(false, [100, 101, 102, 103])).toBe(4);
  });
});
