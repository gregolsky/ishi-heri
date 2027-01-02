// Writes the 42 levels (v2, docs/LEVELS-v2.md) as Tiled maps. Run: node tools/make-levels.ts <out dir> [--force] [names...]
// After this, the .tmj files are the source: edit them in Tiled. Without --force an existing file is never overwritten.
// Water follows docs/WATER.md: basins with stepped beds (surface rect first, deeper nested rects after), shores of rock masses.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const TILE = 20;
type R = [number, number, number, number];
type Fare = string; // "1-2", "1-2:heavy", "1-2@15" (at: seconds after the start)

class L {
  rocks: R[] = []; caves: { n: number; x: number; floor: number; w: number }[] = []; water: R[] = []; rises = new Map<number, [number, number, number]>();
  wind: { r: R; ax: number; ay: number }[] = []; things: Record<string, [number, number]> = {};
  ptero: { pts: [number, number][]; speed: number } | null = null; fareList: Fare[] = []; beatList: number[] = [];
  extra: Record<string, number | string> = {};
  /** Cave biome: torches [x, y, lit] on ground or wall, and landmarks (big crystals, giant mushrooms) [kind, x, y], drawn only. */
  torches: [number, number, boolean][] = []; marks: [string, number, number][] = [];
  /** Spiders (src/core/spider.ts): [x, top, high, low, speed, phase]: hung from the rock at (x, top), sliding between high and low. */
  spiders: [number, number, number, number, number, number][] = [];
  W: number; H: number; file: string; name: string; biome: string;
  constructor(file: string, name: string, biome: string, w: number, h: number, idea: string) { this.file = file; this.name = name; this.biome = biome; this.W = w; this.H = h; this.extra.water = idea; }
  rock(x: number, y: number, w: number, h: number) { if (w > 0 && h > 0) this.rocks.push([x, y, w, h]); return this; }
  /** A rock mass from `top` down to the map bottom. */
  mass(x: number, w: number, top: number) { return this.rock(x, top, w, this.H - top); }
  /** Masses side by side, each [width, top], from x: terraces, stepped cliffs, ridges. */
  steps(x: number, ...cols: [number, number][]) { for (const [w, top] of cols) { this.mass(x, w, top); x += w; } return this; }
  /**
   * A rock mass joined to a side wall, its face drawn by bands [yTop, depth] going down (depth from the wall; 0 ends it):
   * cliffs, overhangs, sea caves, stepped faces. The last band runs to the map bottom.
   */
  cliff(side: 'L' | 'R', ...bands: [number, number][]) {
    bands.forEach(([y, d], i) => {
      const y1 = bands[i + 1]?.[0] ?? this.H;
      if (d > 0) this.rock(side === 'L' ? 0 : this.W - d, y, d, y1 - y);
    });
    return this;
  }
  /** A tapered stalactite (or icicle) hanging from y0: full width for half its length, then half, then a quarter. */
  hang(x: number, w: number, len: number, y0 = 0) {
    const a = Math.round(len / 40) * 20, b = Math.round(len / 80) * 20;
    this.rock(x, y0, w, a).rock(x + w / 4, y0 + a, w / 2, b);
    return this.rock(x + w / 2 - 10, y0 + a + b, 20, len - a - b);
  }
  /** A cave's landing pad on rock that is already there. */
  cave(n: number, x: number, floor: number, w = 400) { this.caves.push({ n, x, floor, w }); return this; }
  /**
   * A ledge out of a wall with a stepped corbel under it (not a floating slab): `side` L grows right from wallX, R grows left.
   * The pad leaves 20 px of ledge each side; n = 0 for no cave.
   */
  corbel(n: number, side: 'L' | 'R', wallX: number, top: number, w: number, rows = 3, cut = 80) {
    for (let i = 0; i < rows; i++) {
      const rw = w - i * cut;
      if (rw <= 0) break;
      this.rock(side === 'L' ? wallX : wallX - rw, top + i * 40, rw, 40);
    }
    const x0 = side === 'L' ? wallX : wallX - w;
    return n ? this.cave(n, x0 + 20, top, w - 40) : this;
  }
  /**
   * A water body: one surface at `surface`, rects [x0, x1, depth] widest first (the game takes the first rect over a
   * swimmer as their body), and a rock bed under every step down to the map bottom.
   */
  basin(surface: number, ...beds: [number, number, number][]) { return this.pool(surface, this.H, ...beds); }
  /** A basin whose bed rock ends at `bottom` (a pool held up on a terrace or ledge). */
  pool(surface: number, bottom: number, ...beds: [number, number, number][]) {
    for (const [x0, x1, d] of beds) this.water.push([x0, surface, x1 - x0, d]);
    const xs = [...new Set(beds.flatMap(([a, b]) => [a, b]))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i]!, b = xs[i + 1]!, d = Math.max(0, ...beds.filter(([p, q]) => p <= a && q >= b).map(r => r[2]));
      if (d) this.rock(a, surface + d, b - a, bottom - surface - d);
    }
    return this;
  }
  /** The last water rect added rises: its surface climbs to `to` at `speed` px/s after `delay` s (game: riseTo/riseSpeed/riseDelay). */
  rise(to: number, speed: number, delay: number) { this.rises.set(this.water.length - 1, [to, speed, delay]); return this; }
  blow(x: number, y: number, w: number, h: number, ax: number, ay: number) { this.wind.push({ r: [x, y, w, h], ax, ay }); return this; }
  start(x: number, floor: number) { this.things.start = [x, floor - 51]; return this; }
  stone(x: number, floor: number) { this.things.stone = [x, floor]; return this; }
  tree(x: number, floor: number) { this.things.tree = [x, floor]; return this; }
  bird(speed: number, ...pts: [number, number][]) { this.ptero = { pts, speed }; return this; }
  fares(f: Fare[], beats: number[]) { this.fareList = f; this.beatList = beats; return this; }
  prop(name: string, v: number | string) { this.extra[name] = v; return this; }
  torch(x: number, y: number, lit: boolean) { this.torches.push([x, y, lit]); return this; }
  mark(kind: 'crystal' | 'mushroom', x: number, y: number) { this.marks.push([kind, x, y]); return this; }
  spider(x: number, top: number, high: number, low: number, speed: number, phase = 0) { this.spiders.push([x, top, high, low, speed, phase]); return this; }
  /** Weather in spells (src/core/weather.ts): the kind, its first warning (s) and strength (1 full, less for light weather). */
  weather(kind: string, start = 20, strength = 1) { this.extra.weather = kind; this.extra.weatherStart = start; if (strength !== 1) this.extra.weatherStrength = strength; return this; }
  toTiled() {
    let id = 1;
    const obj = (name: string, x: number, y: number, w = 0, h = 0, extra: object = {}) =>
      ({ id: id++, name, type: '', x, y, width: w, height: h, rotation: 0, visible: true, ...extra });
    const layer = (lid: number, name: string, objects: object[]) =>
      ({ id: lid, name, type: 'objectgroup', draworder: 'topdown', objects, opacity: 1, visible: true, x: 0, y: 0 });
    const f = (name: string, value: number) => ({ name, type: 'float', value });
    const layers = [
      layer(1, 'solid', this.rocks.map(([x, y, w, h]) => obj('', x, y, w, h))),
      layer(2, 'water', this.water.map(([x, y, w, h], i) => { const k = this.rises.get(i);
        return obj('', x, y, w, h, k ? { properties: [f('riseTo', k[0]), f('riseSpeed', k[1]), f('riseDelay', k[2])] } : {}); })),
      layer(3, 'wind', this.wind.map(({ r: [x, y, w, h], ax, ay }) => obj('', x, y, w, h, { properties: [f('ax', ax), f('ay', ay)] }))),
      layer(4, 'caves', this.caves.map(c => obj(String(c.n), c.x, c.floor - 100, c.w, 100))),
      layer(5, 'things', [...Object.entries(this.things).map(([n, [x, y]]) => obj(n, x, y, 0, 0, { point: true })),
        ...this.torches.map(([x, y, lit]) => obj('torch', x, y, 0, 0, { point: true, properties: [{ name: 'lit', type: 'bool', value: lit }] })),
        ...this.marks.map(([kind, x, y]) => obj(kind, x, y, 0, 0, { point: true })),
        ...this.spiders.map(([x, y, high, low, speed, phase]) => obj('spider', x, y, 0, 0, { point: true, properties: [f('high', high), f('low', low), f('speed', speed), f('phase', phase)] }))]),
      layer(6, 'ptero', this.ptero ? [obj('', 0, 0, 0, 0, { polyline: this.ptero.pts.map(([x, y]) => ({ x, y })), properties: [f('speed', this.ptero.speed)] })] : []),
    ];
    const s = (name: string, value: string) => ({ name, type: 'string', value });
    return {
      type: 'map', version: '1.10', tiledversion: '1.11.0', orientation: 'orthogonal', renderorder: 'right-down', infinite: false,
      width: this.W / TILE, height: this.H / TILE, tilewidth: TILE, tileheight: TILE, compressionlevel: -1,
      nextlayerid: 7, nextobjectid: id, tilesets: [], layers,
      properties: [s('name', this.name), s('biome', this.biome), s('fares', this.fareList.join(',')), s('beats', this.beatList.join(',')),
        ...Object.entries(this.extra).map(([k, v]) => (typeof v === 'number' ? { name: k, type: Number.isInteger(v) ? 'int' : 'float', value: v } : s(k, v)))],
    };
  }
}

