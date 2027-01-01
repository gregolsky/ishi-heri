/** Written along with public/music by a local script: do not edit. */

/** Seconds: each track plays from its beginning to `end`, then goes on from `start` for ever. */
export const TRACKS = {
  '1a': { start: 1.1827, end: 58.776 },
  '1b': { start: 7.9079, end: 72.4138 },
  '2a': { start: 11.5261, end: 109.7278 },
  '2b': { start: 30.9801, end: 154.8603 },
  '3a': { start: 5.4624, end: 190.7351 },
  '3b': { start: 9.1006, end: 65.9853 },
  '4a': { start: 12.2076, end: 38.3027 },
  '4b': { start: 3.7184, end: 53.3237 },
  '5a': { start: 24.1246, end: 68.6534 },
  '5b': { start: 46.1745, end: 146.0113 },
  '6a': { start: 25.627, end: 165.951 },
  '6b': { start: 3.0268, end: 76.3928 },
} as const;
export type Track = keyof typeof TRACKS;
