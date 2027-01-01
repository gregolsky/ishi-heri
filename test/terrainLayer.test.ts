import { describe, expect, it, vi } from 'vitest';

// The backdrop needs a browser: a stand-in.
vi.mock('../src/app/backdrop', () => ({ BACKDROP: { high: 756 }, Backdrop: class { draw() { return true; } }, backdropFile: (b: string) => `./backgrounds/${b}.png` }));

let here = true, size = { w: 100, h: 100 };
const picture = (src: string) => (here ? { src, width: size.w, height: size.h } : null) as unknown as ImageBitmap | null;
const { files } = await import('../src/app/files');
vi.spyOn(files, 'picture').mockImplementation(picture);
const { TerrainLayer } = await import('../src/app/terrain/terrainLayer');

// a 2D context: drawImage recorded, any other call a no-op
const ctx = () => { const drawImage = vi.fn(); return new Proxy({ canvas: { width: 960, height: 540 }, drawImage } as Record<string | symbol, unknown>, { get: (o, k) => (k in o ? o[k] : () => {}) }) as unknown as CanvasRenderingContext2D; };
const back = { getContext: () => ctx() } as unknown as HTMLCanvasElement;
const world = { level: { biome: 'plains', water: [], width: 1440 }, passengers: [], stone: null, t: 0 } as never;
const view = { x: 0, y: 0, w: 960, h: 540 } as never;
const draws = (g: CanvasRenderingContext2D) => (g.drawImage as ReturnType<typeof vi.fn>).mock.calls.map(c => (c[0] as { src: string }).src);
const frame = (t: InstanceType<typeof TerrainLayer>, g = ctx()) => { t.drawBelow(g, world, 'levels/01-a.tmj', view, 1 / 60, []); t.drawAbove(g, 'levels/01-a.tmj', view); return g; };

const { WaterPainter } = await import('../src/app/terrain/water');
describe('terrain layer', () => {
  it('draws the back walls, the water under the sprites, the rock, then the water veil and the grass fringe over them; a course has no back', () => {
    const under = vi.spyOn(WaterPainter.prototype, 'drawUnder').mockImplementation(function (this: unknown, g: CanvasRenderingContext2D) { g.drawImage({ src: 'water under' } as never, 0, 0); });
    const veil = vi.spyOn(WaterPainter.prototype, 'draw').mockImplementation(function (this: unknown, g: CanvasRenderingContext2D) { g.drawImage({ src: 'water veil' } as never, 0, 0); });
    expect(draws(frame(new TerrainLayer(back)))).toEqual(['./terrain/01-a-back.png', 'water under', './terrain/01-a.png', 'water veil', './terrain/01-a-fringe.png']);
    const g = ctx(), t = new TerrainLayer(back); t.drawBelow(g, world, 'races/race-plains.tmj', view, 1 / 60, []); t.drawAbove(g, 'races/race-plains.tmj', view);
    expect(draws(g)).toEqual(['water under', './terrain/race-plains.png', 'water veil', './terrain/race-plains-fringe.png']);
    under.mockRestore(); veil.mockRestore();
  });
  it('in the caves the lanterns hang over the sprites and the water, under the fringe; elsewhere there are none', async () => {
    const { CaveLight } = await import('../src/app/terrain/caveLight'), log: string[] = [], note = (s: string) => () => { log.push(s); };
    const spies = [vi.spyOn(CaveLight.prototype, 'update').mockImplementation(() => {}), vi.spyOn(CaveLight.prototype, 'drawProps').mockImplementation(note('torches')), vi.spyOn(CaveLight.prototype, 'drawLanterns').mockImplementation(note('lanterns')),
      vi.spyOn(WaterPainter.prototype, 'drawUnder').mockImplementation(() => {}), vi.spyOn(WaterPainter.prototype, 'draw').mockImplementation(note('water'))];
    const go = (biome: string) => { log.length = 0; const g = ctx(), t = new TerrainLayer(back); (g.drawImage as ReturnType<typeof vi.fn>).mockImplementation((p: { src: string }) => log.push(p.src));
      t.drawBelow(g, { ...world as object, level: { biome, water: [], width: 1440 } } as never, 'levels/01-a.tmj', view, 1 / 60, []); log.length = 0; t.drawAbove(g, 'levels/01-a.tmj', view); return [...log]; };
    expect(go('caves')).toEqual(['water', 'lanterns', './terrain/01-a-fringe.png']);
    expect(go('plains')).toEqual(['water', './terrain/01-a-fringe.png']);
    for (const s of spies) s.mockRestore();
  });
  it('a level loads its back picture, a course none', async () => {
    const { levelFiles } = await import('../src/app/levelFiles'), { LEVELS, LEVEL_FILES } = await import('../src/level/levels'), { RACES, RACE_FILES } = await import('../src/level/races');
    expect(levelFiles(LEVELS[0]!, LEVEL_FILES[0]!)).toContain(`./terrain/${LEVEL_FILES[0]!.split('/').pop()!.replace('.tmj', '')}-back.png`);
    expect(levelFiles(RACES[0]!, RACE_FILES[0]!).filter(f => f.includes('-back'))).toEqual([]);
  });
  it('the title draws the back picture, the rock and the fringe of its level', async () => {
    const { TitleScene } = await import('../src/app/titleScene'), { T } = await import('./helpers'), { LEVELS, LEVEL_FILES } = await import('../src/level/levels');
    vi.stubGlobal('Image', class { decode() { return new Promise(() => {}); } }); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx() }) }); vi.stubGlobal('Path2D', class { rect() {} });
    const g = ctx(), name = LEVEL_FILES[0]!.split('/').pop()!.replace('.tmj', '');
    size = { w: 4000, h: 4000 };
    new TitleScene(LEVELS[0]!, T, LEVEL_FILES[0]).draw(g, { s: 'title', cursor: 1 }, 3, 1 / 60);
    expect(draws(g).filter(u => u?.startsWith('./terrain/'))).toEqual([`./terrain/${name}-back.png`, `./terrain/${name}.png`, `./terrain/${name}-fringe.png`]);
    vi.unstubAllGlobals(); size = { w: 100, h: 100 };
  });
});