// ---------------------------------------------------------------- plains: flight, pads, water, one thing at a time
const levels: L[] = [];
const add = (l: L) => (levels.push(l), l);

// 1 dry on purpose: a terraced hill, flight only
add(new L('01-first-flight', 'First Flight', 'plains', 1280, 1280, 'none on purpose: a dry terraced hill, flight only'))
  .mass(0, 1280, 1200).steps(480, [80, 1160])
  .cliff('R', [700, 440], [760, 460], [860, 520], [960, 600], [1060, 680])
  .cliff('L', [340, 520], [380, 440], [420, 340], [460, 260], [520, 180], [600, 120], [680, 0])
  .cave(1, 40, 1200, 400).cave(2, 860, 700, 400).cave(3, 20, 340, 480).start(200, 1200).prop('mayLose', 1)
  .fares(['1-2:light', '2-3:light', '3-1:light@20', '1-2'], [0.1, 0.2, 0.2, 0.3]);

// 2 a pond in a hollow on the hilltop between its rims: the first float, on the far side of the pads
add(new L('02-step-up', 'Step Up', 'plains', 1440, 1440, 'a hilltop pond in a hollow: the first float, nobody at risk'))
  .steps(0, [520, 1300], [80, 1200], [60, 1100], [40, 980])
  .basin(1020, [700, 1040, 120], [740, 980, 160], [800, 900, 220]).steps(1040, [400, 1000])
  .corbel(3, 'L', 0, 640, 520)
  .cliff('R', [320, 520], [360, 440], [400, 340], [440, 220], [480, 0])
  .cave(1, 40, 1300, 400).cave(2, 1060, 1000, 360).cave(4, 940, 320, 480).start(200, 1300).prop('mayLose', 1)
  .fares(['1-2', '3-4@8', '2-3', '4-1@30', '1-4'], [0.1, 0.3, 0.3, 0.4, 0.3]);

// 3 a lake running off the right edge under an exposed headland: the first rescue; a sea cave under the right cliff
add(new L('03-first-splash', 'First Splash', 'plains', 1440, 1440, 'a lake running off the right edge under an exposed headland: the first rescue'))
  .cliff('L', [1000, 760], [1140, 800], [1260, 840])
  .basin(1180, [800, 1440, 120], [840, 1440, 180], [960, 1300, 240])
  .rock(1100, 1150, 60, 210).rock(1340, 1160, 100, 140)
  .cliff('R', [640, 380], [760, 300], [860, 220], [960, 140], [1040, 0])
  .cliff('L', [560, 520], [600, 440], [640, 360], [680, 260], [720, 160], [780, 0])
  .corbel(4, 'R', 1440, 240, 520)
  .cave(1, 340, 1000, 400).cave(2, 1070, 640, 360).cave(3, 20, 560, 480).start(420, 1000).prop('mayLose', 1)
  .fares(['1-2', '2-3', '3-1@16', '4-1@24', '1-4'], [0.1, 0.3, 0.4, 0.3, 0.4]);

// 4 a flooded passage under a stalactite roof, open to the sky by a shaft on the right
add(new L('04-stalactites', 'Stalactites', 'plains', 1440, 1600, 'a flooded passage under a stalactite roof, open to the sky by a shaft'))
  .steps(0, [440, 1380]).basin(1420, [440, 1040, 120], [500, 760, 180], [880, 1000, 160]).rock(780, 1390, 80, 150).steps(1040, [400, 1380])
  .cliff('L', [700, 960], [800, 900], [840, 0])
  .hang(240, 100, 220, 840).hang(620, 120, 260, 840).hang(900, 60, 120, 840)
  .cliff('R', [380, 520], [420, 440], [460, 360], [500, 260], [540, 0])
  .cave(1, 20, 1380, 400).cave(2, 1060, 1380, 360).cave(3, 120, 700, 400).cave(4, 940, 380, 480).start(200, 1380)
  .fares(['1-3', '2-4@6', '3-2', '4-1@28', '1-4'], [0.2, 0.4, 0.3, 0.5, 0.4]);

// 5 tiered pools held on terraces by rock lips, fed from above, over a low lake: rest stops on a long climb
add(new L('05-long-haul', 'Long Haul', 'plains', 1280, 2240, 'tiered pools held on terraces by rock lips: rest stops on a long climb'))
  .steps(0, [560, 2120]).basin(2140, [560, 1280, 100])
  .cliff('R', [1500, 440], [1720, 780], [1760, 700], [1800, 560], [1840, 0])
  .rock(460, 1520, 40, 200).pool(1560, 1720, [500, 840, 120])
  .cliff('L', [900, 440], [1120, 700], [1160, 520], [1200, 0])
  .rock(780, 920, 40, 200).pool(960, 1120, [440, 780, 120])
  .corbel(4, 'R', 1280, 360, 520, 4)
  .cave(1, 40, 2120, 400).cave(2, 860, 1500, 400).cave(3, 20, 900, 400).start(200, 2120)
  .fares(['1-4', '3-2@10', '4-1', '2-3@40', '1-4'], [0.2, 0.4, 0.5, 0.3, 0.5]);

// 6 a crater pool with terraced beds at the updraft's foot: fall short, float, ride the lift up
add(new L('06-the-updraft', 'The Updraft', 'plains', 1600, 1600, 'a crater pool with terraced beds at the foot of the updraft'))
  .steps(0, [440, 1480], [80, 1400]).basin(1440, [520, 1140, 100], [580, 1080, 140], [700, 960, 160]).rock(1000, 1410, 60, 130)
  .steps(1140, [60, 1380], [400, 1480])
  .cliff('R', [320, 500], [360, 440], [420, 360], [480, 280], [560, 0])
  .corbel(4, 'L', 0, 1100, 520)
  .blow(760, 240, 280, 1020, 0, -650)
  .cave(1, 20, 1480, 400).cave(2, 1220, 1480, 360).cave(3, 1120, 320, 460).start(200, 1480)
  .fares(['1-2', '2-3', '3-4@12', '4-1', '1-3@44'], [0.1, 0.3, 0.5, 0.3, 0.4]);

// 06b weather: a thunderstorm over a lone hill; lightning finds the hilltop pad, the low pad sits under an overhang
add(new L('06b-thunderhead', 'Thunderhead', 'plains', 1760, 1760, 'a pond in the lee of the lightning hill, under the right ledge'))
  .steps(0, [520, 1400]).corbel(4, 'L', 0, 1040, 400, 2)
  .steps(520, [80, 1300], [80, 1100], [400, 700], [80, 1100], [80, 1300])
  .basin(1420, [1240, 1760, 180]).rock(1300, 1390, 40, 370)
  .corbel(3, 'L', 1160, 1100, 400)
  .cave(1, 60, 1400, 360).cave(2, 700, 700, 360).start(200, 1400)
  .weather('storm', 15)
  .fares(['1-4', '4-2', '2-3@30', '3-1', '1-2@60', '2-4'], [0.2, 0.4, 0.5, 0.4, 0.5, 0.5]);

// ---------------------------------------------------------------- jungle: vertical, tight, the tree
// 7 the stone and the tree on a ledge; a river along the floor under an exposed root ledge
add(new L('07-stone-and-tree', 'The Stone and the Tree', 'jungle', 1440, 2000, 'a jungle river along the floor, under a root ledge that juts over it'))
  .steps(0, [520, 1760]).basin(1800, [520, 1440, 140], [600, 1320, 200]).rock(1000, 1770, 60, 170)
  .corbel(0, 'L', 0, 1400, 700).cave(3, 320, 1400, 380)
  .cliff('R', [1300, 480], [1340, 420], [1400, 340], [1460, 260], [1520, 0])
  .cliff('R', [700, 600], [740, 520], [780, 420], [820, 0]).hang(1000, 60, 120, 820)
  .corbel(5, 'R', 1440, 300, 520)
  .tree(200, 1400).stone(40, 1400)
  .cave(1, 40, 1760, 400).cave(2, 980, 1300, 400).cave(4, 860, 700, 400).start(200, 1760)
  .fares(['1-4', '4-2', '2-3@20', '3-5', '5-1@50'], [0.1, 0.3, 0.4, 0.5, 0.4]);

