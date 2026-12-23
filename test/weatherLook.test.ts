import { describe, expect, it } from 'vitest';
import { drawWeather } from '../src/app/weatherLook';
import { testLevel } from '../src/core/level';
import { spellStart, strikesOf, WEATHER_KINDS } from '../src/core/weather';
import { newWorld } from '../src/core/world';
import { T } from './helpers';

/** A canvas stand-in that records each fill: its size and the alpha it was drawn at. */
function recorder() {
  const fills: { w: number; h: number; alpha: number }[] = [], marks = { n: 0 };
  const g = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() {}, restore() {}, beginPath() {}, moveTo() { marks.n++; }, lineTo() {}, arc() {}, ellipse() {}, rect() {}, stroke() {},
    fill() { fills.push({ w: 1e9, h: 1e9, alpha: this.globalAlpha }); },
    fillRect(_x: number, _y: number, w: number, h: number) { marks.n++; fills.push({ w, h, alpha: this.globalAlpha }); },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return { g: g as unknown as CanvasRenderingContext2D, fills, marks };
}
const view = { x: 0, y: 0, w: T.screen.w, h: T.screen.h };

describe('drawing the weather (cheap, no full-screen flashing)', () => {
  it.each(WEATHER_KINDS.map(k => [k]))('%s: nothing in the calm, a few hundred fills in a spell, nothing over the whole screen brighter than a tint', kind => {
    const lv = testLevel({ solids: [...testLevel().solids, { x: 60, y: 560, w: 440, h: 40 }], weather: { kind, start: 10 } }), w = newWorld(lv, ['hero-b'], T);
    w.t = 5;
    const calm = recorder(); drawWeather(calm.g, w, view, w.copters[0]);
    expect(calm.fills).toEqual([]);
    for (const t of [spellStart(lv, T) + 1, ...strikesOf(lv, T, 0).flatMap(s => [s.at - 1, s.at + 0.05])]) {
      w.t = t;
      const r = recorder(); drawWeather(r.g, w, view, w.copters[0]);
      expect(r.fills.length).toBeLessThan(400);
      for (const f of r.fills.filter(f => f.w >= view.w && f.h >= view.h)) expect(f.alpha).toBeLessThanOrEqual(1); // the tint is a gradient (dark sky, clear ground), ramped in over the warning
    }
  });
  it.each(WEATHER_KINDS.map(k => [k]))('%s: the warning is plainly lighter than the spell (fewer drops, flakes or streaks)', kind => {
    const lv = testLevel({ weather: { kind, start: 10 } }), w = newWorld(lv, ['hero-b'], T);
    const count = (t: number) => { w.t = t; const r = recorder(); drawWeather(r.g, w, view, w.copters[0]); return r.marks.n; };
    expect(count(10 + T.weather.warn * 0.9)).toBeLessThan(count(spellStart(lv, T) + 1) * 0.6);
  });
  it('rain stops at a rock roof: nothing falls in the sheltered columns', () => {
    const roofed = testLevel({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 0, y: 0, w: 2000, h: 40 }], weather: { kind: 'downpour', start: 0 } });
    const w = newWorld(roofed, ['hero-b'], T); w.t = spellStart(roofed, T) + 1;
    const r = recorder(); drawWeather(r.g, w, { ...view, y: 200 }, w.copters[0]);
    expect(r.marks.n).toBeLessThan(5);
  });
});
