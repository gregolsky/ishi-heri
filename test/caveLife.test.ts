import { describe, expect, it } from 'vitest';
import { axolotlReach, homesOf, lifeAt, MOST_ON_SCREEN, SCARE, type Critter } from '../src/app/caveLife';
import type { SpriteSet } from '../src/app/sprites';
import { surfaceAt } from '../src/core/water';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';

const caves = LEVELS.filter(l => l.biome === 'caves');
const TIMES = Array.from({ length: 40 }, (_, i) => i * 7.3);
// the axolotls' real size, from the sprites as drawn
const manifest = Object.values(import.meta.glob('../public/sprites/manifest.json', { import: 'default', eager: true }))[0] as SpriteSet['m'];
const AXO = axolotlReach({ m: manifest, sheets: [] });

describe('cave life', () => {
  it('there are cave maps to live in', () => expect(caves.length).toBeGreaterThanOrEqual(7));

  it('walkers are on the rock surface (rock under their feet, open dry air over them), never on a landing strip; axolotls in their water', () => {
    const bad: string[] = [];
    for (const l of caves) {
      const solid = (x: number, y: number) => l.solids.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      const wet = (x: number, y: number) => l.water.some(w => x >= w.x && x <= w.x + w.w && y >= Math.min(w.y, w.rise?.to ?? w.y) && y <= w.y + w.h);
      for (const t of [...TIMES, ...l.water.map(w => (w.rise ? w.rise.delay + (w.y - w.rise.to) / w.rise.speed + 1 : 0))]) for (const c of lifeAt(l, t, [], false, AXO)) {
        const at = `${l.name} ${c.kind} ${c.x},${c.y} t=${t}`;
        if (c.kind === 'axolotl') { // its whole picture, either way it faces: under the surface as it stands now, above the bed, clear of rock
          const h = homesOf(l, AXO).find(h => h.swim && Math.abs(h.swim.y - c.y) <= 3 && c.x >= h.swim.a - 1 && c.x <= h.swim.b + 1), w = l.water[h?.swim?.pool ?? -1];
          const half = Math.max(AXO.l, AXO.r), box = { x: c.x - half, y: c.y - AXO.u, w: 2 * half, h: AXO.u + AXO.d };
          if (!w || box.y <= surfaceAt(w, t) || box.y + box.h >= w.y + w.h || box.x < w.x || box.x + box.w > w.x + w.w) bad.push(`${at}: out of its water`);
          if (l.solids.some(r => r.x < box.x + box.w && r.x + r.w > box.x && r.y < box.y + box.h && r.y + r.h > box.y)) bad.push(`${at}: in rock`);
          continue;
        }
        for (const p of [c, ...(c.body ?? [])]) {
          const side = Math.round(p.ang / (Math.PI / 2)) % 4, [nx, ny] = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as const)[side]!;
          if (!solid(p.x - nx * 2, p.y - ny * 2) || solid(p.x + nx * 6, p.y + ny * 6) || wet(p.x + nx * 6, p.y + ny * 6)) bad.push(`${at}: off the rock`);
          if (l.caves.some(cv => p.x > cv.x - 20 && p.x < cv.x + cv.w + 20 && Math.abs(p.y - cv.floor) < 30)) bad.push(`${at}: on a landing strip`);
          if ((l.torches ?? []).some(tc => Math.hypot(tc.x - p.x, tc.y - 20 - p.y) < 50)) bad.push(`${at}: at a torch`);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('is the same on every computer and every reload: a pure function of the level and the clock', () => {
    for (const l of caves) for (const t of [0, 12.5, 99]) expect(JSON.stringify(lifeAt(l, t, [{ x: 500, y: 500 }]))).toBe(JSON.stringify(lifeAt(l, t, [{ x: 500, y: 500 }])));
  });

  it('walks smoothly: nothing jumps between frames at 60 Hz with no copter near', () => {
    for (const l of caves) {
      let prev = lifeAt(l, 0, []), worst = 0;
      for (let n = 1; n < 60 * 60; n++) {
        const cur = lifeAt(l, n / 60, []);
        cur.forEach((c, i) => { worst = Math.max(worst, Math.hypot(c.x - prev[i]!.x, c.y - prev[i]!.y)); });
        prev = cur;
      }
      expect(worst, l.name).toBeLessThanOrEqual(2);
    }
  });

  it('a copter near: walkers scuttle away along their rock and come back when it has gone; axolotls dart off or turn to look', () => {
    let moved = 0, looked = 0;
    for (const l of caves) for (const t of [3, 40, 77]) {
      const calm = lifeAt(l, t, []);
      calm.forEach((c, i) => {
        const near = { x: c.x + 30, y: c.y - 20 }, scared = lifeAt(l, t, [near])[i]!, gone = lifeAt(l, t, [{ x: c.x + SCARE * 3, y: c.y }])[i]!;
        expect(gone).toEqual(c);
        if (Math.hypot(scared.x - near.x, scared.y - near.y) > Math.hypot(c.x - near.x, c.y - near.y) + 5) moved++;
        else if (c.kind === 'axolotl' && scared.dir === 1) looked++;
      });
    }
    expect(moved).toBeGreaterThan(20);
    expect(looked).toBeGreaterThan(0);
  });

  it('is sparse: at most 5 on any screen, centipedes rare (at most two a map)', () => {
    for (const l of caves) {
      expect(homesOf(l).filter(h => h.kind === 'centipede').length, l.name).toBeLessThanOrEqual(2);
      for (const t of [0, 30, 60]) {
        const cs = lifeAt(l, t, []);
        for (let x = 0; x < l.width; x += 240) for (let y = 0; y < l.height; y += 135) {
          const n = cs.filter((c: Critter) => c.x >= x && c.x < x + 960 && c.y >= y && c.y < y + 540).length;
          expect(n, `${l.name} view ${x},${y}`).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  it('a centipede in most caves, near a landing place where the lantern passes', () => {
    const with1 = caves.filter(l => homesOf(l).some(h => h.kind === 'centipede'));
    expect(with1.length).toBeGreaterThanOrEqual(Math.ceil(caves.length * 0.7));
  });
  it('no screen ever shows more than MOST_ON_SCREEN creatures, wherever they are on their rounds', () => {
    for (const l of caves) {
      for (let t = 0; t < 120; t += 0.5) {
        const cs = lifeAt(l, t, []);
        // the fullest screen has some creature on its left edge and some on its top edge
        for (const a of cs) for (const b of cs) expect(cs.filter(c => c.x >= a.x && c.x < a.x + 960 && c.y >= b.y && c.y < b.y + 540).length, `${l.name} t=${t}`).toBeLessThanOrEqual(MOST_ON_SCREEN);
      }
    }
  }, 60000);
  it('only in the caves', () => {
    for (const l of [...LEVELS.filter(l => l.biome !== 'caves'), ...RACES]) expect(homesOf(l), l.name).toEqual([]);
  });

  it('reduced motion: each stays on its spot, whatever the clock or a copter', () => {
    for (const l of caves) {
      const a = lifeAt(l, 0, [], true);
      expect(lifeAt(l, 55.5, [{ x: a[0]!.x, y: a[0]!.y }], true)).toEqual(a);
    }
  });
});
