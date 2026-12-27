import { describe, expect, it } from 'vitest';
import { bubbleSize, popScale, POP, textWidth } from '../src/app/bubble';
import { placeBubbles } from '../src/app/bubblePlace';
import { toRoman } from '../src/app/roman';
import { hudBoxes } from '../src/app/debugRender';
import { bubbleOf, MOOD } from '../src/app/look';
import { testLevel } from '../src/core/level';
import { newWorld, type Passenger } from '../src/core/world';
import { T } from './helpers';
import { LEVELS } from '../src/level/levels';

describe('stop numbers as Roman numerals', () => {
  it('converts every stop count the levels use, and beyond', () => {
    const most = Math.max(...LEVELS.map(l => l.caves.length));
    expect(most).toBeLessThanOrEqual(12);
    expect([...Array(15)].map((_, i) => toRoman(i + 1))).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV']);
    expect(toRoman(40)).toBe('XL');
    expect(toRoman(49)).toBe('XLIX');
  });
  it('the cloud widens with the numeral', () => {
    expect(textWidth('VIII')).toBeGreaterThan(textWidth('I'));
    expect(bubbleSize('VIII').w).toBeGreaterThan(bubbleSize('I').w);
    expect(bubbleSize('VIII').h).toBe(bubbleSize('I').h);
  });
  it('pops up from half size, overshoots, and settles at full size', () => {
    expect(popScale(0)).toBe(0.5);
    expect(Math.max(...[0.05, 0.1, 0.12, 0.15].map(popScale))).toBeGreaterThan(1);
    expect(popScale(POP)).toBe(1);
  });
});

describe('bubble placement', () => {
  const view = { x: 0, y: 0, w: 960, h: 540 }, { w, h } = bubbleSize('II');
  const inView = (b: { x: number; y: number; w: number; h: number }) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 960 && b.y + b.h <= 540;
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  it('goes above the head, clear of the face', () => {
    const [b] = placeBubbles([{ ax: 400, ay: 300, w, h }], view);
    expect(b!.y + b!.h).toBeLessThanOrEqual(300);
    expect(Math.abs(b!.x + b!.w / 2 - 400)).toBeLessThan(w);
  });
  it('stays on screen at the edges, beside the head when there is no room above', () => {
    for (const [ax, ay] of [[2, 300], [958, 300], [400, 20], [5, 10], [955, 535]] as const) {
      const [b] = placeBubbles([{ ax, ay, w, h }], view);
      expect(inView(b!), `${ax},${ay}`).toBe(true);
      expect(overlap(b!, { x: ax - 14, y: ay, w: 28, h: 30 }), `${ax},${ay}: over the face`).toBe(false);
    }
  });
  it('bug: clouds of passengers far off the screen covered the level name; now none covers the HUD or another cloud', () => {
    for (const lv of LEVELS) {
      const far = newWorld(lv, ['hero-b'], T), hud = hudBoxes(far, 0);
      expect(hud).toHaveLength(3);
      far.passengers = [{ state: 'riding', copter: 0 }, { state: 'riding', copter: 0 }] as never;
      hud.push(...hudBoxes(far, 0));
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
        const items = [0, 1, 2, 3].map(i => ({ ax: 480 + dx * (700 + i * 90), ay: 270 + dy * (500 + i * 60), w, h })), bs = placeBubbles(items, view, hud);
        bs.forEach((b, i) => {
          expect(inView(b), lv.name).toBe(true);
          for (const o of [...hud, ...bs.slice(0, i)]) expect(overlap(b, o), `${lv.name} ${dx},${dy}`).toBe(false);
          if (dx) expect(Math.sign(b.x + b.w / 2 - 480), 'on the side they are').toBe(dx);
        });
      }
    }
  });
  it('the clouds keep clear of the HUD wherever the camera is', () => {
    const cam = { x: 700, y: 400, w: 960, h: 540 }, hud = hudBoxes(newWorld(testLevel(), ['hero-b'], T), 0).map(b => ({ ...b, x: b.x + cam.x, y: b.y + cam.y }));
    const [b] = placeBubbles([{ ax: 100, ay: 100, w, h }], cam, hud);
    for (const o of hud) expect(overlap(b!, o)).toBe(false);
  });
  it('two waiting at one cave, or two copters close: no two bubbles overlap, nor the anime marks', () => {
    const mark = { x: 410, y: 270, w: 22, h: 22 };
    const bs = placeBubbles([{ ax: 400, ay: 300, w, h }, { ax: 430, ay: 300, w, h }, { ax: 415, ay: 260, w, h }], view, [mark]);
    for (let i = 0; i < bs.length; i++) {
      expect(overlap(bs[i]!, mark)).toBe(false);
      for (let j = i + 1; j < bs.length; j++) expect(overlap(bs[i]!, bs[j]!), `${i} and ${j}`).toBe(false);
    }
  });
});