// 8 a cenote: a deep sinkhole pool in the rock mass halfway up, the rest stop for heavy climbs
add(new L('08-heavy-load', 'Heavy Load', 'jungle', 1280, 2160, 'a cenote: a deep sinkhole pool in the rock halfway up, the rest stop for heavy climbs'))
  .mass(0, 420, 1000).basin(1060, [420, 760, 200], [480, 700, 300]).steps(760, [60, 980])
  .cliff('L', [1400, 860], [1440, 840], [1800, 860], [1840, 820])
  .rock(1220, 2040, 60, 120).steps(820, [460, 2040])
  .corbel(2, 'R', 1280, 640, 520).hang(1100, 60, 100, 760)
  .corbel(4, 'R', 1280, 260, 520).corbel(0, 'L', 0, 500, 400, 2).tree(300, 500).stone(40, 500)
  .cave(1, 860, 2040, 380).cave(3, 20, 1000, 380).start(1000, 2040)
  .fares(['1-3', '3-4:heavy@8', '4-1', '2-3:heavy@30', '3-2', '1-4:heavy'], [0.2, 0.5, 0.3, 0.6, 0.4, 0.6]);

// 9 a flooded shaft floor (rises slowly once the mechanic lands): pads on alternating walls of a narrow chimney
add(new L('09-the-chimney', 'The Chimney', 'jungle', 960, 3240, 'the shaft floor is a pool that slowly rises to the lowest ledge: float higher, rest closer'))
  .basin(3060, [0, 960, 180]).rise(2960, 2, 30)
  .corbel(1, 'L', 0, 2860, 440).corbel(2, 'R', 960, 2440, 440).corbel(3, 'L', 0, 2120, 440).corbel(4, 'R', 960, 1640, 440)
  .corbel(5, 'L', 0, 1160, 440).corbel(6, 'R', 960, 800, 440).corbel(0, 'L', 0, 420, 784).cave(7, 20, 420, 400) // 784: the tree's roots on rock (user, 2026-12-26)
  .tree(700, 420).stone(580, 420).start(160, 2860)
  .fares(['1-3', '3-2', '2-5@30', '5-4', '4-7@70', '7-6', '6-1'], [0.1, 0.3, 0.4, 0.6, 0.4, 0.7, 0.4]);

// 10 a gorge river with a gravel bar, under the first pterodactyl
add(new L('10-pterodactyl-gorge', 'Pterodactyl Gorge', 'jungle', 1600, 1920, 'a gorge river with a gravel bar breaking the surface, under the pterodactyl'))
  .cliff('L', [1400, 520]).basin(1780, [520, 1120, 140], [600, 1000, 140]).rock(1020, 1750, 60, 170)
  .cliff('R', [700, 480], [760, 440], [820, 400], [900, 480])
  .corbel(4, 'R', 1120, 1450, 440)
  .corbel(3, 'L', 0, 1000, 400)
  .corbel(0, 'L', 0, 680, 320, 2).tree(220, 680).stone(40, 680).bird(300, [600, 1150], [1100, 1150])
  .cave(1, 100, 1400, 400).cave(2, 1180, 700, 380).start(260, 1400)
  .fares(['1-2', '2-3@10', '3-4', '4-1@40', '1-3', '2-4'], [0.2, 0.5, 0.5, 0.4, 0.5, 0.6]);

// 11 nearly dry on purpose: vine tunnels, one drip pool in the lowest tunnel
add(new L('11-vine-tunnels', 'Vine Tunnels', 'jungle', 1600, 1920, 'nearly dry on purpose: one drip pool in the lowest tunnel'))
  .steps(0, [860, 1800]).basin(1820, [860, 1200, 100]).steps(1200, [400, 1800])
  .cliff('L', [1400, 1200], [1440, 1100], [1480, 0]).hang(900, 60, 120, 1480)
  .cliff('R', [960, 1200], [1000, 1100], [1040, 0]).hang(700, 60, 120, 1040)
  .cliff('L', [520, 1200], [560, 1100], [600, 0]).hang(1000, 60, 100, 600)
  .tree(1480, 960).stone(1300, 960)
  .cave(1, 60, 1800, 400).cave(2, 1220, 1800, 360).cave(3, 100, 1400, 400).cave(4, 700, 960, 400).cave(5, 100, 520, 400).cave(6, 640, 520, 400)
  .start(200, 1800)
  .weather('downpour', 40, 0.5)
  .fares(['1-4', '3-5@6', '4-2', '5-6', '6-1@50', '2-3'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.4]);

// 12 root pools: separate swamp pools between the giant trunk's roots
add(new L('12-canopy', 'Canopy', 'jungle', 1760, 1760, "root pools: separate swamp pools between the giant trunk's roots"))
  .steps(0, [440, 1600]).basin(1620, [440, 780, 140], [500, 720, 140]).steps(780, [120, 1580])
  .basin(1620, [900, 1300, 140], [960, 1180, 140]).steps(1300, [460, 1600])
  .rock(780, 640, 120, 940).rock(700, 600, 280, 40)
  .rock(380, 1200, 400, 40).rock(460, 1240, 320, 40)
  .rock(900, 820, 480, 40).rock(900, 860, 380, 40)
  .corbel(5, 'L', 0, 420, 520)
  .cliff('R', [300, 440], [340, 380], [380, 300], [420, 0])
  .tree(900, 600).stone(740, 600).bird(320, [300, 1000], [1500, 1000])
  .cave(1, 40, 1600, 380).cave(2, 1380, 1600, 360).cave(3, 400, 1200, 360).cave(4, 940, 820, 420).cave(6, 1340, 300, 400)
  .start(200, 1600)
  .fares(['1-3', '2-5:heavy@6', '3-6', '5-4:heavy', '4-1@60', '6-2'], [0.2, 0.4, 0.5, 0.6, 0.4, 0.6]);

