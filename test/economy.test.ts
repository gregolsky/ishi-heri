import { expect, it } from 'vitest';
import { SUPPLIES, UPGRADES } from '../src/core/upgrades';
import { LEVELS } from '../src/level/levels';
import { earn } from './earnings';
import { START_DELAYS } from './helpers';

it('prices fit real earnings: over the game a normal pilot can buy most of the workshop but not all, a good one all of it late', () => {
  const sample = LEVELS.filter((_, i) => i % 5 === 1), shop = UPGRADES.flatMap(u => u.prices).reduce((a, b) => a + b, 0);
  const whole = (normal: boolean) => sample.reduce((n, l) => n + earn(l, normal).nuggets, 0) / sample.length * LEVELS.length;
  expect(whole(true) / shop).toBeGreaterThan(0.5);
  expect(whole(true) / shop).toBeLessThan(1);
  expect(whole(false) / shop).toBeGreaterThan(0.8);
  expect(whole(false) / shop).toBeLessThan(1.5);
  expect(earn(LEVELS[0]!, true).nuggets, 'something is affordable after the first level').toBeGreaterThanOrEqual(Math.min(...UPGRADES.map(u => u.prices[0]!)));
}, 60_000);

// user, 2026-12-27: the one-time items are cheap; a normal pilot who buys all three every level still gets on with the workshop
it('a normal pilot buying all three one-time items every level still earns over 40 % of the workshop in one run, and they never decide a clear', () => {
  const sample = LEVELS.filter((_, i) => i % 5 === 1), shop = UPGRADES.flatMap(u => u.prices).reduce((a, b) => a + b, 0);
  const kit = Object.fromEntries(SUPPLIES.map(u => [u.id, 1])), cost = SUPPLIES.reduce((n, u) => n + u.prices[0]!, 0);
  const runs = sample.map(l => [earn(l, true), earn(l, true, kit)] as const);
  for (const l of sample) expect(START_DELAYS.filter(d => earn(l, true, {}, false, d).done).length, `${l.name}: no level needs them`).toBeGreaterThanOrEqual(START_DELAYS.length - 1);
  const left = runs.reduce((n, [, w]) => n + w.nuggets - cost, 0) / sample.length * LEVELS.length;
  expect(left / shop).toBeGreaterThan(0.4);
  const gain = runs.reduce((n, [a, b]) => n + b.nuggets - a.nuggets, 0) / sample.length;
  expect(gain, 'noticeable, but they do not pay for themselves').toBeGreaterThan(1);
  expect(gain).toBeLessThan(cost);
}, 60_000);

it('the bonuses are a small reward: a tip more pays a pilot under 15 % more', () => {
  const sample = LEVELS.filter((_, i) => i % 5 === 1), three = { cushions: 1, snorkel: 2 }, tips = (normal: boolean) => sample.map(l => earn(l, normal, three)).reduce((n, r) => ({ got: n.got + r.nuggets, tips: n.tips + r.tips }), { got: 0, tips: 0 });
  for (const normal of [true, false]) { const r = tips(normal), more = r.tips / 3; expect(more).toBeGreaterThan(0); expect(more / (r.got - more)).toBeLessThan(0.15); }
}, 60_000);
