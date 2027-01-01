import type { Point, Rect } from '../core/geom';
import { WEATHER_KINDS, type WeatherKind, type WeatherSpec } from '../core/weather';
import { BIOMES, type Biome, type Cave, type Course, type Fare, type Level, type Mark, type PteroPath, type Spider, type Torch, type Weight, type Wind } from '../core/level';

/** The parts of a Tiled JSON map (.tmj) we read. Tiled writes more; the rest is ignored. */
interface TiledProperty { name: string; type?: string; value: string | number | boolean }
interface TiledObject {
  id: number; name: string; x: number; y: number; width: number; height: number;
  point?: boolean; polyline?: Point[]; properties?: TiledProperty[];
}
interface TiledLayer { type: string; name: string; objects?: TiledObject[] }
export interface TiledMap {
  width: number; height: number; tilewidth: number; tileheight: number;
  layers: TiledLayer[]; properties?: TiledProperty[];
}

const WEIGHTS: readonly Weight[] = ['light', 'normal', 'heavy'];

const prop = (props: TiledProperty[] | undefined, name: string) => props?.find(p => p.name === name)?.value;

/** Reads a map's object layers into a Level. Throws a message naming the map and what is wrong. */
export function levelFromTiled(map: TiledMap, file: string): Level {
  const fail = (msg: string): never => { throw new Error(`${file}: ${msg}`); };
  const layer = (name: string) => map.layers.find(l => l.type === 'objectgroup' && l.name === name)?.objects ?? [];
  const rect = (o: TiledObject): Rect => ({ x: o.x, y: o.y, w: o.width, h: o.height });
  const num = (o: TiledObject, name: string, fallback?: number): number => {
    const v = prop(o.properties, name) ?? fallback;
    return typeof v === 'number' ? v : fail(`object ${o.id} (${o.name || 'unnamed'}) needs a number property "${name}"`);
  };
  const thing = (name: string): Point | null => {
    const o = layer('things').find(t => t.name === name);
    return o ? { x: o.x, y: o.y } : null;
  };

  // the caves' pictures (only the look, never the rules): torches (bool "lit") and the big landmarks, points in things
  const torches: Torch[] = layer('things').filter(o => o.name === 'torch').map(o => ({ x: Math.round(o.x), y: Math.round(o.y), lit: prop(o.properties, 'lit') === true }));
  const marks: Mark[] = layer('things').filter(o => o.name === 'crystal' || o.name === 'mushroom').map(o => ({ kind: o.name as Mark['kind'], x: Math.round(o.x), y: Math.round(o.y) }));

  // spiders: a point in things where the thread meets the rock, with the slide's ends (`high`, `low`: the thread's end), `speed` and `phase`
  const spiders: Spider[] = layer('things').filter(o => o.name === 'spider')
    .map(o => ({ x: o.x, top: o.y, high: num(o, 'high'), low: num(o, 'low'), speed: num(o, 'speed'), phase: num(o, 'phase', 0) }));

  const caves: Cave[] = layer('caves').map(o => {
    const n = Number(o.name);
    if (!Number.isInteger(n) || n < 1) fail(`cave object ${o.id} must be named with its number, got "${o.name}"`);
    return { n, x: o.x, w: o.width, floor: o.y + o.height };
  });

  // a race course (docs/RACE.md) has laps, gates and two start spots instead of fares
  const laps = prop(map.properties, 'laps');
  const startAt = (name: string) => thing(name) ?? fail(`a race needs points "start1" and "start2" in things`);
  const race: Course | undefined = laps === undefined ? undefined : {
    laps: Number(laps),
    gates: layer('gates').map(o => ({ n: Number(o.name), r: rect(o) })).sort((a, b) => a.n - b.n).map(g => g.r),
    starts: [startAt('start1'), startAt('start2')],
  };
  const scenes = layer('scenes').map(o => ({ kind: o.name, x: o.x, y: o.y }));
  const fareText = race ? '' : String(prop(map.properties, 'fares') ?? fail('map property "fares" is missing (like "1-2,2-3:heavy,3-1@40")'));
  const fares: Fare[] = fareText.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const m = /^(\d+)-(\d+)(?::(\w+))?(?:@(\d+(?:\.\d+)?))?$/.exec(s);
    if (!m) return fail(`fare "${s}" should look like "1-2", "1-2:heavy" or "1-2@30" (out of the cave at 30 s)`);
    const weight = (m[3] ?? 'normal') as Weight;
    if (!WEIGHTS.includes(weight)) fail(`fare "${s}": weight must be ${WEIGHTS.join(', ')}`);
    return { from: Number(m[1]), to: Number(m[2]), weight, ...(m[4] ? { at: Number(m[4]) } : {}) };
  });
  const biome = String(prop(map.properties, 'biome') ?? 'plains') as Biome;
  if (!BIOMES.includes(biome)) fail(`map property "biome" must be one of ${BIOMES.join(', ')}, got "${biome}"`);
  const beats = String(prop(map.properties, 'beats') ?? '').split(',').filter(Boolean).map(Number);

  const kind = prop(map.properties, 'weather');
  if (kind !== undefined && !WEATHER_KINDS.includes(kind as WeatherKind)) fail(`map property "weather" must be one of ${WEATHER_KINDS.join(', ')}, got "${kind}"`);
  const weather: WeatherSpec | undefined = kind === undefined ? undefined : Object.fromEntries([['kind', kind],
    ...(['start', 'spell', 'calm', 'strength'] as const).map(k => [k, prop(map.properties, `weather${k[0]!.toUpperCase()}${k.slice(1)}`)])
      .filter(([, v]) => v !== undefined).map(([k, v]) => [k, Number(v)])]) as WeatherSpec;
  const wind: Wind[] = layer('wind').map(o => ({ area: rect(o), ax: num(o, 'ax', 0), ay: num(o, 'ay', 0) }));
  const line = layer('ptero')[0];
  const ptero: PteroPath | null = line
    ? { points: (line.polyline ?? fail('the ptero layer needs a polyline')).map(p => ({ x: line.x + p.x, y: line.y + p.y })), speed: num(line, 'speed') }
    : null;

  return {
    name: String(prop(map.properties, 'name') ?? file),
    biome,
    width: map.width * map.tilewidth,
    height: map.height * map.tileheight,
    solids: layer('solid').map(rect),
    caves,
    water: layer('water').map(o => prop(o.properties, 'riseTo') === undefined ? rect(o)
      : { ...rect(o), rise: { to: num(o, 'riseTo'), speed: num(o, 'riseSpeed'), delay: num(o, 'riseDelay', 0) } }),
    wind,
    start: race?.starts[0] ?? thing('start') ?? fail('the things layer needs a point named "start"'),
    stone: thing('stone'),
    tree: thing('tree'),
    ptero,
    fares,
    ...(prop(map.properties, 'maxWaiting') !== undefined ? { maxWaiting: Number(prop(map.properties, 'maxWaiting')) } : {}),
    ...(prop(map.properties, 'treeUnderRock') ? { treeUnderRock: true } : {}),
    ...(prop(map.properties, 'mayLose') !== undefined ? { mayLose: Number(prop(map.properties, 'mayLose')) } : {}),
    ...(weather ? { weather } : {}),
    beats,
    ...(race ? { race } : {}),
    ...(scenes.length ? { scenes } : {}),
    ...(spiders.length ? { spiders } : {}),
    ...(torches.length ? { torches } : {}),
    ...(marks.length ? { marks } : {}),
  };
}
