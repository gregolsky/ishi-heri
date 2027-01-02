import { describe, expect, it } from 'vitest';
import { asleep, Bats, batsFor, BAT_REST, BAT_WAKE } from '../src/app/bats';
import { decorFor, type Decor } from '../src/app/decor';
import { trackOf } from '../src/app/music';
import { keepLook, lightTorches, torchAt, TORCH_REACH, TORCH_SIGHT, SLOW_FRAME, type TorchState } from '../src/app/terrain/caveLight';
import { textWidth, LETTERS } from '../src/app/bubble';
import { toRoman } from '../src/app/roman';
import type { Rect } from '../src/core/geom';

/** The stop signs as the bake puts them (tools/terrain/surface.mjs: a slab at each pad's left end). */
const signRects = (level: Level): Rect[] => level.caves.map(c => { const w = textWidth(toRoman(c.n)) + 14, h = LETTERS.I!.length + 18; return { x: Math.round(c.x + 6), y: c.floor - h, w, h }; });
import { ACTOR_LAYERS, fruitSprite, treeSprite } from '../src/app/worldLook';
import type { Manifest } from '../src/app/sprites';
import { testLevel, type Level } from '../src/core/level';
import { LEVEL_CODES } from '../src/level/codes';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { pictureProblems, RULES, validateLevel } from '../src/level/validate';
import { decodePng } from './png';
import { T } from './helpers';

const cave = LEVELS.find(l => l.name === 'Glow Cave')!, CAVE_BACK = `../public/terrain/${LEVEL_FILES[LEVELS.indexOf(cave)]!.split('/').pop()!.replace('.tmj', '')}-back.png`;

describe('the caves', () => {
  it('seven levels after the volcano, from 31 Glow Cave to the last, Mountain Heart, each with the level code it always had', () => {
    const at = LEVEL_FILES.findIndex(f => f.endsWith('/31-glow-cave.tmj'));
    expect(LEVELS.slice(at, at + 7).map(l => [l.biome, l.name])).toEqual(['Glow Cave', 'The Low Road', 'Black Lake', 'Crystal Well', 'Spider Hall', 'Rising Dark', 'Mountain Heart'].map(n => ['caves', n]));
    expect([LEVELS[at - 1]!.name, at + 7]).toEqual(['Caldera', LEVELS.length]);
    expect(LEVEL_CODES.slice(at, at + 7)).toEqual(['LANTERN', 'PILLAR', 'GLOOM', 'CRYSTAL', 'SPIDER', 'FLOOD', 'QUARTZ']);
    expect(LEVEL_FILES.some(f => f.includes('/trials/'))).toBe(false);
    expect(LEVELS).toHaveLength(42);
    expect(LEVEL_CODES).toHaveLength(42);
  });
  it('is a sound level, its torches and landmarks on the rock', () => expect(validateLevel(cave, T)).toEqual([]));
});

describe('placing the caves\' pictures (validator)', () => {
  const lv = (torches: Level['torches'], marks: Level['marks'] = []): Level => testLevel({ solids: [{ x: 0, y: 400, w: 600, h: 100 }, { x: 200, y: 100, w: 100, h: 100 }], caves: [{ n: 1, x: 400, w: 150, floor: 400 }], torches, marks });
  it('takes a rock top, a side, and an underside for a crystal', () => {
    expect(pictureProblems(lv([{ x: 100, y: 400, lit: true }, { x: 300, y: 150, lit: false }], [{ kind: 'crystal', x: 250, y: 200 }, { kind: 'mushroom', x: 50, y: 400 }]))).toEqual([]);
  });
  it('refuses one inside rock, in the air, a torch hanging, and anything on a landing strip', () => {
    const out = pictureProblems(lv([{ x: 100, y: 450, lit: true }, { x: 100, y: 300, lit: true }, { x: 250, y: 200, lit: true }, { x: 450, y: 400, lit: true }], [{ kind: 'mushroom', x: 250, y: 200 }]));
    expect(out).toEqual([
      'torch at 100,450 is inside rock', 'torch at 100,300 stands on no rock (a top or a side)', 'torch at 250,200 stands on no rock (a top or a side)',
      'torch at 450,400 is on landing strip 1', 'mushroom at 250,200 stands on no rock (a top or a side)',
    ]);
  });
});

describe('every landing place in the caves has its torch (validator)', () => {
  const lv = (torches: Level['torches']): Level => testLevel({ biome: 'caves', solids: [{ x: 0, y: 400, w: 900, h: 100 }], caves: [{ n: 1, x: 400, w: 150, floor: 400 }], torches });
  it('wants a torch within reach of each strip, in the caves only', () => {
    expect(pictureProblems(lv([{ x: 400 - RULES.torchToStrip, y: 400, lit: false }]))).toEqual([]);
    expect(pictureProblems(lv([{ x: 550 + RULES.torchToStrip + 1, y: 400, lit: false }]))).toEqual([`landing strip 1 has no torch within ${RULES.torchToStrip} px to light it`]);
    expect(pictureProblems({ ...lv([]), biome: 'plains' })).toEqual([]);
  });
  it('a lit torch that near lights a good piece of the strip: its clear pool reaches 80 px or more into it', () => {
    expect(TORCH_SIGHT - RULES.torchToStrip).toBeGreaterThanOrEqual(80);
    expect(pictureProblems(cave)).toEqual([]);
  });
});

