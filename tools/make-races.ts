// Writes the race courses (docs/RACE.md) as Tiled maps. Run: node tools/make-races.ts [out dir] [names...]   (default races/)
// Each course is 8 x 1.5 screens, flown out and back twice through its gates. Floating islands are the obstacle: plain
// solid rects, stepped so they read as rock. Rest pads are the caves layer (pad 1 is the start); decor spots are `scenes`.
import { mkdirSync, writeFileSync } from 'node:fs';

const TILE = 20, W = 7680, H = 810, FLOOR = 740, BASE = 780; // FLOOR: pads and gates; BASE: the bottom of the rolling floor's dips
type R = [number, number, number, number];

class Course {
  rocks: R[] = []; water: R[] = []; pads: [number, number, number][] = []; gates: R[] = []; scenes: [string, number, number][] = [];
  things: Record<string, [number, number]> = {}; wind: { r: R; ax: number; ay: number }[] = [];
  ptero: { pts: [number, number][]; speed: number } | null = null;
  file: string; name: string; biome: string;
  constructor(file: string, name: string, biome: string) {
    this.file = file; this.name = name; this.biome = biome;
    this.rock(0, BASE, W, H - BASE); // the floor of the deepest dips
  }
  rock(x: number, y: number, w: number, h: number) { this.rocks.push([x, y, w, h]); return this; }
  /** A mound on the floor in steps, each [width, height], left to right. */
  hill(x: number, ...steps: [number, number][]) { for (const [w, h] of steps) { this.rock(x, FLOOR - h, w, BASE - FLOOR + h); x += w; } return this; }
  /** The rolling floor from x0 to x1: steps 120-240 wide, heights cycling through `hs` (above BASE); a 0 is a dip. */
  roll(x0: number, x1: number, hs: number[], seed = 1, skip: [number, number][] = []) {
    for (let x = x0, i = 0; x < x1; i++) {
      const w = Math.min(x1 - x, 120 + ((i * 3 + seed) % 7) * 20), h = hs[(i + seed) % hs.length]!;
      const hole = skip.find(([a, b]) => x < b && x + w > a);
      if (hole) { if (hole[0] > x) this.rock(x, BASE - Math.max(h, 20), hole[0] - x, Math.max(h, 20)); x = Math.max(x + w, hole[1]); continue; }
      if (h > 0) this.rock(x, BASE - h, w, h);
      x += w;
    }
    return this;
  }
  /** A floating island: a flat top `w` wide at `y`, tapering underneath in `rows` steps of 40 (natural rock, not a slab). */
  island(x: number, y: number, w: number, rows = 2) {
    const step = Math.max(TILE, Math.round(w / (2 * rows + 2) / TILE) * TILE);
    for (let i = 0; i < rows; i++) this.rock(x + i * step, y + i * 40, w - 2 * i * step, 40);
    return this;
  }
  /** A rock hanging from the top edge, narrowing to a point: full width, then half, then a 40 px tip. */
  hang(x: number, w: number, len: number) {
    const a = Math.round(len / 2 / TILE) * TILE, b = Math.round(len / 4 / TILE) * TILE;
    return this.rock(x, 0, w, a).rock(x + w / 4, a, w / 2, b).rock(x + w / 2 - 20, a + b, 40, len - a - b);
  }
  /**
   * A floating stone arch in steps, so it can be painted round: a lintel from `top` with a crown above and haunches under
   * its corners, on two uneven legs that stop in the air (80 wide to top+140, 60 wide to top+110). In a side view legs
   * down to the floor would close a room with no way out; these leave the way under the legs, between them and over the top.
   */
  arch(x: number, w: number, top: number) {
    return this.rock(x, top, 80, 140).rock(x - 40, top + 40, 40, 60).rock(x + w - 60, top + 20, 60, 90).rock(x + w, top + 40, 40, 40)
      .rock(x + 80, top, w - 140, 40).rock(x + 120, top - 40, w - 260, 40)
      .rock(x + 80, top + 40, 40, 40).rock(x + w - 100, top + 40, 40, 40);
  }
  pad(x: number, floor: number, w = 400) { this.pads.push([x, floor, w]); return this; }
  /** A gate across the open air at x, from y0 to y1, 40 px wide. */
  gate(x: number, y0: number, y1: number) { this.gates.push([x - 20, y0, 40, y1 - y0]); return this; }
  scene(kind: string, x: number, y: number) { this.scenes.push([kind, x, y]); return this; }
  /** A pond in a dip of the floor between x0 and x1 (the drifts or hills either side hold it), `depth` deep. */
  /** A pond from x0 to x1 on the dip floor, `depth` deep, held by two banks 40 px higher (keep the rolling floor out of it). */
  pond(x0: number, x1: number, depth: number) {
    this.rock(x0 - 80, BASE - depth - 40, 80, depth + 40).rock(x1, BASE - depth - 40, 80, depth + 40);
    this.water.push([x0, BASE - depth, x1 - x0, depth]);
    return this;
  }
  blow(x: number, y: number, w: number, h: number, ax: number, ay: number) { this.wind.push({ r: [x, y, w, h], ax, ay }); return this; }
  bird(speed: number, ...pts: [number, number][]) { this.ptero = { pts, speed }; return this; }
  thing(name: string, x: number, y: number) { this.things[name] = [x, y]; return this; }
  call(f: (c: Course) => Course) { return f(this); }
  /**
   * Where a decor spot really stands: on the rock top under x nearest to the hinted y; an edge spot at the matching end of
   * the rock top nearest to the hint, so the decor always has ground (or a ledge corner) under its feet.
   */
  ground(kind: string, x: number, y: number): [number, number] {
    const free = (r: R) => !this.rocks.some(o => o !== r && o[0] < (kind === 'edgeL' ? r[0] + 1 : r[0] + r[2]) && o[0] + o[2] > (kind === 'edgeR' ? r[0] + r[2] - 1 : r[0]) && o[1] < r[1] && o[1] + o[3] >= r[1]);
    if (kind === 'edgeL' || kind === 'edgeR') {
      const end = (r: R) => (kind === 'edgeL' ? r[0] : r[0] + r[2]);
      const r = this.rocks.filter(free).sort((a, b) => Math.hypot(end(a) - x, a[1] - y) - Math.hypot(end(b) - x, b[1] - y))[0]!;
      return [end(r), r[1]];
    }
    const tops = this.rocks.filter(r => r[0] <= x && r[0] + r[2] >= x).map(r => r[1]).filter(t => !this.rocks.some(o => o[0] <= x && o[0] + o[2] >= x && o[1] < t && o[1] + o[3] >= t));
    return [x, tops.sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0]!];
  }
  toTiled() {
    let id = 1;
    const obj = (name: string, x: number, y: number, w = 0, h = 0, extra: object = {}) =>
      ({ id: id++, name, type: '', x, y, width: w, height: h, rotation: 0, visible: true, ...extra });
    const layer = (lid: number, name: string, objects: object[]) => ({ id: lid, name, type: 'objectgroup', draworder: 'topdown', objects, opacity: 1, visible: true, x: 0, y: 0 });
    const f = (name: string, value: number) => ({ name, type: 'float', value });
    const s = (name: string, value: string | number) => ({ name, type: typeof value === 'number' ? 'int' : 'string', value });
    const layers = [
      layer(1, 'solid', this.rocks.map(([x, y, w, h]) => obj('', x, y, w, h))),
      layer(2, 'water', this.water.map(([x, y, w, h]) => obj('', x, y, w, h))),
      layer(3, 'wind', this.wind.map(({ r: [x, y, w, h], ax, ay }) => obj('', x, y, w, h, { properties: [f('ax', ax), f('ay', ay)] }))),
      layer(4, 'caves', this.pads.map(([x, floor, w], i) => obj(String(i + 1), x, floor - 100, w, 100))),
      layer(5, 'things', Object.entries(this.things).map(([n, [x, y]]) => obj(n, x, y, 0, 0, { point: true }))),
      layer(6, 'ptero', this.ptero ? [obj('', 0, 0, 0, 0, { polyline: this.ptero.pts.map(([x, y]) => ({ x, y })), properties: [f('speed', this.ptero.speed)] })] : []),
      layer(7, 'gates', this.gates.map(([x, y, w, h], i) => obj(String(i + 1), x, y, w, h))),
      layer(8, 'scenes', this.scenes.map(([k, x, y]) => { const [sx, sy] = this.ground(k, x, y); return obj(k, sx, sy, 0, 0, { point: true }); })),
    ];
    return {
      type: 'map', version: '1.10', tiledversion: '1.11.0', orientation: 'orthogonal', renderorder: 'right-down', infinite: false,
      width: W / TILE, height: H / TILE, tilewidth: TILE, tileheight: TILE, compressionlevel: -1, nextlayerid: 9, nextobjectid: id, tilesets: [], layers,
      properties: [s('name', this.name), s('biome', this.biome), s('laps', 2)],
    };
  }
}

