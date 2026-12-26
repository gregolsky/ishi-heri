import { describe, expect, it } from 'vitest';
import { breathMouths, dinoHead, dinoSpot, treeSprite } from '../src/app/worldLook';
import { overlaps, type Rect } from '../src/core/geom';
import type { Level } from '../src/core/level';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import type { Manifest } from '../src/app/sprites';
import manifest from '../public/sprites/manifest.json';

const M = manifest as unknown as Manifest;
/** The tree at its widest (any frame), and its crown: the sprite down to 35 px under the lowest fruit. */
function treeBoxes(level: Level) {
  const t = level.tree!, s = M.sprites[treeSprite(level.biome)]!, frames = Object.values(s.anims).flatMap(a => a.frames);
  const x0 = t.x + Math.min(...frames.map(f => -f.ax)), x1 = t.x + Math.max(...frames.map(f => f.w - f.ax)), top = t.y - Math.max(...frames.map(f => f.ay));
  const crownBottom = t.y + Math.max(...(s.fruit ?? [[0, -120]]).map(([, y]) => y)) + 35;
  return { whole: { x: x0, y: top, w: x1 - x0, h: t.y - top }, crown: { x: x0, y: top, w: x1 - x0, h: crownBottom - top } };
}
/** Each wind dino's head, and its breath where it leaves the mouth (the first 200 px, as tall as its wobble there). */
function dinoBoxes(level: Level): { head: Rect; breath: Rect }[] {
  const mouthY = M.sprites['dino-a']!.mouth![1];
  return level.wind.flatMap(z => {
    const s = dinoSpot(level, z);
    if (!s) return [];
    const m = breathMouths(level, s, mouthY)[0]!;
    return [{ head: dinoHead(s.x, s.y, s.dir), breath: { x: s.dir > 0 ? m.x : m.x - 200, y: m.y - 35, w: 200, h: 70 } }];
  });
}
const covered = (level: Level) => {
  const { whole, crown } = treeBoxes(level);
  return dinoBoxes(level).flatMap(d => [...(overlaps(d.head, whole) ? ['head'] : []), ...(overlaps(d.breath, crown) ? ['breath'] : [])]);
};

// user, 2026-12-24: the tree covered the wind dino's face (Cistern, Stormy Ridge, The Big Valley); the trees moved to new spots
describe('the wind dino and the tree', () => {
  const named = LEVELS.map((l, i) => [LEVEL_FILES[i]!.split('/').pop()!, l] as const).filter(([, l]) => l.tree && !l.race && dinoBoxes(l).length);
  it('levels with both a tree and a wind dino are checked', () => expect(named.length).toBeGreaterThanOrEqual(3));
  it.each(named)('%s: the tree at its widest is clear of the dino\'s head, its crown clear of the breath leaving the mouth', (_, l) => expect(covered(l)).toEqual([]));
  it('the check catches the old spots (tree at 160, 130, 160 on the dino\'s ledge)', () => {
    for (const [name, x, y] of [['Cistern', 160, 900], ['Stormy Ridge', 130, 600], ['The Big Valley', 160, 420]] as const) {
      const l = LEVELS.find(v => v.name === name)!;
      expect(covered({ ...l, tree: { x, y } }), name).toContain('head');
    }
  });
});
