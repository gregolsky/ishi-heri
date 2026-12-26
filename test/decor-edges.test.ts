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

describe('the cull', () => {
  it('never drops a running dino, an animal or a tall piece while any of it is on screen (races too)', async () => {
    const { extent, inView } = await import('../src/app/decorLayer');
    const { dinoAt, DINO_STEP } = await import('../src/app/decor');
    const { critterAt } = await import('../src/app/decorMotion');
    const clips = { look: 2.6, peck: 1.8, speed: DINO_STEP * 8 / 0.72 }, bad: string[] = [];
    for (const l of [...LEVELS, ...RACES]) for (const d of decorFor(l)) {
      const e = extent(d);
      if (d.kind === 'runner' || ['frog', 'lizard', 'beetle', 'crab', 'hare', 'bird'].includes(d.kind)) for (let t = 0; t < 40; t += 0.25) {
        const x = d.kind === 'runner' ? dinoAt(d, t, clips).x : critterAt(d.kind, d.left, d.right, t, d.x * 0.011 + (d.v ?? 0)).x;
        for (const edge of [-1, 1]) { const vx = edge < 0 ? x + 20 : x - 960 - 20; if (!inView(d, e, vx, vx + 960, d.y - 300, d.y + 240)) bad.push(`${l.name} ${d.kind} x ${Math.round(x)} t ${t}`); }
      }
      if (e.up < 100 && (d.kind === 'pine' || d.kind === 'basalt' || d.kind === 'deadtree')) bad.push(`${l.name} ${d.kind} too short a reach`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
});

describe('the lava tongue\'s glow', () => {
  it('fades out at its bottom: no straight cut (the glow\'s last 3 rows are faint; a falling drip is opaque, not glow)', async () => {
    const A = await import('../src/app/decorArt');
    for (let v = 0; v < 12; v++) for (let k = 0; k < A.LAVA_FRAMES; k++) {
      const p = A.lavaTongue(v, k), rowMax = (y: number) => Math.max(0, ...Array.from({ length: p.w }, (_, x) => p.px[y * p.w + x]! >>> 24).filter(a => a < 255));
      let last = p.h - 1;
      while (last > 0 && rowMax(last) === 0) last--;
      expect(Math.max(rowMax(last), rowMax(last - 1), rowMax(last - 2)), `v${v} k${k}`).toBeLessThan(40);
    }
  });
});

// A canvas that only remembers where things were drawn: drawImage and fillRect, in world px, inside any clip rect.
function recorder() {
  const boxes: [number, number, number, number][] = [];
  let clip: [number, number, number, number] | null = null, pending: [number, number, number, number] | null = null;
  const add = (x: number, y: number, w: number, h: number) => {
    let a = [x, y, x + w, y + h] as [number, number, number, number];
    if (clip) a = [Math.max(a[0], clip[0]), Math.max(a[1], clip[1]), Math.min(a[2], clip[2]), Math.min(a[3], clip[3])];
    if (a[2] > a[0] && a[3] > a[1]) boxes.push(a);
  };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => {
      if (k === 'drawImage') return (img: { width: number; height: number }, ...a: number[]) => a.length === 2 ? add(a[0]!, a[1]!, img.width, img.height) : a.length === 4 ? add(a[0]!, a[1]!, a[2]!, a[3]!) : add(a[4]!, a[5]!, a[6]!, a[7]!);
      if (k === 'fillRect') return (x: number, y: number, w: number, h: number) => add(x, y, w, h);
      if (k === 'rect') return (x: number, y: number, w: number, h: number) => { pending = [x, y, x + w, y + h]; };
      if (k === 'clip') return () => { clip = pending; };
      if (k === 'restore') return () => { clip = null; };
      return k in o ? o[k as string] : () => undefined;
    },
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
  return { g: g as unknown as CanvasRenderingContext2D, boxes };
}

describe('the cull covers what is drawn', () => {
  it('every kind on every level and course: all it draws, up, down and sideways, lies inside its extent', { timeout: 240000 }, async () => {
    const ctx = () => new Proxy({}, { get: () => () => undefined, set: () => true });
    Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: ctx }) }, ImageData: class { data: Uint8ClampedArray; constructor(w: number, h: number) { this.data = new Uint8ClampedArray(w * h * 4); } } });
    const { DecorLayer, extent } = await import('../src/app/decorLayer');
    const { files } = await import('../src/app/files');
    const { decodePng } = await import('./png');
    const pngs = import.meta.glob<string>('../public/sprites/decor-*.png', { query: '?inline', import: 'default', eager: true });
    const sizes = new Map<string, { width: number; height: number }>();
    for (const [f, src] of Object.entries(pngs)) { const p = await decodePng(src); sizes.set(f.replace('../public/sprites/', './sprites/'), { width: p.w, height: p.h }); }
    files.picture = ((url: string) => sizes.get(url) ?? null) as never;
    const manifest = Object.values(import.meta.glob('../public/sprites/manifest.json', { import: 'default', eager: true }))[0];
    const worst = new Map<string, string>();
    for (const l of [...LEVELS, ...RACES]) {
      const layer = new DecorLayer() as unknown as { use(ds: Decor[]): void; level: unknown; sprites: unknown; extents: Map<Decor, ReturnType<typeof extent>>; piece(g: CanvasRenderingContext2D, d: Decor, t: number, l: unknown): void };
      layer.level = l; layer.sprites = { m: manifest, sheets: Array(64).fill({}) };
      const ds = decorFor(l);
      layer.use(ds);
      for (const d of ds) {
        if (d.mount === 'surface' || d.kind === 'tumble') continue; // drawn wherever the water stands; tumbleweeds are culled on their own
        const e = layer.extents.get(d)!;
        for (const t of [0, 1.3, 3.7, 6.1, 9.4, 14.2, 21.8, 33.3, 47.9, 70.5, 91.1]) {
          const { g, boxes } = recorder();
          layer.piece(g, d, t, l);
          for (const [x0, y0, x1, y1] of boxes) {
            const over = Math.max(d.x - e.rx - x0, x1 - (d.x + e.rx), d.y - e.up - y0, y1 - (d.y + e.down));
            if (over > 0.5 && !worst.has(d.kind)) worst.set(d.kind, `${l.name} ${d.kind}/${d.mount} at ${d.x},${d.y} t=${t}: [${x0.toFixed(0)},${y0.toFixed(0)}..${x1.toFixed(0)},${y1.toFixed(0)}] outside ±${e.rx} up ${e.up} down ${e.down}`);
          }
        }
      }
    }
    expect([...worst.values()]).toEqual([]);
  });
});

