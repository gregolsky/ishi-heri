import { describe, expect, it } from 'vitest';
import { decorFor, fitToRock, realRock, type Decor } from '../src/app/decor';
import { LEVELS, LEVEL_FILES } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { decodePng } from './png';
import { art, halfWidth } from '../src/app/decorLayer';

// The baked terrain: `<name>.png` is the rock, with the roots, icicles, drips and pool bases painted round it opaque too,
// so only its opaque pixels inside the level's solid rects are rock a piece may rest on; `<name>-back.png` holds the back
// walls and the cave heaps (roof pieces stand on the heaps, never on back wall).
const files = import.meta.glob<string>('../public/terrain/*.png', { query: '?inline', import: 'default' });
const alphaOf = async (i: number, part = '') => {
  const px = await decodePng(await files[`../public/terrain/${LEVEL_FILES[i]!.split('/').pop()!.replace('.tmj', '')}${part}.png`]!());
  return (x: number, y: number) => px.alpha(Math.round(x), Math.round(y));
};
const opaqueOf = async (i: number, part = '') => { const a = await alphaOf(i, part); return (x: number, y: number) => a(x, y) > 128; };
/** Roof pieces kept on all levels at commit 8fc93f9, before the picture was split: the cave heaps must still carry about as many. */
const ROOF_BEFORE = 73;

/** Where a fitted piece rests, by mount, is real rock (or, for a pool's open bottom edge, there is none to rest on). */
function restsOnRock(d: Decor, rock: (x: number, y: number) => boolean): boolean {
  const x = Math.round(d.x), y = Math.round(d.y);
  switch (d.mount) {
    case 'ceiling': return rock(x, y + 1);
    case 'wall': return rock(x + (d.dir ?? 1) * (d.kind === 'lava' ? 14 : 4), y + 2);
    case 'inside': return rock(x, y);
    case 'floor': case 'bed': return d.kind === 'devil' || d.kind === 'sand' || [-2, -1, 0, 1, 2].some(dx => rock(x + dx, y - 2))
      || (d.mount === 'bed' && ![...Array(60).keys()].some(k => rock(x, y - 30 + k)));
    default: return true; // pads (their own floor line), cave roofs (painted boulders), the water's surface
  }
}

describe('decor rests on real rock, never on back wall or painted overhang', () => {
  it('every piece of every mount on all levels (painted pool bases and drips are not rock); roof pieces on a cave heap', { timeout: 180000 }, async () => {
    const bad: string[] = [];
    let roofs = 0;
    for (const [i, l] of LEVELS.entries()) {
      const opaque = await opaqueOf(i), backA = await alphaOf(i, '-back'), back = (x: number, y: number) => backA(x, y) > 128, rock = realRock(l, opaque);
      for (const d of fitToRock(decorFor(l), rock, backA, e => halfWidth(art(e, 0, l.biome)))) {
        if (!restsOnRock(d, rock)) bad.push(`${l.name} ${d.kind}/${d.mount} ${Math.round(d.x)},${Math.round(d.y)}`);
        if (d.mount !== 'roof') continue;
        roofs++;
        // on the heap of its own cave, within the heap's height, with open air above it (not back wall behind the cave)
        const cave = l.caves.find(c => d.x > c.x && d.x < c.x + c.w && d.y <= c.floor && d.y >= c.floor - 170);
        if (!cave || !back(d.x, d.y - 1) || back(d.x, d.y - 8) || back(d.x, cave.floor - 175)) bad.push(`${l.name} roof ${d.kind} ${d.x},${d.y}`);
        // and none of it overhangs: the heap is under its whole width (a drift past a boulder's edge, pebbles over a round top)
        const r = halfWidth(art(d, 0, l.biome)) - 2;
        for (const dx of [-r, -r / 2, r / 2, r]) if (![-1, 0, 1, 2, 3, 4, 5].some(dy => back(d.x + dx, d.y - 2 + dy))) bad.push(`${l.name} roof ${d.kind} ${d.x},${d.y} overhangs at ${Math.round(dx)}`);
        // and what it stands on is a heap stone, not the top of a back wall: a stone's edge is hard, a back wall's fades in
        // (the painter's haze), and both are opaque past 128, so this looks at the first pixel of the ground in every column
        for (let dx = -r; dx <= r; dx += 4) {
          let y = d.y - 12;
          while (y < d.y + 6 && backA(d.x + dx, y) === 0) y++;
          const a = backA(d.x + dx, y); // 0: a crack between two stones under it (the overhang check above judges gaps)
          if (a > 0 && a < 250) bad.push(`${l.name} roof ${d.kind} ${d.x},${d.y} on a soft edge (back wall) at ${Math.round(dx)}: alpha ${a}`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(roofs).toBeGreaterThanOrEqual(ROOF_BEFORE - 5);
  });
  it('race courses (not fitted: baked in columns): every piece stands on, hangs from or sits in a solid rect, none on a back wall', () => {
    const bad: string[] = [];
    for (const l of RACES) {
      const on = (x: number, y: number) => l.solids.some(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
      const faceBeside = (x: number, y: number, n: number) => [...Array(2 * n + 1).keys()].some(k => on(x - n + k, y) !== on(x - n + k + 1, y));
      for (const d of decorFor(l)) {
        expect(d.mount, `${l.name} ${d.kind}: no cave heaps on a course`).not.toBe('roof');
        const ok = d.mount === 'floor' || d.mount === 'pad' ? on(d.x, d.y + 1) && !on(d.x, d.y - 2) : d.mount === 'ceiling' ? on(d.x, d.y - 1)
          : d.mount === 'wall' ? faceBeside(d.x, d.y, d.kind === 'lava' ? 28 : 8) : d.mount === 'inside' ? on(d.x, d.y) : true; // wall: an open face within reach (lava sits further in)
        if (!ok) bad.push(`${l.name} ${d.kind}/${d.mount} ${d.x},${d.y}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('realRock counts only opaque pixels inside a solid rect', () => {
    const rock = realRock({ width: 100, height: 100, solids: [{ x: 10, y: 50, w: 30, h: 20 }] }, () => true);
    expect([rock(20, 60), rock(20, 40), rock(5, 60), rock(20, 70)]).toEqual([true, false, false, false]);
  });
});

describe('the plains bones', () => {
  it('one skull, and the feet on the anchor (the picture\'s bottom row): no floating second skull, no loose bone under the feet', async () => {
    const src = Object.values(import.meta.glob<string>('../public/sprites/decor-bones.png', { query: '?inline', import: 'default', eager: true }))[0]!;
    const px = await decodePng(src), opaque = (x: number, y: number) => px.alpha(x, y) > 128;
    const rows = (y: number) => [...Array(px.w).keys()].filter(x => opaque(x, y));
    expect(rows(px.h - 1).length, 'something stands on the bottom row').toBeGreaterThan(0);
    expect(Math.max(...rows(px.h - 1)) - Math.min(...rows(px.h - 1)), 'feet, not a bone lying there').toBeLessThan(40);
    // above the back (the top 20 rows right of the middle) there is nothing: the only skull is on the neck
    let above = 0;
    for (let y = 0; y < 21; y++) for (let x = px.w >> 1; x < px.w; x++) above += +opaque(x, y);
    expect(above).toBe(0);
  });
});
