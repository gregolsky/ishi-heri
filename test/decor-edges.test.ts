import { describe, expect, it } from 'vitest';
import * as A from '../src/app/decorArt';
import { decorFor, type Decor } from '../src/app/decor';
import { art, IMAGES } from '../src/app/decorLayer';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { bushShape, edgeRun, sideRun } from './edges';


/** Every decor picture the game draws: kind, biome and variant as the levels and race courses place them. */
const pieces = (() => {
  const seen = new Map<string, { d: Decor; biome: (typeof LEVELS)[number]['biome'] }>();
  for (const l of [...LEVELS, ...RACES]) for (const d of decorFor(l)) {
    if (IMAGES[d.kind]) continue;
    const key = `${d.kind}:${d.v}:${l.biome}`;
    if (!seen.has(key)) seen.set(key, { d, biome: l.biome });
  }
  return [...seen.entries()];
})();

describe('decor pictures keep a ragged outline', () => {
  it('nothing is cut straight at its canvas side or top (a "rectangular" bush)', () => {
    const cut = pieces.flatMap(([key, { d, biome }]) => { const p = art(d, 0, biome); return p && edgeRun(p) >= 5 ? [`${key} run ${edgeRun(p)}`] : []; });
    expect(cut).toEqual([]);
  });
  it('a lean in the breeze loses no pixels off the canvas edge', () => {
    for (const [key, { d, biome }] of pieces) {
      const p = art(d, 0, biome);
      if (!p) continue;
      const n = (q: A.Pix) => q.px.reduce((a, c) => a + (c ? 1 : 0), 0);
      for (const lean of [-4, 4]) expect(n(A.shear(p, y => lean * (1 - y / p.h))), key).toBe(n(p));
    }
  });
  it('bushes and hanging moss have no straight side or top anywhere in their outline (a boxy bush), not only at the canvas edge', () => {
    const boxy = pieces.flatMap(([key, { d, biome }]) => { const p = ['bush', 'jbush', 'frostbush', 'moss', 'rime'].includes(d.kind) ? art(d, 0, biome) : null; return p && sideRun(p) > 6 ? [`${key} run ${sideRun(p)}`] : []; });
    expect(boxy).toEqual([]);
  });
  it('bushes are low, broad, lumpy mounds: 1.4-2.2 times as wide as tall, a crown spanning a third of the width (no haystack peak)', () => {
    const bad = pieces.flatMap(([key, { d, biome }]) => {
      if (!['bush', 'jbush', 'frostbush'].includes(d.kind)) return [];
      const { w, h, crown } = bushShape(art(d, 0, biome)!);
      return w / h >= 1.4 && w / h <= 2.2 && crown >= w / 3 ? [] : [`${key} ${w}x${h} crown ${crown}`];
    });
    expect(bad).toEqual([]);
    const sizes = new Set(pieces.filter(([, { d }]) => d.kind === 'bush').map(([, { d, biome }]) => { const s = bushShape(art(d, 0, biome)!); return `${s.w}x${s.h}`; }));
    expect(sizes.size, 'seeds give different bushes').toBeGreaterThanOrEqual(4);
  });
  it('the shape check catches a haystack', () => {
    const p: A.Pix = { w: 30, h: 30, ax: 15, ay: 29, px: new Uint32Array(900) };
    for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) if (Math.abs(x - 15) < y / 2 + 1) p.px[y * 30 + x] = 0xff00ff00;
    const { w, h, crown } = bushShape(p);
    expect(w / h >= 1.4 && crown >= w / 3).toBe(false);
  });
  it('the outline check catches a dome with straight sides', () => {
    const p: A.Pix = { w: 20, h: 14, ax: 10, ay: 13, px: new Uint32Array(280) };
    for (let y = 0; y < 14; y++) for (let x = 0; x < 20; x++) if (x > 2 && x < 17 && (y > 5 || Math.hypot(x - 9.5, y - 6) < 7)) p.px[y * 20 + x] = 0xff00ff00;
    expect(sideRun(p)).toBeGreaterThan(6);
  });
  it('the check catches a shape that fills its box', () => {
    const box: A.Pix = { w: 10, h: 10, ax: 5, ay: 9, px: new Uint32Array(100).fill(0xff00ff00) };
    expect(edgeRun(box)).toBeGreaterThanOrEqual(4);
  });
});