describe('torches', () => {
  const at = (x: number, y: number, lit = false): TorchState => ({ x, y, lit, flare: 0, wall: 0, sink: 0 });
  it('an unlit one catches fire when a lantern comes within reach, and stays lit after it has gone', () => {
    const t = [at(500, 400)];
    lightTorches(t, [{ x: 500 + TORCH_REACH + 10, y: 364 }], 0.016);
    expect(t[0]!.lit).toBe(false);
    lightTorches(t, [{ x: 500 + TORCH_REACH - 10, y: 364 }], 0.016);
    expect(t[0]).toMatchObject({ lit: true, flare: 1 });
    for (let i = 0; i < 300; i++) lightTorches(t, [], 0.016);
    expect(t[0]).toMatchObject({ lit: true, flare: 0 });
  });
  it('stands on a floor, or on a peg out of a wall\'s face', () => {
    const solids = [{ x: 0, y: 400, w: 300, h: 100 }, { x: 300, y: 0, w: 100, h: 500 }];
    expect(torchAt({ solids }, { x: 100, y: 400, lit: false })).toMatchObject({ x: 100, y: 400, wall: 0 });
    expect(torchAt({ solids }, { x: 400, y: 200, lit: false })).toMatchObject({ x: 412, wall: 1 }); // the rock on its left
    expect(torchAt({ solids }, { x: 300, y: 200, lit: false })).toMatchObject({ x: 288, wall: -1 });
  });
});

describe('bats', () => {
  const roost: Decor = { kind: 'roost', x: 500, y: 100, left: 500, right: 500, v: 3, mount: 'ceiling' };
  const level = cave;
  it('hang in their roost, one per v, side by side', () => {
    const bs = batsFor([roost]);
    expect(bs).toHaveLength(3);
    expect(bs.every(asleep)).toBe(true);
    expect(new Set(bs.map(b => b.home.x)).size).toBe(3);
  });
  it('a copter near wakes them; they fly off, then each settles on its own spot again', () => {
    const b = new Bats();
    b.update(level, [roost], [{ x: 2000, y: 2000, dead: 0 }], 0.016);
    expect(b.bats.every(asleep)).toBe(true);
    b.update(level, [roost], [{ x: 500, y: 100 + BAT_WAKE - 20, dead: 0 }], 0.016);
    expect(b.bats.some(x => !asleep(x))).toBe(true);
    for (let i = 0; i < 60 * 30; i++) b.update(level, [roost], [], 1 / 60);
    expect(b.bats.every(asleep)).toBe(true);
    expect(b.bats.map(x => [x.x, x.y])).toEqual(b.bats.map(x => [x.home.x, x.home.y]));
  });
  it('a roost just woken sleeps on a while before a copter can wake it again', () => {
    const b = new Bats(), near = [{ x: 500, y: 200, dead: 0 }];
    b.update(level, [roost], near, 0.016);
    for (let i = 0; i < 60 * 30; i++) b.update(level, [roost], [], 1 / 60); // all home, the rest long over
    b.update(level, [roost], near, 0.016);
    for (let i = 0; i < 60 * (BAT_REST - 1); i++) b.update(level, [roost], [], 1 / 60);
    expect(b.bats.some(x => !asleep(x))).toBe(true); // still out: woken once, not thrown about again
  });
});