describe('the water over rock in a pool', () => {
  // every body draw of the veil pass: [x0, x1, y0]
  const veilOver = (rise: boolean) => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx() }) }); vi.stubGlobal('Path2D', class { rect() {} });
    const calls: number[][] = [], g = new Proxy({ canvas: { width: 960, height: 700 } } as Record<string | symbol, unknown>, { get: (o, k) => k === 'drawImage' ? (...a: number[]) => { if (a.length === 9) calls.push([a[5]!, a[5]! + a[7]!, a[6]!]); } : k === 'fillRect' ? (x: number, y: number, w: number) => calls.push([x, x + w, y]) : k in o ? o[k] : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
    const level = { biome: 'plains', width: 800, height: 700, solids: [{ x: 300, y: 300, w: 100, h: 400 }], water: [{ x: 0, y: 450, w: 800, h: 200, ...(rise ? { rise: { to: 350, speed: 1, delay: 0 } } : {}) }] } as never, v = { x: 0, y: 0, w: 960, h: 700 } as never;
    const wp = new WaterPainter(), tops = [rise ? 380 : 450];
    wp.drawUnder(ctx(), level, v, tops); wp.draw(g, level, v, 1 / 60, tops);
    vi.unstubAllGlobals();
    return calls.filter(([a, b, y]) => a! < 360 && b! > 340 && y! >= tops[0]! + 2); // over the pillar's middle, under the surface
  };
  // the dark wet band where the surface meets rock: [x0, x1, y0, y1]
  const wetBand = (rise: boolean, top: number) => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx() }) }); vi.stubGlobal('Path2D', class { rect() {} });
    const out: number[][] = [], own: Record<string, unknown> = { canvas: { width: 960, height: 700 }, fillStyle: '' };
    const g = new Proxy(own, { get: (o, k) => k === 'fillRect' ? (x: number, y: number, w: number, h: number) => { if (String(own.fillStyle).startsWith('rgba(8,12,22')) out.push([x, x + w, y, y + h]); } : k in o ? o[k as string] : () => {}, set: (o, k, v) => { o[k as string] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const level = { biome: 'plains', width: 800, height: 700, solids: [{ x: 300, y: top - 3, w: 20, h: 400 }], water: [{ x: 0, y: 450, w: 800, h: 200, ...(rise ? { rise: { to: 350, speed: 1, delay: 0 } } : {}) }] } as never, v = { x: 0, y: 0, w: 960, h: 700 } as never;
    new WaterPainter().draw(g, level, v, 1 / 60, [top]);
    vi.unstubAllGlobals();
    return out;
  };
  it('the wet band lies on the rock\'s rect only (never in the air above a low rock or past a thin one), and not at rising water', () => {
    const band = wetBand(false, 450);
    expect(band.length).toBeGreaterThan(0);
    for (const [a, b, y0] of band) { expect(a).toBeGreaterThanOrEqual(300); expect(b).toBeLessThanOrEqual(320); expect(y0).toBeGreaterThanOrEqual(447); }
    expect(wetBand(true, 400)).toEqual([]);
  });
  it('still water: the veil stays off the rock (the bake tinted it), risen water: the rock gets its tint live', () => {
    expect(veilOver(false)).toEqual([]);
    expect(veilOver(true).length).toBeGreaterThan(0);
  });
});

describe('terrain images', () => {
  it('says when an image is not here', async () => {
    const { TerrainImages } = await import('../src/app/terrain/terrainImages');
    here = false; expect(new TerrainImages().draw(ctx(), 'x.png', view)).toBe(false); here = true;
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
    const one = picture('f.png')!, im = new TerrainImages({ picture: () => one }, runs), g = ctx(), v = { x: 150, y: 100, w: 500, h: 300 };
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
  it('draws the columns under the view edge to edge, and has every column scanned from the first frame, so none hitches in flight', async () => {
    const { TerrainImages } = await import('../src/app/terrain/terrainImages');
    size = { w: 3840, h: 810 };
    const pictures = new Map<string, ImageBitmap>(), runs = vi.fn(() => [{ x: 0, y: 0, w: 64, h: 32 }]), at = (x: number) => ({ x, y: 100, w: 960, h: 540 });
    const im = new TerrainImages({ picture: url => { if (!pictures.has(url)) pictures.set(url, picture(url)!); return pictures.get(url)!; } }, runs);
    im.draw(ctx(), './terrain/race-fringe.png', at(0), 7680, true); im.draw(ctx(), './terrain/race-fringe.png', at(0), 7680, true);
    expect(runs).toHaveBeenCalledTimes(2); // once each
    const g = ctx();
    expect(im.draw(g, './terrain/race.png', at(3500), 7680)).toBe(true);
    const calls = (g.drawImage as ReturnType<typeof vi.fn>).mock.calls.map(c => [(c[0] as { src: string }).src, ...c.slice(1)]);
    expect(calls).toEqual([['./terrain/race-0.png', 3500, 100, 340, 540, 0, 0, 340, 540], ['./terrain/race-1.png', 0, 100, 620, 540, 340, 0, 620, 540]]);
    size = { w: 100, h: 100 };
  });
});
