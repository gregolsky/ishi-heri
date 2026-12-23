import { describe, expect, it } from 'vitest';
import { levelFromTiled, type TiledMap } from '../src/level/tiled';

const map = (over: Partial<TiledMap> = {}): TiledMap => ({
  width: 96, height: 27, tilewidth: 20, tileheight: 20,
  properties: [{ name: 'name', value: 'Tiny' }, { name: 'fares', value: '1-2, 2-1:heavy' }, { name: 'beats', value: '0.1,0.4' }],
  layers: [
    { type: 'objectgroup', name: 'solid', objects: [{ id: 1, name: '', x: 0, y: 480, width: 1920, height: 60 }] },
    { type: 'objectgroup', name: 'caves', objects: [
      { id: 2, name: '1', x: 40, y: 380, width: 200, height: 100 },
      { id: 3, name: '2', x: 1600, y: 380, width: 200, height: 100 }] },
    { type: 'objectgroup', name: 'things', objects: [{ id: 4, name: 'start', x: 900, y: 420, width: 0, height: 0, point: true }] },
    { type: 'objectgroup', name: 'wind', objects: [{ id: 5, name: '', x: 500, y: 0, width: 100, height: 480, properties: [{ name: 'ay', type: 'float', value: -300 }] }] },
    { type: 'objectgroup', name: 'ptero', objects: [{ id: 6, name: '', x: 100, y: 100, width: 0, height: 0,
      polyline: [{ x: 0, y: 0 }, { x: 800, y: 50 }], properties: [{ name: 'speed', type: 'float', value: 250 }] }] },
  ],
  ...over,
});