/**
 * The start, the same on every course: pad 1 on the floor at the left wall and a ledge straight above it, both copters at
 * one x (the same way to gate 1), both flying out to the right.
 */
function start(c: Course) {
  c.rock(0, FLOOR, 460, BASE - FLOOR).rock(0, 480, 420, 40).rock(0, 520, 300, 40); // pad 1's ground; the ledge, a corbel off the left wall
  c.pad(20, FLOOR, 400);
  c.things.start1 = [200, FLOOR - 51];
  c.things.start2 = [200, 480 - 51];
  return c.gate(540, 0, FLOOR);
}
/** The far turn: the last gate, then a rest pad against the right wall. */
const turn = (c: Course) => c.gate(7160, 0, FLOOR).rock(7220, FLOOR, 460, BASE - FLOOR).pad(7260, FLOOR, 400);

const courses: Course[] = [];

/*
 * Each course is laid out by hand on the same frame (start, gates, mid pad, turn). The rules that keep it flyable
 * (courseProblems): every gap is 180 px or more, or closed. So a free island keeps 180 px of sky above it and 180 px of
 * air below it (floor tops are at 720 at most: an island's underside at 540 at most); two islands are either 180 px apart
 * up and down, or 200 px apart sideways. Too little room means moving, thinning or dropping the island.
 */