describe('lava and rising water', () => {
  it('a lava tongue ends at the surface once the water reaches it (Sealed Grotto, water risen)', async () => {
    Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) }, ImageData: class { data: Uint8ClampedArray; constructor(w: number, h: number) { this.data = new Uint8ClampedArray(w * h * 4); } } });
    const { DecorLayer } = await import('../src/app/decorLayer');
    const { waterNow, riseEnd } = await import('../src/core/water');
    const l = LEVELS.find(l => l.name === 'Sealed Grotto')!, t = Math.max(...l.water.map(riseEnd)) + 1, water = waterNow(l, t);
    const layer = new DecorLayer() as unknown as { piece(g: CanvasRenderingContext2D, d: Decor, t: number, l: unknown): void };
    let reached = 0;
    for (const d of decorFor(l).filter(d => d.kind === 'lava')) {
      const sea = water.find(r => d.x > r.x - 20 && d.x < r.x + r.w + 20 && r.y < d.y + 100);
      if (!sea) continue;
      reached++;
      const { g, boxes } = recorder();
      layer.piece(g, d, t, l);
      for (const b of boxes) expect(b[3], `lava ${d.x},${d.y} under the surface ${sea.y}`).toBeLessThanOrEqual(sea.y);
    }
    expect(reached, 'some lava the risen water reaches').toBeGreaterThan(0);
  });
});
