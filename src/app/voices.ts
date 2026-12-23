import type { Sound } from './soundData';

/** Who sounds how. Each character is a woman or a man, and always speaks at their own speed, which moves the pitch too. art/sfx/build.py reads this table for its page. */

/** What the passengers say; each has a recording of a woman and one of a man. */
export const SAYINGS = ['call-taxi', 'call-help', 'happy', 'impatient', 'angry', 'heavy', 'knocked'] as const;
export type Saying = (typeof SAYINGS)[number];
export interface Voice { sex: 'f' | 'm'; rate: number }

/** Speeds that keep the sex: a man's throat is about 1.17 times as long as a woman's, and speed shifts what we hear of that too. */
export const NATURAL: Record<Voice['sex'], readonly [number, number]> = { f: [0.92, 1.15], m: [0.8, 1.08] };

/** By sprite: everyone in look.ts CAST and PILOT_SPRITES. The pilots say nothing yet. */
export const VOICES: Record<string, Voice> = {
  'mother-a': { sex: 'f', rate: 0.93 }, // A grown woman: the lowest of the women.
  'mother-b': { sex: 'f', rate: 0.98 }, // A grown woman, a little brighter.
  'youngwoman-b': { sex: 'f', rate: 1.03 }, // Young and light.
  'youngwoman-d': { sex: 'f', rate: 1.08 }, // Young and lively.
  'youngwoman-a': { sex: 'f', rate: 1.14 }, // The smallest and quickest voice.
  'midman-a-v2': { sex: 'm', rate: 0.8 }, // Big and heavy: the deepest and slowest.
  'dinoman-b': { sex: 'm', rate: 0.84 }, // A big, grumpy old man.
  'oldman-a': { sex: 'm', rate: 0.88 }, // Old and sleepy, so slow.
  'midman-b-v2': { sex: 'm', rate: 0.92 }, // Heavy, but quick with his tongue.
  'oldman-b': { sex: 'm', rate: 0.96 }, // Old but reed-thin, so not deep.
  'pigman-a': { sex: 'm', rate: 1 }, // As recorded.
  'dinoman-a': { sex: 'm', rate: 1.06 }, // Lanky and young: the lightest of the men.
  'hero-b-3h': { sex: 'm', rate: 1.04 }, // A young man.
  'hero-c-3h': { sex: 'm', rate: 0.98 }, // A young man, rounder.
  'heroine-b-3h': { sex: 'f', rate: 1.05 }, // A young woman, gentle.
  'heroine-c-3h': { sex: 'f', rate: 1.11 }, // A young woman, quick.
};

/** The sound a character makes for a saying, and its speed. */
export function speak(sprite: string, saying: Saying): { sound: Sound; rate: number } {
  const v = VOICES[sprite]!;
  return { sound: `${saying}-${v.sex}`, rate: v.rate };
}