const FRAME_GATES = [1480, 2520, 3440, 4380, 5240, 6200];

/** A course: start, rolling floor (`hs`, steps of at most 60), the hand-laid rock, the mid rest pad on a hilltop, the turn. */
function course(file: string, name: string, biome: string, seed: number, hs: number[], lay: (c: Course) => Course, pond?: [number, number, number]) {
  const c = start(new Course(file, name, biome)).roll(460, 7220, hs, seed, pond ? [[pond[0] - 80, pond[1] + 80]] : []);
  if (pond) c.pond(...pond).scene('fish', pond[0] - 10, BASE - pond[2] - 40); // on the bank, the line over the water
  FRAME_GATES.forEach(x => c.gate(x, 0, FLOOR));
  c.hill(3560, [40, 60], [520, 120], [40, 60]).pad(3620, FLOOR - 120, 400);
  return turn(lay(c));
}

// 1 plains, Tallgrass Run: open and rolling. Free islands with wide sky and air, one floating arch, a few mounds, a pond.
// No columns, wind, birds or weather.
courses.push(course('race-plains', 'Tallgrass Run', 'plains', 1, [20, 40, 60, 40, 0, 30, 50, 20], c => c
  .island(760, 360, 260).hill(1100, [60, 40], [160, 100], [60, 40])
  .arch(1800, 420, 300)
  .island(2700, 240, 220).island(3120, 460, 200, 1)
  .island(3640, 200, 300)
  .island(4560, 300, 420, 3)
  .hill(5400, [80, 60], [200, 140], [80, 60]).island(5800, 260, 240)
  .island(6420, 420, 240, 1).island(6860, 200, 180)
  .scene('cheer', 640, FLOOR).scene('campfire', 1240, FLOOR).scene('edgeR', 1020, 360).scene('chat', 2420, FLOOR)
  .scene('point', 3300, FLOOR).scene('edgeL', 4560, 300).scene('tree', 5500, FLOOR - 140).scene('cheer', 7100, FLOOR),
  [5040, 5160, 30]));

// 2 jungle, Liana Line: weaving between staggered islands, high and low, three a screen; one thick hanging rock over the
// mid pad; a bird high over the clearing.
// high islands at y 180-220 (two rows, undersides at 300 at most), low ones at 480-500 (one row): always 180 apart up and down
const hi = (c: Course, x: number, w = 200, y = 200) => c.island(x, y, w), lo = (c: Course, x: number, w = 200, y = 480) => c.island(x, y, w, 1);
courses.push(course('race-jungle', 'Liana Line', 'jungle', 2, [40, 0, 60, 30, 60, 20, 50], c => {
  hi(c, 640, 200, 220); lo(c, 900, 180, 500); hi(c, 1160, 220, 180);
  lo(c, 1660, 220); hi(c, 1920, 160, 200); lo(c, 2180, 200, 500);
  hi(c, 2640, 180, 180); lo(c, 2880, 160); hi(c, 3140, 180, 220);
  c.hang(3700, 160, 380);
  lo(c, 4500, 200, 500); hi(c, 4760, 220, 180);
  hi(c, 5380, 180, 220); lo(c, 5640, 220); hi(c, 5900, 160, 200);
  lo(c, 6360, 180, 500); hi(c, 6620, 200, 180); lo(c, 6880, 160);
  return c.bird(200, [5400, 100], [6100, 100])
    .scene('cheer', 640, FLOOR).scene('tree', 3500, FLOOR).scene('campfire', 2440, FLOOR).scene('edgeR', 1100, 480)
    .scene('chat', 4300, FLOOR).scene('point', 5300, FLOOR).scene('edgeL', 6360, 480).scene('cheer', 7100, FLOOR);
}));

