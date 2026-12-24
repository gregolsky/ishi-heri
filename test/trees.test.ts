import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { newWorld, stepWorld } from '../src/core/world';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { treeProblems } from '../src/level/validate';
import { fruitPilot, type Aim } from './autopilot';
import { T } from './helpers';

const files = LEVEL_FILES.map(f => f.split('/').pop()!.replace('.tmj', ''));
const first = files.indexOf('07-stone-and-tree');

// user, 2026-12-24: stamina no longer comes back in full by resting, so every level from 07 on has a stone and a tree
describe('the stone and the tree', () => {
  it('every level from 07 on has both, the ones before neither, and they pass the tree rules', () => {
    LEVELS.forEach((lv, i) => {
      expect(!!lv.tree && !!lv.stone, files[i]).toBe(i >= first);
      expect(treeProblems(lv, T), files[i]).toEqual([]);
    });
  });

  // coordinator's play test: prove it at a human's precision, not with one perfect throw
  const aims: Aim[] = [{ dx: -25, vx: -40, vy: 40 }, { dx: 25, vx: 40, vy: -40 }, { dx: 25, vx: -40, vy: 40 }, { dx: -25, vx: 40, vy: -40 }];
  describe.each(LEVELS.slice(first).map((lv, k) => [files[first + k]!, lv] as const))('%s: from the start, a pilot fetches a fruit with the stone', (_, lv) => {
    it.each(aims.map(a => [JSON.stringify(a), a] as const))('letting go off by %s', (_, aim) => {
      const w = newWorld(lv, ['hero-b'], T), c = w.copters[0]!, systems = hostSystems([0]);
      c.stamina = 40;
      let eaten = -1, crashes = 0;
      for (let k = 0; k < 90 / T.dt && eaten < 0; k++) {
        stepWorld(w, { 0: fruitPilot(w, c, aim) }, systems);
        for (const e of w.events) { if (e.type === 'fruitEaten') eaten = w.t; if (e.type === 'crash') crashes++; }
      }
      expect({ eaten: eaten >= 0, crashes }).toEqual({ eaten: true, crashes: 0 });
    });
  });
});
