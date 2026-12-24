import { describe, expect, it } from 'vitest';
import { follow, followPair, type View } from '../src/app/camera';
import { copterBoxes, hudBoxes, lookedFor, pairBoxes } from '../src/app/debugRender';
import { FLY_HINT, REST_HINT, REST_TREE_HINT, STONE_HINT } from '../src/app/hints';
import { HintSpot, placeHint } from '../src/app/hintPlace';
import { overlaps } from '../src/core/geom';
import { newWorld, type World } from '../src/core/world';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { T } from './helpers';

const alone = (w: World): View => { const c = w.copters[0]!; return follow({ x: 0, y: 0, w: 960, h: 540 }, c, w.level, 1); };
const forTwo = (w: World): View => { let v: View = { x: 0, y: 0, w: 960, h: 540, z: 1 }; for (let i = 0; i < 1200; i++) v = followPair(v, w); return v; };
/** Everything a hint must not lie on, and does it fit the screen. */
const clear = (w: World, v: View, box: ReturnType<typeof placeHint>, name: string) => {
  for (const r of [...copterBoxes(w, v), ...lookedFor(w, v)]) expect(overlaps(box, r), `${name}: ${JSON.stringify(box)} on ${JSON.stringify(r)}`).toBe(false);
  expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= 960 && box.y + box.h <= 540, name).toBe(true);
};
const TREES = LEVELS.filter(l => l.tree && l.stone).map(l => [l.name, l] as const);
const HINTS = [FLY_HINT, STONE_HINT, REST_HINT, REST_TREE_HINT];
/** With a passenger at every cave, one copter parked by the stone at its side `dx`. */
function parked(lv: (typeof LEVELS)[number], dx: number, crew = 1) {
  const w = newWorld(lv, ['a', 'b'].slice(0, crew), T), s = w.stone!;
  w.passengers = lv.caves.map((c, i) => ({ id: i, from: c.n, to: 1, weight: 'light', state: 'waiting', copter: null, x: c.x + c.w / 2, y: c.floor, vx: 0, vy: 0, air: 9, value: T.fare.start, back: 0 }));
  Object.assign(w.copters[0]!, { x: s.x + dx, y: s.y + T.stone.h / 2 - T.copter.h / 2, ground: true });
  return w;
}

describe('where a hint goes', () => {
  it('there are tree levels to look at', () => expect(TREES.length).toBeGreaterThan(20));
  it.each(TREES)('%s: parked at the stone, clear of copters, tree, stone, passengers and the display, alone and for two', (name, lv) => {
    for (const dx of [-60, 0, 60]) for (const lines of HINTS) {
      const w = parked(lv, dx), v = alone(w), d = hudBoxes(w, 0), box = placeHint(lines, [...copterBoxes(w, v), ...lookedFor(w, v)], d, null, 108);
      clear(w, v, box, name); for (const r of d) expect(overlaps(box, r), name).toBe(false);
      const p = parked(lv, dx, 2), pv = forTwo(p), pd = pairBoxes(p), under = pd.at(-1)!.y + pd.at(-1)!.h + 14, things = [...copterBoxes(p, pv), ...lookedFor(p, pv)];
      const both = placeHint(lines, things, pd, null, under); clear(p, pv, both, `${name}, two`); for (const r of pd) expect(overlaps(both, r), name).toBe(false);
    }
  });
  it.each(RACES.map(l => [l.name, l] as const))('%s: both racers\' own rest hints keep off the copters, the display and one another', (name, lv) => {
    const w = newWorld(lv, ['a', 'b'], T), v = forTwo(w), d = pairBoxes(w), things = [...copterBoxes(w, v), ...lookedFor(w, v)];
    const a = placeHint(REST_HINT, things, d, 0, 150), b = placeHint(REST_HINT, things, [...d, a], 1, 150);
    clear(w, v, a, name); clear(w, v, b, name); expect(overlaps(a, b)).toBe(false); for (const r of d) expect(overlaps(b, r)).toBe(false);
  });
  it('one of two pilots\' own is at their own side while there is room', () => { expect(placeHint(REST_HINT, [], [], 0, 150).x).toBe(12); const r = placeHint(REST_HINT, [], [], 1, 150); expect(r.x + r.w).toBe(948); });
  it('stays put while it shows, giving way to what comes behind it; the next hint is placed anew', () => {
    const s = new HintSpot(), first = s.update(REST_HINT, [], [], null, 108, T.dt)!.box, on = [{ ...first }];
    for (let i = 0; i < 60; i++) expect(s.update([...REST_HINT], on, [], null, 108, T.dt)!.box).toBe(first);
    expect(s.update(REST_HINT, on, [], null, 108, T.dt)!.solid).toBe(0.5);
    expect(s.update(null, on, [], null, 108, T.dt)).toBeNull();
    expect(overlaps(s.update(REST_HINT, on, [], null, 108, T.dt)!.box, first)).toBe(false);
  });
});