// 3 desert, Sun Gully: two mesas, a cliff with an overhang, two floating arches; a headwind high over the middle
courses.push(course('race-desert', 'Sun Gully', 'desert', 3, [60, 20, 60, 40, 0, 60, 30], c => c
  .arch(800, 420, 300)
  .hill(1700, [60, 160], [300, 320], [60, 160]).island(2200, 200, 180, 1)
  .hill(2640, [200, 360]).rock(2840, 380, 200, 40).rock(2840, 420, 120, 40) // the cliff and its overhang
  .island(3600, 200, 260)
  .arch(4600, 460, 300)
  .hill(5420, [60, 140], [260, 300], [60, 140]).island(5960, 200, 140, 1)
  .island(6400, 320, 260).hill(6800, [60, 40], [120, 80])
  .blow(2600, 0, 2600, 180, -180, 0)
  .scene('cheer', 640, FLOOR).scene('campfire', 1300, FLOOR).scene('edgeL', 1760, 420).scene('point', 2400, FLOOR)
  .scene('edgeR', 3040, 380).scene('chat', 4300, FLOOR).scene('tree', 6000, FLOOR).scene('cheer', 7100, FLOOR)));

// 4 winter, Icicle Alley: hanging ice rock of all lengths, ice islands between, a frozen pond with an angler
courses.push(course('race-winter', 'Icicle Alley', 'winter', 4, [30, 60, 0, 50, 20, 60, 40], c => c
  .hang(680, 140, 420).hang(1060, 120, 300)
  .hang(1700, 100, 260).island(2020, 300, 180, 1)
  .hang(2660, 160, 440).hang(3040, 120, 300)
  .hang(3700, 60, 200).hang(4000, 60, 240)
  .hang(4500, 120, 380).island(4840, 260, 220)
  .hang(5400, 140, 420).hang(5760, 100, 300)
  .island(6400, 420, 200, 1).hang(6820, 140, 400)
  .scene('cheer', 640, FLOOR).scene('campfire', 1400, FLOOR).scene('edgeR', 2200, 300).scene('chat', 4300, FLOOR)
  .scene('point', 5100, FLOOR).scene('edgeL', 6400, 420).scene('tree', 6000, FLOOR).scene('cheer', 7100, FLOOR),
  [2140, 2360, 40]));

// 5 volcano, Cinder Chase: the tightest. Stacked pairs of islands (three lanes of 180), hanging rock facing a mound with
// 180 between, one pillar, two hot vents (updrafts).
// a stacked pair: three lanes of 180 at least (above, between, below the lower one's underside at 540 at most)
const pair = (c: Course, x: number, up = 180, down = 400, w = 220) => c.island(x, up, w, 1).island(x + 20, down, w - 20, 1);
courses.push(course('race-volcano', 'Cinder Chase', 'volcano', 5, [50, 60, 20, 60, 0, 60, 40, 30], c => {
  pair(c, 700, 200, 460, 240); c.island(1160, 300, 200, 1);
  c.hang(1760, 140, 300).hill(1700, [60, 100], [260, 240], [60, 100]); pair(c, 2200, 180, 420, 200);
  pair(c, 2660, 190, 500, 220); c.hang(3100, 120, 340);
  c.island(3620, 200, 280);
  c.hang(4560, 160, 320).hill(4500, [60, 100], [280, 220], [60, 100]); c.island(5000, 240, 140, 1);
  pair(c, 5400, 200, 440, 240); c.hill(5860, [40, 200], [120, 340], [40, 200]);
  c.hang(6400, 140, 400); pair(c, 6760, 180, 480, 200);
  return c.blow(1240, 560, 120, 180, 0, -500).blow(5700, 560, 100, 160, 0, -500)
    .scene('cheer', 640, FLOOR).scene('campfire', 1400, FLOOR).scene('edgeR', 920, 400).scene('point', 2600, FLOOR)
    .scene('chat', 4300, FLOOR).scene('tree', 6200 - 120, FLOOR).scene('edgeL', 6780, 400).scene('cheer', 7100, FLOOR);
}));

const args = process.argv.slice(2), out = args.shift() ?? 'races', only = new Set(args);
mkdirSync(out, { recursive: true });
for (const c of courses) {
  if (only.size && !only.has(c.file)) continue;
  writeFileSync(`${out}/${c.file}.tmj`, JSON.stringify(c.toTiled(), null, 1) + '\n');
  console.log(`wrote   ${out}/${c.file}.tmj`);
}