describe('which bubble a passenger shows', () => {
  const w = newWorld(testLevel(), ['hero-b'], T);
  const p = (over: Partial<Passenger>): Passenger => ({ id: 1, from: 1, to: 2, weight: 'normal', state: 'waiting', copter: null, x: 400, y: 900, vx: 0, vy: 0, air: 0, value: T.fare.start, back: 0, ...over });
  it('waiting, walking up or riding: their stop in a calm cloud; impatient: the same cloud shaking', () => {
    for (const state of ['emerging', 'waiting', 'boarding', 'walkingBack', 'stunned', 'riding'] as const) expect(bubbleOf(p({ state, to: 4 }), w), state).toEqual({ kind: 'cloud', text: 'IV' });
    expect(bubbleOf(p({ value: T.fare.start - T.fare.decayPerSecond * (MOOD.impatientAfter + 1) }), w)).toEqual({ kind: 'shaky', text: 'II', badge: 'anger' });
  });
  it('knocked, hopping out, leaving or going in: no bubble (swimmers and the delivered: thoughts.test.ts)', () => {
    for (const state of ['knocked', 'hopOut', 'leaving', 'entering'] as const) expect(bubbleOf(p({ state }), w), state).toBeUndefined();
  });
});

describe("a rider's cloud (never over a face)", async () => {
  Object.assign(globalThis, { Image: class { src = ''; } });
  const { riderHead, copterBox } = await import('../src/app/spriteRender');
  const { CAST } = await import('../src/app/look');
  const m = Object.values(import.meta.glob<import('../src/app/sprites').Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
  const cop = m.sprites[m.copter]!, view = { x: 0, y: 0, w: 960, h: 540 }, [cx, cy] = [480, 420];
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  it('sits above the copter, clear of riders, pilot and hub, for every tilt, turn and facing, with one or two riders', () => {
    const riders = [CAST.normal[0]!, CAST.heavy[0]!].map(id => m.sprites[id]!);
    for (const v of Object.keys(cop.views!)) for (const flip of [false, true]) for (const n of [1, 2]) {
      const b = copterBox(cop, v, flip), body = { ...b, x: cx + b.x, y: cy + b.y };
      const items = riders.slice(0, n).map((r, k) => { const [hx, hy] = riderHead(cop, r, v, flip, k); return { ax: cx + hx, ay: cy + hy + 2, ...bubbleSize(['IV', 'VIII'][k]!) }; });
      for (const it of items) expect(overlap({ x: it.ax - 1, y: it.ay, w: 2, h: 2 }, body), `${v} ${flip}: head inside the copter box`).toBe(true);
      const boxes = placeBubbles(items, view, [body]);
      boxes.forEach((bx, k) => {
        const tag = `${v} flip=${flip} riders=${n} #${k}`;
        expect(overlap(bx, body), `${tag}: over the copter`).toBe(false);
        expect(bx.y + bx.h, `${tag}: below the head`).toBeLessThanOrEqual(items[k]!.ay);
        for (const it of items) expect(overlap(bx, { x: it.ax - 14, y: it.ay, w: 28, h: 30 }), `${tag}: over a face`).toBe(false);
        if (k) expect(overlap(bx, boxes[0]!), `${tag}: clouds overlap`).toBe(false);
      });
    }
  });
});
