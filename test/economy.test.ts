import { expect, it } from 'vitest';
import { UPGRADES } from '../src/core/upgrades';
import { LEVELS } from '../src/level/levels';
import { earn } from './earnings';

it('prices fit real earnings: over the game a normal pilot can buy most of the workshop but not all, a good one all of it late', () => {
  const sample = LEVELS.filter((_, i) => i % 5 === 1), shop = UPGRADES.flatMap(u => u.prices).reduce((a, b) => a + b, 0);
  const whole = (normal: boolean) => sample.reduce((n, l) => n + earn(l, normal).nuggets, 0) / sample.length * LEVELS.length;
  expect(whole(true) / shop).toBeGreaterThan(0.5);
  expect(whole(true) / shop).toBeLessThan(1);
  expect(whole(false) / shop).toBeGreaterThan(0.8);
  expect(whole(false) / shop).toBeLessThan(1.5);
  expect(earn(LEVELS[0]!, true).nuggets, 'something is affordable after the first level').toBeGreaterThanOrEqual(Math.min(...UPGRADES.map(u => u.prices[0]!)));
}, 60_000);