// 12b weather: a monsoon downpour soaks the copter, and the gorge pool climbs while it rains
add(new L('12b-monsoon', 'Monsoon', 'jungle', 1440, 1920, 'monsoon rain fills the gorge pool: it climbs towards the lowest ledge, under the right-hand ledges'))
  .basin(1800, [0, 1440, 120]).rise(1600, 1.5, 23)
  .corbel(1, 'L', 0, 1480, 480).corbel(0, 'L', 0, 1000, 360, 2).tree(280, 1000).stone(40, 1000)
  .corbel(2, 'R', 1440, 1200, 480).corbel(4, 'R', 1440, 860, 520, 2).corbel(3, 'R', 1440, 520, 480, 2).corbel(5, 'R', 1440, 180, 520, 2)
  .start(1200, 1200)
  .weather('downpour', 20)
  .fares(['2-1', '1-3', '3-4@25', '4-5', '5-1@60', '1-2'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);

// ---------------------------------------------------------------- desert: wide drops, wind
// 13 an oasis spring at the canyon foot, the only water: rest before beating the wind
add(new L('13-crosswind', 'Crosswind', 'desert', 1840, 1600, 'an oasis spring at the canyon foot, the only water: rest before beating the wind'))
  .cliff('L', [700, 600], [1260, 1040])
  .basin(1480, [1040, 1360, 100], [1100, 1300, 120])
  .cliff('R', [500, 480], [900, 520], [1200, 480])
  .corbel(4, 'L', 0, 300, 520).corbel(0, 'R', 1840, 300, 240, 1)
  .rock(600, 700, 400, 40).rock(600, 740, 240, 40).tree(900, 700).stone(720, 700)
  .blow(560, 0, 1280, 300, -250, 0)
  .cave(1, 120, 700, 420).cave(2, 1380, 500, 360).cave(3, 620, 1260, 400).start(260, 700)
  .fares(['1-3', '3-2', '2-4@24', '4-1', '1-2@50'], [0.1, 0.3, 0.5, 0.5, 0.4]);

// 14 dry on purpose: mesas and trenches, long drops (unwind down, land soft)
add(new L('14-big-drop', 'Big Drop', 'desert', 2080, 1480, 'dry on purpose: mesas and deep trenches, long drops'))
  .cliff('L', [360, 440], [1000, 480]).steps(480, [400, 1380])
  .steps(840, [40, 1000], [400, 820], [40, 1000]).steps(1320, [380, 1380])
  .cliff('R', [560, 400]).rock(1000, 400, 360, 40).tree(1260, 400).stone(1060, 400)
  .cave(1, 20, 360, 400).cave(2, 1700, 560, 360).cave(3, 890, 820, 380).cave(4, 1320, 1380, 360).cave(5, 480, 1380, 360)
  .start(200, 360)
  .fares(['1-4', '3-5@8', '5-2', '2-3@40', '4-1'], [0.2, 0.4, 0.5, 0.4, 0.6]);

// 15 a cistern: a flooded cave under the plateau, reached down a shaft
add(new L('15-cistern', 'Cistern', 'desert', 1760, 1760, 'a cistern: a flooded cave under the plateau, reached down a shaft'))
  .rock(0, 900, 700, 300).rock(1000, 900, 760, 300).rock(1500, 1200, 260, 560)
  .steps(0, [640, 1540]).basin(1600, [640, 1180, 120], [720, 1180, 160])
  .corbel(3, 'R', 1760, 380, 560)
  // the tree's island against the right wall, out of the cistern (user, 2026-12-24: the tree hid the dino's face)
  .rock(1180, 1580, 320, 180).rock(1000, 860, 80, 40).tree(1260, 1580).stone(1450, 1580).prop('treeUnderRock', 1)
  .blow(0, 0, 900, 600, 200, 0)
  .cave(1, 240, 900, 360).cave(2, 1120, 900, 400).cave(4, 220, 1540, 400).start(460, 900)
  .weather('sandstorm', 40, 0.5)
  .fares(['1-4', '4-3@14', '2-1', '3-2', '4-2@60', '1-3'], [0.2, 0.4, 0.4, 0.5, 0.6, 0.5]);

// 16 a slot canyon with a pool at its floor (a flash flood rises once the mechanic lands): pads in wall alcoves
add(new L('16-flash-flood', 'Flash Flood', 'desert', 1440, 2160, 'a flash flood fills the slot canyon from the floor: the two low alcoves drown first, so fly their fares early'))
  .rock(0, 300, 400, 500).rock(0, 1100, 400, 500).corbel(0, 'L', 0, 1900, 400, 2).rock(400, 260, 20, 120).rock(400, 1060, 20, 120)
  .rock(1040, 0, 400, 400).rock(1040, 700, 400, 500).corbel(0, 'R', 1440, 1500, 400, 3)
  .rock(700, 700, 340, 40).rock(780, 740, 260, 40).tree(800, 700).stone(1000, 700)
  .basin(2040, [0, 1440, 120]).rise(1380, 6, 30).rock(700, 2010, 60, 150)
  .cave(1, 20, 1900, 360).cave(2, 1060, 1500, 360).cave(3, 20, 1100, 360).cave(4, 1060, 700, 360).cave(5, 20, 300, 360)
  .start(160, 1100)
  .fares(['1-2', '2-4', '1-3@20', '2-5@40', '3-4', '5-3@90'], [0.2, 0.4, 0.5, 0.5, 0.6, 0.5]);

// 17 a salt pan at the left foot of the ridge, under the pads the crosswinds push you towards; the tree on the right floor
add(new L('17-stormy-ridge', 'Stormy Ridge', 'desert', 2000, 1520, 'a salt pan at the left foot of the ridge, under pads the crosswind pushes you towards'))
  .steps(0, [400, 1400]).basin(1420, [400, 700, 100])
  .steps(700, [60, 1200], [60, 900], [60, 700], [360, 520], [60, 700], [60, 900], [60, 1200])
  .steps(1420, [580, 1400]) // the right pan filled in: the tree's ground under pad 3 (user, 2026-12-24: the tree hid the dino's face)
  .corbel(0, 'L', 0, 600, 600).tree(1530, 1400).stone(1800, 1400).prop('treeUnderRock', 1).corbel(3, 'R', 2000, 1000, 440).corbel(5, 'R', 2000, 400, 480, 2)
  .blow(0, 0, 700, 560, 260, 0)
  .bird(320, [300, 380], [1700, 380])
  .cave(1, 880, 520, 360).cave(2, 20, 1400, 360).cave(4, 240, 600, 360).start(160, 1400)
  .fares(['1-2', '3-4@8', '5-1', '2-5@40', '4-3', '1-4'], [0.2, 0.4, 0.5, 0.6, 0.4, 0.6]);

// 18 a waterhole at the bend of a dry riverbed, the only rest between wind, updraft and pterodactyl
add(new L('18-dune-sea', 'Dune Sea', 'desert', 2080, 1480, 'a waterhole at the bend of a dry riverbed, the only rest in the dunes'))
  .cliff('L', [400, 440], [900, 480]).steps(480, [380, 1340], [440, 1000])
  .basin(1360, [1300, 1660, 120], [1360, 1600, 120]).steps(1660, [420, 1340])
  .corbel(0, 'R', 2080, 360, 600)
  .blow(900, 0, 1180, 300, -240, 0).blow(520, 500, 300, 400, 0, -650)
  .bird(330, [500, 560], [1300, 560]).tree(760, 1340).stone(520, 1340)
  .cave(1, 40, 400, 400).cave(2, 1680, 1340, 380).cave(3, 900, 1000, 380).cave(4, 1480, 360, 360).start(200, 400)
  .fares(['1-3', '2-4@6', '3-2:heavy', '4-1', '1-2@60', '3-4'], [0.2, 0.5, 0.6, 0.4, 0.6, 0.5]);

// 18b weather: a sandstorm pushes one way, then the other; you see a circle around you and the pads
add(new L('18b-haboob', 'Haboob', 'desert', 2000, 1480, 'an oasis pool between the low terrace and the mesa, under the first pad'))
  .steps(0, [400, 1300]).basin(1360, [400, 800, 120]).rock(740, 1340, 40, 140)
  .steps(800, [80, 1100], [480, 800]).steps(1360, [640, 1400])
  .corbel(3, 'R', 2000, 1020, 440).corbel(4, 'R', 2000, 560, 520, 2)
  .corbel(0, 'L', 0, 980, 400, 2).tree(300, 980).stone(40, 980)
  .cave(1, 20, 1300, 360).cave(2, 900, 800, 400).cave(5, 1500, 1400, 400).start(1700, 1020)
  .weather('sandstorm', 20)
  .fares(['3-1', '1-2', '2-4@20', '4-5', '5-3@50', '1-4'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);

// ---------------------------------------------------------------- winter: long water
// 19 a long lake off both edges with ice shelves jutting over it and an islet
add(new L('19-frozen-lake', 'Frozen Lake', 'winter', 2160, 1440, 'a long lake running off both edges, ice shelves jutting over it'))
  .basin(1240, [0, 2160, 140], [200, 1900, 200]).rock(900, 1100, 400, 240).rock(720, 1100, 180, 240).rock(1600, 1210, 60, 130).tree(820, 1100).stone(870, 1100)
  .corbel(1, 'L', 0, 1000, 560).corbel(2, 'R', 2160, 1000, 560)
  .corbel(4, 'L', 0, 560, 440).corbel(5, 'R', 2160, 520, 600)
  .hang(360, 40, 80, 1120).hang(1800, 40, 80, 1120)
  .cave(3, 920, 1100, 360).start(200, 1000)
  .fares(['1-3', '3-2', '2-4@24', '4-5', '5-1@60', '1-2'], [0.1, 0.3, 0.4, 0.5, 0.4, 0.5]);

// 20 a meltwater shaft with a pool at its foot (it lifts you once rising water lands), ledges on alternating walls
add(new L('20-meltwater-shaft', 'Meltwater Shaft', 'winter', 1200, 2560, 'meltwater fills the shaft and lifts you: the two low ledges drown, the climb gets shorter'))
  .basin(2400, [0, 1200, 160]).rise(1560, 5, 40).rock(900, 2370, 60, 190)
  .corbel(1, 'L', 0, 2240, 520).corbel(2, 'R', 1200, 1900, 520).corbel(3, 'L', 0, 1400, 600).corbel(4, 'R', 1200, 900, 520).corbel(0, 'L', 0, 400, 944).cave(5, 20, 400, 560) // 944: the tree's roots on rock (user, 2026-12-26)
  .tree(860, 400).stone(740, 400)
  .start(160, 1400)
  .fares(['3-1', '1-2', '2-5@30', '5-4', '4-3@70', '3-5'], [0.2, 0.4, 0.5, 0.5, 0.5, 0.5]);

// 21 an island chain: separate pools between rock islands, each wide enough to land on
add(new L('21-island-hop', 'Island Hop', 'winter', 2160, 1440, 'an island chain: separate pools between rock islands, each wide enough to land on'))
  .steps(0, [520, 1000]).basin(1240, [520, 860, 160], [600, 800, 200])
  .steps(860, [360, 860]).basin(1240, [1220, 1560, 160], [1260, 1480, 200]).steps(1560, [40, 1180])
  .steps(1600, [380, 1060], [180, 900])
  .corbel(4, 'L', 0, 700, 400).corbel(0, 'R', 2160, 440, 1040).cave(5, 1620, 440, 520)
  .tree(1200, 440).stone(1560, 440)
  .hang(1800, 40, 80, 560)
  .cave(1, 100, 1000, 400).cave(2, 860, 860, 360).cave(3, 1610, 1060, 360).start(160, 1000)
  .fares(['1-3', '2-4@8', '3-5', '4-1', '5-2@50', '1-2'], [0.2, 0.4, 0.5, 0.6, 0.4, 0.6]);

// 22 a moat on both sides of an ice tower
add(new L('22-the-tower', 'The Tower', 'winter', 1440, 2160, 'a moat on both sides of an ice tower, ledges low over each'))
  .basin(1980, [0, 600, 180], [60, 520, 180]).basin(1980, [840, 1440, 180], [900, 1380, 180])
  .rock(600, 700, 240, 1460).rock(520, 660, 400, 40)
  .corbel(1, 'L', 0, 1600, 440).corbel(3, 'R', 1440, 900, 440)
  .corbel(0, 'L', 0, 900, 400, 2).tree(320, 900).stone(40, 900)
  .rock(840, 1600, 440, 40).rock(840, 1640, 360, 40)
  .hang(200, 40, 80, 1720)
  .cave(2, 860, 1600, 400).cave(4, 530, 660, 380).start(160, 1600)
  .fares(['1-4', '2-3@8', '4-2', '3-1', '2-4@50', '1-4:heavy'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.6]);

// 23 a high tarn on a terrace above a low lake, a spill notch between
add(new L('23-sunken-village', 'Sunken Village', 'winter', 2160, 1440, 'a high tarn on a terrace above a low lake, a spill notch between them'))
  .steps(0, [400, 1200]).basin(1240, [400, 1240, 140], [480, 1160, 200]).rock(840, 1210, 60, 230)
  .steps(1240, [60, 1100], [400, 960], [60, 780]).basin(800, [1760, 2100, 140], [1820, 2040, 160]).steps(2100, [60, 780])
  .rock(1700, 840, 60, 120)
  .corbel(4, 'L', 0, 860, 560).corbel(0, 'R', 2160, 420, 880).cave(2, 1620, 420, 520)
  .tree(1380, 420).stone(1560, 420)
  .bird(320, [500, 640], [1700, 640])
  .cave(1, 20, 1200, 360).cave(3, 1320, 960, 360).start(160, 1200)
  .fares(['1-2', '3-4@8', '2-1', '4-3', '1-3@60', '2-4'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);

// 24 a deep cavern lake under a roof hung with icicles
add(new L('24-ice-cavern', 'Ice Cavern', 'winter', 2160, 1440, 'a deep cavern lake under a roof hung with icicles'))
  .rock(0, 0, 2160, 200)
  .steps(0, [852, 1180]).basin(1260, [852, 1740, 180], [900, 1640, 180]).steps(1740, [420, 1180]) // 852: the tree's roots on rock (user, 2026-12-26)
  .tree(770, 1180).stone(560, 1180)
  .rock(1020, 900, 120, 540).rock(900, 860, 360, 40)
  .corbel(3, 'L', 0, 860, 520).corbel(4, 'R', 2160, 700, 520)
  .hang(560, 80, 200, 200).hang(1400, 80, 220, 200).hang(1800, 60, 160, 200)
  .bird(300, [400, 500], [1700, 500])
  .cave(1, 20, 1180, 380).cave(2, 1760, 1180, 380).cave(5, 900, 860, 360).start(160, 1180)
  .weather('blizzard', 40, 0.5)
  .fares(['1-4', '3-2@8', '5-3', '2-5', '4-1@60', '5-2'], [0.2, 0.4, 0.5, 0.6, 0.4, 0.6]);

// 24b weather: a blizzard ices the rotor on a tall climb; land, or shelter under the ice shelves, to shake it off
add(new L('24b-whiteout', 'Whiteout', 'winter', 1440, 2000, 'a lake at the foot of the climb, under the first ice shelf'))
  .mass(0, 800, 1760).basin(1880, [800, 1440, 120]).rock(1380, 1850, 60, 150)
  .corbel(2, 'R', 1440, 1500, 520).corbel(3, 'L', 0, 1150, 520).corbel(4, 'L', 0, 800, 560, 2)
  .corbel(5, 'R', 1440, 500, 520).corbel(0, 'R', 1440, 160, 520, 2)
  .tree(700, 1760).stone(560, 1760)
  .cave(1, 40, 1760, 360).start(200, 1150)
  .weather('blizzard', 20)
  .fares(['3-1', '1-2', '2-5@30', '5-4', '4-1:heavy@70', '1-5'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);


// ---------------------------------------------------------------- volcano: hazards (lava is a proposal, docs/WATER.md)
// 25 hot springs on two terraces, one beside each low pad; three may wait at once
add(new L('25-rush-hour', 'Rush Hour', 'volcano', 1760, 1760, 'hot springs on terraces, one beside each low pad'))
  .steps(0, [420, 900]).basin(920, [420, 760, 120], [480, 700, 160]).steps(760, [40, 880])
  .steps(800, [360, 1300]).basin(1320, [1160, 1500, 120], [1220, 1440, 160]).steps(1500, [260, 1300])
  .corbel(3, 'R', 1760, 900, 540).corbel(4, 'R', 1760, 380, 560)
  .corbel(0, 'L', 0, 580, 320, 2).tree(220, 580).stone(40, 580)
  .cave(1, 20, 900, 380).cave(2, 800, 1300, 360).start(160, 900).prop('maxWaiting', 3)
  .fares(['1-3', '2-4@0', '3-1@10', '4-2', '1-4@30', '2-3', '3-2:heavy@50', '4-1', '1-2:light@75', '2-1'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5, 0.7, 0.4, 0.5, 0.5]);

// 26 nearly dry on purpose: basalt columns with hot vents between them, one hot spring on a column top
add(new L('26-the-vents', 'The Vents', 'volcano', 1600, 1920, 'nearly dry on purpose: one hot spring on a basalt column between vents'))
  .steps(0, [400, 1500], [160, 1820]).steps(560, [400, 1100]).basin(1120, [960, 1300, 120], [1020, 1240, 160])
  .steps(1300, [20, 1080], [160, 1820], [120, 1300])
  .corbel(3, 'R', 1600, 500, 560).corbel(4, 'L', 0, 800, 480)
  .corbel(0, 'L', 0, 480, 320, 2).tree(220, 480).stone(40, 480)
  .blow(410, 1150, 140, 650, 0, -700).blow(1330, 1150, 140, 650, 0, -700)
  .cave(1, 20, 1500, 360).cave(2, 580, 1100, 380).start(160, 1500)
  .fares(['1-2', '3-4@8', '2-3', '4-1', '1-3@50', '2-4'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);

// 27 a grotto lake under a rock curtain: rising water seals the mouth, a chimney in the roof stays open
add(new L('27-sealed-grotto', 'Sealed Grotto', 'volcano', 2160, 1440, 'the lake rises and seals the grotto mouth under the curtain; after that the only way out is the roof chimney'))
  // 734: the tree's roots on rock (user, 2026-12-26)
  .mass(0, 734, 900).basin(1260, [734, 2160, 180]).rise(940, 2, 60).rock(1500, 1230, 60, 210)
  .rock(900, 220, 300, 140).rock(1400, 220, 760, 140).rock(900, 360, 120, 520).rock(934, 880, 86, 120) // the column steps back by its foot: the gap beside the longer tree ledge stays 200
  .rock(1020, 900, 420, 40).rock(1020, 940, 340, 40)
  .corbel(2, 'R', 2160, 700, 480).corbel(4, 'L', 0, 500, 440, 2)
  .tree(650, 900).stone(540, 900)
  .cave(1, 20, 900, 360).cave(3, 1040, 900, 380).start(200, 900)
  .fares(['1-3', '3-2', '2-4@30', '4-1', '1-2@60'], [0.2, 0.5, 0.5, 0.4, 0.6]);

// 28 sea stacks in a crater lake: every pad is a stack top above open water
add(new L('28-sea-stacks', 'Sea Stacks', 'volcano', 2160, 1440, 'sea stacks in a crater lake: each stack top a pad above open water'))
  .cliff('L', [600, 440], [1000, 600]).basin(1240, [600, 2160, 200])
  .rock(640, 1000, 380, 40).rock(700, 1040, 260, 400)
  .rock(920, 700, 640, 40).rock(1240, 740, 160, 700)
  .rock(1500, 1060, 380, 40).rock(1560, 1100, 260, 340)
  .corbel(5, 'R', 2160, 400, 560)
  .tree(1040, 700).stone(950, 700).bird(330, [600, 320], [1150, 320])
  .cave(1, 650, 1000, 360).cave(2, 1180, 700, 360).cave(3, 1510, 1060, 360).cave(4, 20, 600, 400).start(160, 600)
  .fares(['1-4', '2-5@6', '4-3', '5-1', '3-2:heavy@50', '1-5'], [0.2, 0.5, 0.6, 0.4, 0.6, 0.6]);

// 29 a river through the valley that drains off the right edge under a natural bridge
add(new L('29-the-big-valley', 'The Big Valley', 'volcano', 2160, 1440, 'a river through the valley, draining off the right edge under a natural bridge'))
  .cliff('L', [420, 640], [800, 680], [1100, 720]).steps(720, [420, 1200])
  .basin(1260, [1140, 1660, 100], [1140, 1620, 180]).basin(1260, [1880, 2160, 100], [1920, 2160, 180]).rock(1240, 960, 120, 480)
  // the tree's island in the river (user, 2026-12-24: the tree hid the dino's face), on a wider foot under the water
  .rock(1660, 1240, 220, 200).rock(1120, 920, 360, 40)
  .cliff('R', [700, 560], [760, 480], [800, 0]).corbel(4, 'R', 2160, 300, 560)
  .blow(0, 0, 1400, 280, 250, 0).blow(860, 340, 160, 660, 0, -650)
  .tree(1750, 1240).stone(1850, 1240).prop('treeUnderRock', 1).bird(300, [700, 160], [1450, 300])
  .cave(1, 240, 420, 380).cave(2, 720, 1200, 360).cave(3, 1620, 700, 400).cave(5, 1120, 920, 360).start(340, 420)
  .fares(['1-3', '3-5@8', '5-2', '2-4:heavy', '4-5@50', '5-1'], [0.2, 0.5, 0.6, 0.4, 0.6, 0.5]);

// 29b weather: ash and embers burn stamina in the open; rest only under the rock shelves
add(new L('29b-ashfall', 'Ashfall', 'volcano', 2160, 1440, 'a hot spring below the first pad, the only open water under the ash'))
  .steps(0, [640, 1200]).basin(1260, [640, 1000, 180]).rock(940, 1230, 40, 210)
  .steps(1000, [80, 1000], [440, 900], [80, 1000], [60, 1200]).steps(1660, [500, 1300])
  .corbel(3, 'R', 2160, 1000, 520).corbel(0, 'R', 2160, 560, 880, 2).cave(4, 1620, 560, 520)
  .corbel(5, 'L', 0, 700, 480, 2).corbel(0, 'L', 0, 360, 520, 2)
  .tree(1380, 560).stone(1560, 560)
  .cave(1, 220, 1200, 400).cave(2, 1100, 900, 400).start(1900, 1000)
  .weather('ash', 20)
  .fares(['3-1', '1-2', '2-4@20', '4-5', '5-3@60', '1-4'], [0.2, 0.4, 0.5, 0.4, 0.6, 0.5]);

// 30 the volcano's last: a caldera lake with a central spire; every low pad can drop someone into it
add(new L('30-caldera', 'Caldera', 'volcano', 2160, 1440, 'a caldera lake round a central spire, every low pad above it'))
  .cliff('L', [900, 740]).basin(1240, [740, 1540, 200], [800, 1460, 200]).cliff('R', [900, 620])
  .rock(1020, 800, 120, 640).rock(900, 760, 360, 40).rock(940, 800, 280, 40)
  .corbel(3, 'L', 0, 500, 480).corbel(0, 'R', 2160, 460, 600)
  .blow(1300, 0, 860, 600, -250, 0)
  .tree(660, 900).stone(540, 900).bird(380, [900, 300], [1390, 560])
  .cave(1, 20, 900, 360).cave(2, 1560, 900, 380).cave(5, 900, 760, 360).cave(4, 1560, 460, 360).start(140, 900).prop('maxWaiting', 3)
  .fares(['1-5:heavy', '5-3', '3-2@10', '2-4:heavy', '4-1@40', '1-3', '3-5@70', '5-2:heavy'], [0.2, 0.5, 0.6, 0.4, 0.6, 0.6, 0.5, 0.7]);

// ---------------------------------------------------------------- caves: the dark (src/app/terrain/caveLight.ts), inside the volcano's mountain, the last biome
// Sight against stopping distance: each lantern sees less the faster it goes. Every strip has a torch within reach; the
// unlit ones light from a passing lantern and stay lit. Closed caverns: no sky, no weather. docs/LEVELS-v2.md "Caves".
// 31 the first cave: a big hall with a pool round a pillar, a low alcove under the left shelf, and a dark side chamber up
// right behind a passage hung with stalactites. Teaches the lantern, torches and a spider.
add(new L('31-glow-cave', 'Glow Cave', 'caves', 2160, 1440, 'a cavern pool round a pillar, the floor of the big hall'))
  .rock(0, 0, 2160, 160).rock(0, 160, 20, 1080).rock(2140, 160, 20, 1080) // the roof and side walls: closed all round
  .mass(0, 700, 1240).basin(1260, [700, 1300, 120], [760, 1240, 180]).mass(1300, 860, 1240)
  .rock(0, 760, 620, 200).rock(0, 960, 540, 40).hang(160, 60, 80, 1000).hang(470, 40, 60, 1000) // left shelf over the alcove, roof drips
  .rock(1020, 860, 120, 580).rock(900, 820, 360, 40) // the pillar in the pool, its top a pad
  .rock(1500, 500, 660, 80).rock(1500, 160, 220, 150).hang(1540, 40, 40, 310).hang(1640, 40, 40, 310) // the passage to the chamber
  .corbel(4, 'R', 2160, 900, 520)
  .hang(380, 80, 220, 160).hang(760, 60, 160, 160).hang(1000, 80, 260, 160) // the hall's great stalactites
  .cave(1, 20, 1240, 380).cave(2, 1760, 1240, 380).cave(3, 20, 760, 400).cave(5, 900, 820, 360).cave(6, 1720, 500, 420).start(160, 1240)
  .tree(1460, 1240).stone(1600, 1240)
  .torch(480, 1240, true).torch(1680, 1240, true).torch(1330, 1240, true).torch(570, 760, false) // lit: the hall floor; dark: pad 3's shelf
  .torch(1510, 500, false).torch(1640, 500, false).torch(1720, 280, false).torch(2140, 360, false) // dark: the passage and the chamber
  .torch(1640, 920, false).torch(1260, 840, false) // dark: on the ledge's face at IV (the side one comes from), the pillar top's face at V (by the waiting)
  .torch(20, 700, false).torch(20, 1180, false) // dark: on the wall by the signs of III and I
  .mark('crystal', 560, 1240).mark('crystal', 1900, 160).mark('mushroom', 650, 1240).mark('mushroom', 1600, 500)
  .spider(910, 160, 170, 600, 70, 0).spider(1290, 160, 170, 420, 45, 2.5) // over the hall's crossing to pad 5, each midway in its gap: nearer the stalactite at 1000 or the chamber's rock a shove threw the copter into them
  .prop('maxWaiting', 3)
  .fares(['1-3', '2-4@0', '3-6', '6-5:heavy', '4-1@20', '5-2:heavy', '4-6'], [0.2, 0.4, 0.5, 0.6, 0.5, 0.6, 0.6]);

// A waiting passenger stands at the right end of their strip. Where a ledge's tip is on the right, the strips here end 80 to 100 px
// short of it, behind a lip of rock (40 by 60): a copter sweeps 112 px each side of its mast (overboard.ts copterReach), and
// skimming in at landing height it knocked them off; the lip makes it come in over their heads.
// Each strip whose sign is at the far wall has a torch on that wall, so the numeral reads on the way in.

// 32 two long low galleries, one over the other, joined by a shaft at each end: teeth from roof and floor; nearly every
// torch is dark until a lantern passes, so the way out lights the way back. Speeding is what kills.
add(new L('32-the-low-road', 'The Low Road', 'caves', 2260, 1360, 'a pool sunk in the lower gallery floor, under a stalactite'))
  .rock(0, 0, 2260, 200).rock(0, 200, 20, 1160).rock(2240, 200, 20, 1160)
  .rock(280, 540, 1700, 300) // the rock between the galleries; the shafts at either end are open
  .mass(20, 980, 1200).basin(1200, [1000, 1400, 140]).mass(1400, 840, 1200)
  .hang(900, 60, 80, 200).hang(1400, 80, 130, 200).rock(1480, 490, 40, 50) // upper gallery teeth, clear of pad II's approach
  .hang(440, 60, 120, 840).rock(500, 1080, 480, 120).rock(900, 1000, 40, 80).hang(1140, 80, 80, 840).rock(1420, 1080, 400, 120).rock(1800, 1140, 40, 60) // lower gallery teeth
  .cave(1, 40, 1200, 380).cave(2, 300, 540, 400).rock(720, 460, 40, 80).cave(3, 520, 1080, 360).cave(4, 1520, 540, 380).cave(5, 1840, 1200, 380).cave(6, 1440, 1080, 360).start(160, 1200)
  .tree(1130, 540).stone(1300, 540).prop('treeUnderRock', 1) // the tree in the upper gallery: the stone is let go of low in its leaves
  .torch(500, 1100, true).torch(20, 1000, true).torch(720, 540, false).torch(1340, 540, false).torch(1500, 540, false)
  .torch(1820, 1200, false).torch(1420, 1100, false).torch(280, 560, false).torch(1980, 700, false).torch(2240, 400, false)
  .mark('crystal', 1150, 200).mark('crystal', 1850, 200).mark('crystal', 1200, 840).mark('crystal', 420, 840)
  .mark('mushroom', 960, 540)
  .prop('maxWaiting', 3)
  .fares(['1-4', '5-2@0', '4-6', '2-5:heavy', '6-1@24', '3-5', '4-1'], [0.2, 0.4, 0.5, 0.6, 0.5, 0.6, 0.5]);

// 33 an underground lake under two rock curtains that come down low over the water: every crossing is a low flight
// under one. The tree stands on the island, the stone beside it. The easiest of the deep caves: no spiders, short legs.
add(new L('33-black-lake', 'Black Lake', 'caves', 2200, 1320, 'a lake across the cavern floor, two curtains of rock low over it'))
  .rock(0, 0, 2200, 120).rock(0, 120, 20, 1200).rock(2180, 120, 20, 1200)
  .mass(20, 440, 960).basin(1100, [460, 1780, 160]).rock(900, 960, 380, 360).mass(1780, 400, 960)
  .rock(620, 120, 80, 760).rock(1480, 120, 80, 760) // the curtains: 220 px of air over the water under each
  .corbel(5, 'R', 620, 600, 400, 2).corbel(4, 'R', 1480, 640, 400).corbel(3, 'R', 2180, 400, 400) // a ledge off each curtain's west face, one off the far wall
  .cave(1, 20, 960, 360).rock(400, 880, 40, 80).cave(2, 1790, 960, 380).start(160, 960)
  .tree(980, 960).stone(1120, 960).prop('treeUnderRock', 1) // on the island, nobody's stop, by the second curtain's ledge
  .torch(460, 980, true).torch(1260, 960, false).torch(1780, 1000, false).torch(1780, 420, false).torch(1080, 660, false)
  .torch(220, 620, false).torch(700, 840, true).torch(1480, 840, false).torch(20, 900, false)
  .mark('crystal', 660, 880).mark('crystal', 1520, 880).mark('crystal', 1820, 440).mark('crystal', 1120, 680)
  .fares(['1-2', '4-5@0', '2-3', '5-1:heavy', '3-4@20', '1-5', '2-4:heavy'], [0.2, 0.4, 0.5, 0.6, 0.5, 0.5, 0.6]);

// 34 a tall shaft: ledges on alternating walls and two pockets cut into them, a pool at the foot. Faint crystals mark each
// ledge's edge; coming down in the dark with a rider aboard is the work.
add(new L('34-crystal-well', 'Crystal Well', 'caves', 1080, 2880, 'a pool at the foot of the shaft, under the lowest ledge'))
  .rock(0, 0, 1080, 160).rock(0, 160, 60, 2720).rock(1020, 160, 60, 2720)
  .basin(2720, [60, 1020, 140])
  .corbel(0, 'L', 60, 480, 480).cave(6, 80, 480, 380).rock(480, 400, 40, 80).start(200, 480)
  .rock(560, 780, 460, 60).rock(560, 1000, 460, 120).cave(5, 600, 1000, 400) // the right pocket; the tree on its roof
  .corbel(4, 'R', 1020, 1360, 480)
  .rock(60, 1600, 460, 40).rock(60, 1920, 460, 80).cave(3, 80, 1920, 360).rock(460, 1840, 40, 80) // the left pocket, deep enough to come in over the one waiting (its roof no higher: the way down past pad 4 needs it)
  .corbel(2, 'R', 1020, 2220, 480).corbel(0, 'L', 60, 2540, 480).cave(1, 80, 2540, 380).rock(480, 2460, 40, 80)
  .tree(900, 780).stone(660, 780).prop('treeUnderRock', 1)
  .torch(540, 500, true).torch(540, 2560, true).torch(540, 2240, false).torch(520, 1940, false).torch(540, 1380, false).torch(560, 1020, false)
  .torch(60, 420, false).torch(60, 1860, true).torch(60, 2480, false)
  .mark('crystal', 510, 520).mark('crystal', 580, 840).mark('crystal', 570, 1400).mark('crystal', 500, 1640)
  .mark('crystal', 570, 2260).mark('crystal', 500, 2580).mark('mushroom', 300, 1600)
  .fares(['6-2', '5-1@0', '1-4:heavy', '2-6', '4-3@20', '3-5:heavy', '6-1'], [0.2, 0.4, 0.6, 0.5, 0.5, 0.6, 0.5]);

// 35 a hall hung with three spiders of different lengths, out of step: the short way across under them (a lit spot on the
// floor between each two to land and wait in), or the long way down the side shafts and through the low tunnel.
add(new L('35-spider-hall', 'Spider Hall', 'caves', 2270, 1370, 'a pool in the dip of the low tunnel under the hall'))
  .rock(0, 0, 2270, 160).rock(0, 160, 20, 1210).rock(2250, 160, 20, 1210)
  .rock(780, 660, 790, 220) // the hall floor; the low tunnel runs under it
  .mass(20, 880, 1240).basin(1260, [900, 1370, 110]).mass(1370, 880, 1240)
  .corbel(0, 'L', 20, 360, 480).cave(5, 40, 360, 380).corbel(0, 'L', 20, 660, 480).cave(1, 40, 660, 380)
  .corbel(6, 'R', 2250, 360, 400).corbel(3, 'R', 2250, 660, 400)
  .cave(2, 40, 1240, 380).cave(4, 1830, 1240, 400).start(160, 660)
  .tree(1480, 1240).stone(1600, 1240).prop('treeUnderRock', 1) // the tree in the low tunnel, past the pool
  .spider(860, 160, 170, 520, 80, 0).spider(1140, 160, 170, 500, 55, 1.5).spider(1420, 160, 170, 540, 90, 3.2)
  .torch(460, 660, true).torch(460, 360, false).torch(1850, 680, false).torch(1850, 380, false).torch(460, 1240, true).torch(1810, 1240, false)
  .torch(1000, 660, true).torch(1280, 660, true).torch(860, 1240, false)
  .torch(20, 300, false).torch(20, 600, false).torch(20, 1180, false)
  .mark('mushroom', 800, 660).mark('mushroom', 1550, 660).mark('crystal', 1140, 880).mark('crystal', 600, 1240).mark('crystal', 1700, 160)
  .prop('maxWaiting', 3)
  .fares(['1-3', '2-4@0', '3-5', '6-2:heavy', '4-1@20', '5-6', '6-3'], [0.2, 0.4, 0.5, 0.6, 0.5, 0.6, 0.4]); // the hall's waits make each trip long: the last is a short hop down the east wall, no spider on it

// 36 the caves' weather: water rises in the lowest chamber and drives the work up through the chambers above it. The
// torches stand over the water's last height, so the two low strips it takes are the ones lit from a wall over it.
add(new L('36-rising-dark', 'Rising Dark', 'caves', 1360, 2280, 'the bottom chamber floods to over its two ledges, a shelf at a time above'))
  .rock(0, 0, 1360, 160).rock(0, 160, 20, 2120).rock(1340, 160, 20, 2120)
  .basin(2140, [20, 1340, 120]).rise(1620, 4, 30)
  .corbel(0, 'L', 20, 1760, 500).cave(1, 40, 1760, 360).rock(400, 1680, 40, 80).corbel(2, 'R', 1340, 1700, 440)
  .rock(20, 1380, 900, 60).cave(3, 480, 1380, 360).rock(860, 1300, 40, 80) // shelf 1, open on the right
  .corbel(0, 'L', 20, 1140, 500).cave(4, 40, 1140, 360).rock(400, 1060, 40, 80)
  .rock(680, 900, 660, 60).cave(5, 900, 900, 400) // shelf 2, open on the left
  .corbel(0, 'L', 20, 520, 500).cave(6, 40, 520, 360).rock(400, 440, 40, 80).start(680, 1380)
  .tree(790, 900).stone(720, 900) // on the top shelf, far over the water
  .torch(20, 1610, false).torch(1340, 1600, false).torch(900, 1380, true).torch(520, 1160, false).torch(860, 900, false).torch(520, 540, false)
  .torch(20, 1080, true).torch(20, 460, false).torch(460, 1380, false)
  .mark('crystal', 300, 1440).mark('mushroom', 300, 1380).mark('crystal', 1000, 960).mark('crystal', 600, 160)
  .fares(['3-1', '2-5@0', '1-6', '5-2:heavy', '6-3@24', '4-5', '1-4', '6-3:heavy'], [0.2, 0.4, 0.5, 0.6, 0.5, 0.5, 0.6, 0.6]);

// 37 the finale: a hub hall under the mountain, tunnels off it on both sides (one a dead end), a vent down to a hot pool at
// the bottom (the volcano over it), two spiders in the hall. No pterodactyl: with no eyes that glow it comes out of the dark too late to dodge.
add(new L('37-mountain-heart', 'Mountain Heart', 'caves', 1840, 1680, 'a pool at the foot of the vent down from the hall'))
  .rock(0, 0, 1840, 100).rock(0, 100, 560, 60).rock(1200, 100, 640, 60).rock(0, 160, 20, 1520).rock(1820, 160, 20, 1520) // the roof, 60 px higher over the ledge and the way in to it
  .rock(20, 160, 540, 200).rock(20, 640, 540, 320).mass(20, 540, 1240) // west: two tunnels, each 280 high
  .rock(1280, 160, 540, 160).rock(1280, 560, 540, 240).rock(1600, 800, 220, 240).rock(1280, 1040, 540, 160).mass(840, 980, 1440) // east: three, the middle one blind; the hall's east floor runs on into the low one
  .basin(1520, [560, 840, 140]) // the vent's pool, under the hall's west side
  .corbel(0, 'L', 560, 340, 460, 1).cave(6, 580, 340, 360).rock(960, 260, 40, 80)
  .cave(1, 40, 640, 380).rock(440, 560, 40, 80).cave(2, 40, 1240, 380).rock(440, 1160, 40, 80).cave(3, 1400, 560, 400).cave(4, 1440, 1440, 360).cave(5, 1020, 1440, 360).rock(1380, 1360, 40, 80).start(160, 1240)
  .spider(980, 380, 390, 700, 55, 0).spider(700, 380, 960, 1250, 50, 2) // the hall's middle, under the ledge; one in its low west side, by the lower west tunnel
  .tree(920, 1440).stone(870, 1440)
  .torch(480, 640, true).torch(500, 1240, true).torch(1340, 560, false).torch(1430, 1440, false).torch(1000, 1440, false).torch(1020, 360, false)
  .torch(560, 800, true).torch(1280, 700, true).torch(1280, 1100, false)
  .torch(20, 580, false).torch(20, 1180, true).torch(560, 300, false)
  .mark('crystal', 1100, 100).mark('mushroom', 540, 1240).mark('crystal', 1700, 1040).mark('mushroom', 1500, 1040).mark('crystal', 560, 1400)
  .prop('maxWaiting', 3)
  .fares(['5-3', '2-6@0', '3-1:heavy', '6-4', '1-5@20', '4-2:heavy', '5-6', '3-4:heavy'], [0.2, 0.4, 0.6, 0.5, 0.5, 0.6, 0.5, 0.6]);

// ---------------------------------------------------------------- difficulty curve (docs/LEVELS-v2.md "Difficulty curve")
// Numbers only, laid over the levels above: delete a row to turn that level back. fares/beats replace the lists, wait is
// maxWaiting, wind scales the side winds (ax), bird is the pterodactyl's speed and path, weather overrides its timing.
interface Knobs {
  fares?: Fare[]; beats?: number[]; wait?: number; wind?: number;
  bird?: { speed?: number; pts?: [number, number][] }; weather?: { start?: number; spell?: number; calm?: number; strength?: number };
}
const CURVE: Record<string, Knobs> = {
  '02-step-up': { fares: ['1-2:light', '3-4@24', '2-3:light', '4-1@50', '1-4:light'], beats: [0.1, 0.2, 0.2, 0.3, 0.3] },
  '04-stalactites': { fares: ['1-3:light', '2-4@16', '3-2', '4-1@40', '1-4:light'] },
  '05-long-haul': { fares: ['1-4:light', '3-2@20', '4-1', '2-3@55', '1-4:light'] },
  '06-the-updraft': { fares: ['1-2', '2-3@0', '3-4@6', '4-1', '1-3@20'], wait: 3 },
  '08-heavy-load': { fares: ['1-3', '3-4:heavy@20', '4-1', '2-3@50'], beats: [0.2, 0.5, 0.3, 0.4] },
  '09-the-chimney':      { fares: ['1-3', '3-2', '2-5@30', '5-4', '4-7@70', '7-6'], beats: [0.1, 0.3, 0.4, 0.6, 0.4, 0.7] },
  '10-pterodactyl-gorge': { fares: ['1-2', '2-3@16', '3-4', '4-1@60', '1-3', '2-4'], bird: { speed: 220 } },
  '11-vine-tunnels': { fares: ['1-4', '3-5@14', '4-2', '6-1@60'], beats: [0.2, 0.4, 0.5, 0.6], weather: { start: 60 } },
  '12b-monsoon': { fares: ['2-1', '1-3', '3-4@6', '4-5:heavy', '5-1@25', '1-2', '3-2'], beats: [0.2, 0.4, 0.5, 0.6, 0.6, 0.5, 0.5], wait: 3, weather: { start: 6, calm: 8 } },
  '13-crosswind':        { fares: ['1-3', '3-2', '2-4@12', '4-1', '1-2@30', '3-4'], beats: [0.1, 0.3, 0.5, 0.5, 0.4, 0.5], wind: 1.2 },
  '16-flash-flood': { fares: ['1-2', '2-4:heavy', '1-3@12', '2-5@28', '3-4:heavy', '5-3@60', '4-1'], beats: [0.2, 0.5, 0.5, 0.5, 0.6, 0.5, 0.5], wait: 3 },
  '17-stormy-ridge': { fares: ['1-2', '3-4@16', '5-1', '2-5@70', '4-3', '1-4'], bird: { speed: 240, pts: [[300, 180], [1500, 180]] } },
  '18-dune-sea': { fares: ['1-3', '2-4@6', '3-2:heavy', '4-1:heavy', '1-2@30', '3-4'], wait: 3, bird: { speed: 360 } },
  '18b-haboob':          { fares: ['3-1', '1-2', '2-4@10', '4-5:heavy', '5-3@30', '1-4'], wait: 3, weather: { start: 10, calm: 9 } },
  '19-frozen-lake': { fares: ['1-3', '3-2', '2-4@12', '4-5:heavy', '5-1@36', '1-2'] },
  '20-meltwater-shaft':  { fares: ['3-1', '1-2', '2-5@20', '5-4', '4-3@50', '3-5'] },
  '21-island-hop': { fares: ['1-3', '2-4@0', '3-5:heavy', '4-1:heavy', '5-2@20', '1-2', '2-3:heavy'], beats: [0.2, 0.4, 0.6, 0.6, 0.4, 0.6, 0.6], wait: 3 },
  '22-the-tower': { fares: ['1-4', '2-3@0', '4-2:heavy', '3-1:heavy', '2-4@20', '1-4:heavy', '4-3', '3-2'], beats: [0.2, 0.4, 0.6, 0.6, 0.5, 0.6, 0.5, 0.5], wait: 4, bird: { speed: 260, pts: [[80, 1200], [360, 1200]] } },
  '23-sunken-village':   { fares: ['1-2', '3-4@8', '2-1', '4-3', '1-3@45', '2-4'], bird: { speed: 340 } },
  '24-ice-cavern': { fares: ['1-4', '3-2@0', '5-3', '2-5:heavy', '4-1@25', '5-2', '1-3'], beats: [0.2, 0.4, 0.5, 0.6, 0.4, 0.6, 0.5], wait: 3, bird: { speed: 340 }, weather: { start: 20, strength: 0.7 } },
  '24b-whiteout': { fares: ['3-1', '1-2@0', '2-5@8', '5-4:heavy', '4-1:heavy@24', '1-5:heavy', '5-3:heavy', '3-2'], beats: [0.2, 0.4, 0.5, 0.6, 0.6, 0.5, 0.6, 0.5], wait: 3, weather: { start: 8, spell: 20, calm: 4 } },
  '25-rush-hour': { fares: ['1-3', '2-4@0', '3-1@6', '4-2:heavy', '1-4@20', '2-3', '3-2:heavy@36', '4-1', '1-2@56', '2-1:heavy', '3-4:heavy'], beats: [0.2, 0.4, 0.5, 0.4, 0.6, 0.5, 0.7, 0.4, 0.5, 0.5, 0.6], wait: 4 },
  '26-the-vents': { fares: ['1-2', '3-4@0', '2-3', '4-1:heavy', '1-3@10', '2-4:heavy', '3-2:heavy', '4-3', '1-4'], beats: [0.2, 0.4, 0.5, 0.6, 0.6, 0.5, 0.6, 0.5, 0.5], wait: 4 },
  '27-sealed-grotto': { fares: ['1-3', '3-2', '2-4@12', '4-1:heavy', '1-2@32', '3-4'], beats: [0.2, 0.5, 0.5, 0.6, 0.6, 0.5] },
  '29-the-big-valley': { fares: ['1-3', '3-5@14', '5-2', '2-4:heavy', '4-5@75', '5-1'] },
  '29b-ashfall': { fares: ['3-1', '1-2@0', '2-4@6', '4-5:heavy', '5-3@22', '1-4:heavy', '3-5', '5-2:heavy', '2-1'], beats: [0.2, 0.4, 0.5, 0.6, 0.6, 0.6, 0.5, 0.6, 0.5], wait: 3, weather: { start: 8, spell: 20, calm: 4 } },
};
for (const lv of levels) {
  const k = CURVE[lv.file];
  if (!k) continue;
  if (k.fares) { if (k.beats && k.beats.length !== k.fares.length) throw new Error(`${lv.file}: beats for every fare`); lv.fares(k.fares, k.beats ?? lv.beatList); }
  if (k.wait !== undefined) lv.prop('maxWaiting', k.wait);
  if (k.wind !== undefined) for (const w of lv.wind) w.ax = Math.round(w.ax * k.wind);
  if (k.bird) { const pts = k.bird.pts ?? lv.ptero?.pts; if (!pts) throw new Error(`${lv.file}: a new bird needs a path`); lv.ptero = { speed: k.bird.speed ?? lv.ptero?.speed ?? 300, pts }; }
  if (k.weather) for (const [name, v] of Object.entries(k.weather)) lv.extra[`weather${name[0]!.toUpperCase()}${name.slice(1)}`] = v;
}

export {};
const force = process.argv.includes('--force'), args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const out = args.shift() ?? 'levels', only = new Set(args);
mkdirSync(out, { recursive: true });
for (const lv of levels) {
  if (only.size && !only.has(lv.file)) continue;
  const path = `${out}/${lv.file}.tmj`;
  if (existsSync(path) && !force) { console.log(`kept    ${path}`); continue; }
  writeFileSync(path, JSON.stringify(lv.toTiled(), null, 1) + '\n');
  console.log(`wrote   ${path}`);
}
