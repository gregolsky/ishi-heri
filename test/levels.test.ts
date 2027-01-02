import { BIOMES } from '../src/core/level';
/** The biomes in the order they are played: the caves, inside the volcano's mountain, come last. */
const PLAYED = ['plains', 'jungle', 'desert', 'winter', 'volcano', 'caves'] as const;
import { describe, expect, it } from 'vitest';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { validateLevel } from '../src/level/validate';
import { T } from './helpers';

describe('the levels', () => {
  it('there are 42: six per biome and its weather level', () => expect(LEVELS).toHaveLength(42));
  it('water lies under or beside a pad in levels across the game, so a knocked-off passenger can land in it', () => {
    const wet = LEVELS.filter(l => l.caves.some(c => l.water.some(r => r.y >= c.floor && r.x < c.x + c.w + 120 && r.x + r.w > c.x - 120)));
    expect(wet.length).toBeGreaterThanOrEqual(8);
    expect(new Set(wet.map(l => l.biome)).size).toBe(6); // in every biome
  });
  it('six biomes in order, each six levels and its weather level (biome comes from the map, not the number)', () => {
    expect([...BIOMES].sort()).toEqual([...PLAYED].sort());
    expect(LEVELS.map(l => l.biome)).toEqual(PLAYED.flatMap(b => Array<string>(7).fill(b)));
    expect(PLAYED.map(b => LEVELS.filter(l => l.biome === b && l.weather && !l.weather.strength).map(l => l.weather!.kind)))
      .toEqual([['storm'], ['downpour'], ['sandstorm'], ['blizzard'], ['ash'], []]);
    // the caves have no sky: their weather level is the water rising underground
    expect(LEVELS.filter(l => l.biome === 'caves' && l.water.some(b => b.rise)).map(l => l.name)).toEqual(['Rising Dark']);
    expect(LEVELS.filter(l => l.biome === 'caves' && l.weather)).toEqual([]);
  });
  it.each(LEVELS.map((lv, i) => [LEVEL_FILES[i]!.split('/').pop()!, lv] as const))('%s follows every level rule', (_, lv) => {
    expect(validateLevel(lv, T)).toEqual([]);
  }, 30000); // rising water is swept a grid step at a time: a few seconds for the tall shafts, more on a loaded machine
  it('the plains maps are at least as tall as wide, and the rest keep real height', () => {
    for (const lv of LEVELS.filter(l => l.biome === 'plains')) expect(lv.height, lv.name).toBeGreaterThanOrEqual(lv.width);
    for (const lv of LEVELS) expect(lv.height, lv.name).toBeGreaterThanOrEqual(lv.width * 0.6);
  });
  it('water from level 2 on, except the few dry levels kept for contrast', () => {
    const dry = LEVELS.filter((lv, i) => i > 0 && !lv.water.length).map(lv => lv.name);
    expect(dry).toEqual(['Big Drop']);
  });
});
