import { beforeEach, describe, expect, it, vi } from 'vitest';

// The backdrop and the debug boxes need a browser: stand-ins that record what the layer asks of them.
vi.mock('../src/app/backdrop', () => ({ Backdrop: class { draw() { return true; } } }));
const { drawWorld } = vi.hoisted(() => ({ drawWorld: vi.fn() }));
vi.mock('../src/app/debugRender', () => ({ drawWorld }));

let failing = /^$/, loaded = true, size = { w: 100, h: 100 };
const requested: string[] = [];
Object.assign(globalThis, {
  // a download fails when its url matches `failing`, onerror a moment later as in a browser; `loaded` false: still on its way
  Image: class {
    naturalWidth = size.w; naturalHeight = size.h; onerror: (() => void) | null = null; private s = '';
    get complete() { return loaded; }
    get src() { return this.s; }
    set src(v: string) { this.s = v; requested.push(v); if (failing.test(v)) { this.naturalWidth = 0; queueMicrotask(() => this.onerror?.()); } }
  },
});
const { TerrainLayer } = await import('../src/app/terrain/terrainLayer');

// a 2D context: drawImage recorded, any other call a no-op
const ctx = () => { const drawImage = vi.fn(); return new Proxy({ canvas: { width: 960, height: 540 }, drawImage } as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : () => {}) }) as unknown as CanvasRenderingContext2D; };
const back = { getContext: () => ctx() } as unknown as HTMLCanvasElement;
const world = { level: { biome: 'plains', water: [], width: 1440 }, passengers: [], stone: null, t: 0 } as never;
const view = { x: 0, y: 0, w: 960, h: 540 } as never;
const draws = (g: CanvasRenderingContext2D) => (g.drawImage as ReturnType<typeof vi.fn>).mock.calls.map(c => (c[0] as { src: string }).src);
const frame = (t: InstanceType<typeof TerrainLayer>, g = ctx()) => { t.drawBelow(g, world, 'levels/01-a.tmj', view, 1 / 60, []); t.drawAbove(g, 'levels/01-a.tmj', view); return g; };

describe('terrain layer', () => {
  beforeEach(() => { failing = /^$/; loaded = true; drawWorld.mockClear(); });
  it('draws the baked terrain, then the grass fringe over the sprites', () => {
    const t = new TerrainLayer(back);
    expect(draws(frame(t))).toEqual(['./terrain/01-a.png', './terrain/01-a-fringe.png']);
    expect(t.mode).toBe('png');
    expect(drawWorld).not.toHaveBeenCalled();
  });
  it('shows only the backdrop while the PNG loads: no debug boxes, no fringe', () => {
    loaded = false;
    const t = new TerrainLayer(back);
    expect(draws(frame(t))).toEqual([]);
    expect(t.mode).toBe('png');
    expect(drawWorld).not.toHaveBeenCalled();
  });
  it('a PNG that cannot be loaded leaves the debug boxes, readable, until it loads on a later try', async () => {
    failing = /01-a\.png/;
    const t = new TerrainLayer(back);
    frame(t); await Promise.resolve();
    frame(t);
    expect(t.mode).toBe('debug');
    expect(drawWorld).toHaveBeenCalledTimes(1);
  });
});

describe('terrain images', () => {
  it('a failed download is tried again after a while, not given up for good', async () => {
    const { TerrainImages } = await import('../src/app/terrain/terrainImages');
    let now = 0;
    const im = new TerrainImages(() => now);
    failing = /x\.png$/;
    expect(im.ready('x.png')).toBe(false);
    await Promise.resolve();
    expect(im.missing('x.png')).toBe(true);
    failing = /^$/;
    now = 1000; expect(im.ready('x.png')).toBe(false); // too soon to ask again
    now = 20000; expect(im.ready('x.png')).toBe(true);
    expect(im.missing('x.png')).toBe(false);
  });
});