describe('loading a Tiled map', () => {
  const lv = levelFromTiled(map(), 'tiny.tmj');
  it('a race course: laps, gates in order, both start spots, rest pads as caves, no fares; decor scenes', () => {
    const props = [{ name: 'name', value: 'Course' }, { name: 'laps', value: 2 }];
    const things = { type: 'objectgroup', name: 'things', objects: [
      { id: 7, name: 'start1', x: 100, y: 429, width: 0, height: 0, point: true }, { id: 8, name: 'start2', x: 100, y: 229, width: 0, height: 0, point: true }] };
    const gates = { type: 'objectgroup', name: 'gates', objects: [
      { id: 9, name: '2', x: 1200, y: 100, width: 40, height: 300 }, { id: 10, name: '1', x: 600, y: 120, width: 40, height: 280 }] };
    const scenes = { type: 'objectgroup', name: 'scenes', objects: [{ id: 11, name: 'campfire', x: 800, y: 480, width: 0, height: 0, point: true }] };
    const layers = [...map().layers.filter(l => l.name !== 'things'), things, gates, scenes];
    const r = levelFromTiled(map({ properties: props, layers }), 'course.tmj');
    expect(r.fares).toEqual([]);
    expect(r.caves).toHaveLength(2);
    expect(r.start).toEqual({ x: 100, y: 429 });
    expect(r.race).toEqual({ laps: 2, starts: [{ x: 100, y: 429 }, { x: 100, y: 229 }], gates: [{ x: 600, y: 120, w: 40, h: 280 }, { x: 1200, y: 100, w: 40, h: 300 }] });
    expect(r.scenes).toEqual([{ kind: 'campfire', x: 800, y: 480 }]);
    expect(lv.race).toBeUndefined();
    expect(lv.scenes).toBeUndefined();
  });
  it('a fare may say when its passenger comes out ("1-2@30"), and the map how many may wait at once', () => {
    const props = [{ name: 'name', value: 'Tiny' }, { name: 'fares', value: '1-2@4, 2-1:heavy@30.5' }, { name: 'maxWaiting', value: 3 }];
    const t = levelFromTiled(map({ properties: props }), 'tiny.tmj');
    expect(t.fares).toEqual([{ from: 1, to: 2, weight: 'normal', at: 4 }, { from: 2, to: 1, weight: 'heavy', at: 30.5 }]);
    expect(t.maxWaiting).toBe(3);
    expect(lv.maxWaiting).toBeUndefined();
  });
  it('reads rising water: riseTo (y), riseSpeed (px/s) and riseDelay (s, default 0) on a water rect', () => {
    const water = { type: 'objectgroup', name: 'water', objects: [
      { id: 7, name: '', x: 600, y: 400, width: 200, height: 80, properties: [{ name: 'riseTo', value: 100 }, { name: 'riseSpeed', value: 20 }, { name: 'riseDelay', value: 5 }] },
      { id: 8, name: '', x: 900, y: 400, width: 200, height: 80, properties: [{ name: 'riseTo', value: 300 }, { name: 'riseSpeed', value: 10 }] },
      { id: 9, name: '', x: 1200, y: 400, width: 200, height: 80 }] };
    const t = levelFromTiled(map({ layers: [...map().layers, water] }), 'tiny.tmj');
    expect(t.water).toEqual([{ x: 600, y: 400, w: 200, h: 80, rise: { to: 100, speed: 20, delay: 5 } },
      { x: 900, y: 400, w: 200, h: 80, rise: { to: 300, speed: 10, delay: 0 } }, { x: 1200, y: 400, w: 200, h: 80 }]);
  });
  it('reads size in pixels from tiles', () => expect([lv.width, lv.height]).toEqual([1920, 540]));
  it('reads rock rectangles', () => expect(lv.solids).toEqual([{ x: 0, y: 480, w: 1920, h: 60 }]));
  it('a cave rectangle is the landing pad: its bottom is the ledge top', () => expect(lv.caves[0]).toEqual({ n: 1, x: 40, w: 200, floor: 480 }));
  it('reads fares with weights, normal by default', () => expect(lv.fares).toEqual([{ from: 1, to: 2, weight: 'normal' }, { from: 2, to: 1, weight: 'heavy' }]));
  it('reads the pacing beats', () => expect(lv.beats).toEqual([0.1, 0.4]));
  it('reads wind with a missing push as zero', () => expect(lv.wind).toEqual([{ area: { x: 500, y: 0, w: 100, h: 480 }, ax: 0, ay: -300 }]));
  it('the pterodactyl path is in world coordinates', () => expect(lv.ptero).toEqual({ points: [{ x: 100, y: 100 }, { x: 900, y: 150 }], speed: 250 }));
  it('missing optional things are null', () => expect([lv.stone, lv.tree]).toEqual([null, null]));

  it('a map without a start says so', () => {
    const m = map(); m.layers = m.layers.filter(l => l.name !== 'things');
    expect(() => levelFromTiled(m, 'x.tmj')).toThrow('x.tmj: the things layer needs a point named "start"');
  });
  it('a badly written fare says which one', () => {
    expect(() => levelFromTiled(map({ properties: [{ name: 'fares', value: '1>2' }] }), 'x.tmj')).toThrow('fare "1>2"');
  });
  it('reads the biome, plains when missing; an unknown biome is refused', () => {
    expect(lv.biome).toBe('plains');
    expect(levelFromTiled(map({ properties: [{ name: 'fares', value: '1-2' }, { name: 'biome', value: 'winter' }] }), 'x.tmj').biome).toBe('winter');
    expect(() => levelFromTiled(map({ properties: [{ name: 'fares', value: '1-2' }, { name: 'biome', value: 'moon' }] }), 'x.tmj')).toThrow('"biome" must be one of');
  });
  it('an unknown weight is refused', () => {
    expect(() => levelFromTiled(map({ properties: [{ name: 'fares', value: '1-2:huge' }] }), 'x.tmj')).toThrow('weight must be');
  });
  it('a cave must be named with its number', () => {
    const m = map(); m.layers[1]!.objects![0]!.name = 'home';
    expect(() => levelFromTiled(m, 'x.tmj')).toThrow('must be named with its number');
  });
});