describe('what reads in the light', () => {
  it('a stop sign reads once light falls on it: its numeral stands out from its slab', async () => {
    // the baked slab and its numeral differ enough to read at any light: contrast 4.5 at least
    const back = await decodePng(await (import.meta.glob<string>('../public/terrain/*-back.png', { query: '?inline', import: 'default' })[CAVE_BACK]!)());
    const lum = ([r, g, b]: [number, number, number]) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    for (const r of signRects(cave)) {
      const ls: number[] = [];
      for (let y = r.y + 7; y < r.y + r.h - 4; y++) for (let x = r.x + 7; x < r.x + r.w - 7; x++) if (back.alpha(x, y) > 200) ls.push(lum(back.rgb(x, y)));
      ls.sort((a, b) => a - b);
      const ink = ls[Math.floor(ls.length * 0.05)]!, slab = ls[Math.floor(ls.length * 0.6)]!;
      expect((slab + 0.05) / (ink + 0.05), `sign at ${r.x}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('drawing order in the caves', () => {
  it('decor goes behind passengers and copters: none of it in front', () => {
    expect(ACTOR_LAYERS.indexOf('back')).toBeLessThan(ACTOR_LAYERS.indexOf('passengers'));
    expect(decorFor(cave).filter(d => d.front)).toEqual([]);
  });
  it('nothing grows on a landing strip or a sign', () => {
    const signs = signRects(cave), onPad = (d: Decor) => cave.caves.some(c => Math.abs(d.y - c.floor) < 2 && d.x >= c.x - 10 && d.x <= c.x + c.w + 10);
    expect(decorFor(cave).filter(d => d.mount !== 'roof' && d.mount !== 'inside' && (onPad(d) || signs.some(r => d.x >= r.x - 20 && d.x <= r.x + r.w + 20 && Math.abs(d.y - (r.y + r.h)) < 2))).map(d => `${d.kind} ${d.x},${d.y}`)).toEqual([]);
  });
  it('the landmarks are the level\'s own: big crystals standing or hanging, giant mushrooms', () => {
    const marks = decorFor(cave).filter(d => d.kind === 'geode' || (d.kind === 'bigshroom' && cave.marks!.some(m => m.x === d.x)));
    expect(marks.map(d => [d.kind, d.x, d.mount]).sort()).toEqual([['bigshroom', 1600, 'floor'], ['bigshroom', 650, 'floor'], ['geode', 1900, 'ceiling'], ['geode', 560, 'floor']].sort());
  });
});

describe('the caves\' fruit tree', () => {
  const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
  const sheets = import.meta.glob<string>('../public/sprites/*.png', { query: '?inline', import: 'default' });
  const id = treeSprite('caves'), s = m.sprites[id]!, a = s.anims.idle!;
  /** Each distinct frame of the mushroom, as "is (x, y) from its anchor solid". */
  const frames = async () => {
    const px = await decodePng(await sheets[`../public/sprites/${m.sheets[a.sheet]}`]!());
    const seen = new Set<string>();
    return a.frames.filter(f => !seen.has(`${f.x},${f.y}`) && seen.add(`${f.x},${f.y}`)).map(f => ({ f, solid: (x: number, y: number) =>
      x >= -f.ax && y >= -f.ay && x < f.w - f.ax && y < f.h - f.ay && px.alpha(f.x + f.ax + x, f.y + f.ay + y) > 128 }));
  };
  it('is a mushroom sprite with tree-a\'s fruit points and foot, moving only a little', () => {
    expect(id).toBe('shroom');
    expect(s.fruit).toEqual(m.sprites['tree-a']!.fruit);
    const sink = (k: string) => (m.sprites[k] as { sink?: number }).sink;
    expect(sink(id)).toBe(sink('tree-a'));
    expect(a.frames.length).toBe(28);
    expect(new Set(a.frames.map(f => `${f.x},${f.y}`)).size, 'repeated frames share one image').toBeLessThanOrEqual(8);
  });
  it('its cap covers the canopy the rules use and every fruit point', async () => {
    const c = T.tree.canopy;
    for (const { solid } of await frames()) {
      expect(solid(0, -T.tree.height + 6), 'the top of the crown').toBe(true);
      for (const x of [-c.w / 2 + 4, 0, c.w / 2 - 4]) expect(solid(x, -T.tree.height + c.h - 4), `cap at ${x}`).toBe(true);
      for (const [x, y] of s.fruit!) expect(solid(x, y), `fruit at ${x},${y}`).toBe(true);
    }
  });
  it('its stem is joined to its cap: an unbroken solid path from the roots to the top of the crown, and it stands on the ground', async () => {
    for (const { f, solid } of await frames()) {
      const ground: [number, number][] = [];
      for (let y = -4; y < 0; y++) for (let x = -f.ax; x < f.w - f.ax; x++) if (solid(x, y)) ground.push([x, y]);
      expect(ground.length, 'solid pixels in the rows over the foot').toBeGreaterThan(0);
      const key = (x: number, y: number) => (y + f.ay) * f.w + x + f.ax, seen = new Set(ground.map(([x, y]) => key(x, y)));
      let top = 0;
      for (const q = [...ground]; q.length;) {
        const [x, y] = q.pop()!; top = Math.min(top, y);
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) if (solid(nx, ny) && !seen.has(key(nx, ny))) { seen.add(key(nx, ny)); q.push([nx, ny]); }
      }
      expect(top, 'the highest pixel reached from the roots').toBe(-f.ay);
    }
  });
  it('its fruit is ringed pale in the caves, the same fruit everywhere else', () => {
    expect(fruitSprite('caves')).toBe('fruit-cave');
    expect(fruitSprite('plains')).toBe('fruit');
    const [r, p] = ['fruit-cave', 'fruit'].map(k => m.sprites[k]!.anims.still!.frames[0]!);
    expect([r!.w, r!.h, r!.ax, r!.ay]).toEqual([p!.w + 2, p!.h + 2, p!.ax + 1, p!.ay + 1]);
  });
});

describe('the light\'s fallback', () => {
  it('keeps the full look while the median frame holds, and simplifies it when it does not', () => {
    expect(keepLook(Array(90).fill(16.7))).toBe(true);
    expect(keepLook([...Array(40).fill(40), ...Array(50).fill(16.7)])).toBe(true);
    expect(keepLook(Array(90).fill(SLOW_FRAME + 9))).toBe(false);
  });
});