describe('a nearly empty image', () => {
  it('is cut into the runs of tiles that hold any pixel, however faint, up to its odd edges', async () => {
    const { usedRuns } = await import('../src/app/terrain/terrainImages');
    const w = 200, h = 70, px = new Uint8ClampedArray(w * h * 4), dot = (x: number, y: number) => { px[(y * w + x) * 4 + 3] = 1; };
    expect(usedRuns(px, w, h)).toEqual([]);
    dot(63, 0); dot(64, 31); dot(199, 69);
    expect(usedRuns(px, w, h)).toEqual([{ x: 0, y: 0, w: 128, h: 32 }, { x: 192, y: 64, w: 8, h: 6 }]);
  });
  it('draws only the runs under the view, each where it belongs', async () => {
    const { TerrainImages } = await import('../src/app/terrain/terrainImages');
    size = { w: 1000, h: 800 };
    const runs = vi.fn(() => [{ x: 0, y: 0, w: 64, h: 32 }, { x: 128, y: 96, w: 64, h: 32 }, { x: 896, y: 768, w: 64, h: 32 }]);
    const im = new TerrainImages(undefined, runs), g = ctx(), v = { x: 150, y: 100, w: 500, h: 300 };
    im.draw(g, 'f.png', v, undefined, true); im.draw(g, 'f.png', v, undefined, true);
    expect((g.drawImage as ReturnType<typeof vi.fn>).mock.calls.map(c => c.slice(1))).toEqual([[150, 100, 42, 28, 0, 0, 42, 28], [150, 100, 42, 28, 0, 0, 42, 28]]);
    expect(runs).toHaveBeenCalledTimes(1);
    size = { w: 100, h: 100 };
  });
});

describe('a level wider than one texture', () => {
  it('is baked as columns of at most 4096 px; narrower images stay one file', async () => {
    const { imageParts } = await import('../src/app/terrain/key');
    expect(imageParts('./terrain/race.png', 7680)).toEqual([{ url: './terrain/race-0.png', x: 0, w: 3840 }, { url: './terrain/race-1.png', x: 3840, w: 3840 }]);
    expect(imageParts('./terrain/race-fringe.png', 9000).map(p => [p.url, p.x, p.w])).toEqual([['./terrain/race-fringe-0.png', 0, 3000], ['./terrain/race-fringe-1.png', 3000, 3000], ['./terrain/race-fringe-2.png', 6000, 3000]]);
    expect(imageParts('./terrain/01-a.png', 4096)).toEqual([{ url: './terrain/01-a.png', x: 0, w: 4096 }]);
  });
  it('draws the columns under the view edge to edge, and has every column loaded, decoded and scanned from the first frame, so none hitches in flight', async () => {
    const { TerrainImages } = await import('../src/app/terrain/terrainImages');
    size = { w: 3840, h: 810 }; requested.length = 0;
    const runs = vi.fn(() => [{ x: 0, y: 0, w: 64, h: 32 }]), decoded = vi.fn((img: { src: string }) => Promise.resolve({ src: `bitmap of ${img.src}` }));
    vi.stubGlobal('createImageBitmap', decoded);
    const im = new TerrainImages(undefined, runs), at = (x: number) => ({ x, y: 100, w: 960, h: 540 });
    const g0 = ctx();
    expect(im.draw(g0, './terrain/race.png', at(0), 7680)).toBe(true);
    expect(requested).toEqual(['./terrain/race-0.png', './terrain/race-1.png']);
    im.draw(ctx(), './terrain/race-fringe.png', at(0), 7680, true);
    expect(runs).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    im.draw(ctx(), './terrain/race.png', at(0), 7680); expect(decoded).toHaveBeenCalledTimes(4); // once each
    const g = ctx();
    expect(im.draw(g, './terrain/race.png', at(3500), 7680)).toBe(true);
    const calls = (g.drawImage as ReturnType<typeof vi.fn>).mock.calls.map(c => [(c[0] as { src: string }).src, ...c.slice(1)]);
    expect(calls).toEqual([['bitmap of ./terrain/race-0.png', 3500, 100, 340, 540, 0, 0, 340, 540], ['bitmap of ./terrain/race-1.png', 0, 100, 620, 540, 340, 0, 620, 540]]);
    vi.unstubAllGlobals(); size = { w: 100, h: 100 };
  });
});

