import type { Biome, Level } from '../core/level';
import { SOUNDS, type Sound } from './soundData';

/**
 * Each biome's background: single quiet sounds now and then, which tell the pilot nothing and change nothing. Only heard, so
 * each computer has its own. cues.ts picks when and where, sound.ts fetches a biome's files when the first level in it starts.
 */
export interface Background {
  sound: Sound;
  /** Seconds between two, at the least and the most. */
  every: readonly [number, number];
  /** 'pool': on the water of a pool in or near the picture, and never without one; 'far': anywhere across the picture, so never much softer than its level. */
  place: 'pool' | 'far';
  /** How loud in the mix: below every sound that means something in play. */
  level: number;
  /** Not while real wind is heard, for which it could be taken. */
  not?: 'wind';
}

export const BACKGROUND: Record<Biome, readonly Background[]> = {
  plains: [
    { sound: 'plains-bird', every: [9, 22], place: 'far', level: 0.17 }, { sound: 'plains-cricket', every: [12, 30], place: 'far', level: 0.17 },
    { sound: 'plains-grass', every: [15, 35], place: 'far', level: 0.15, not: 'wind' }],
  jungle: [
    { sound: 'jungle-bird', every: [12, 28], place: 'far', level: 0.18 }, { sound: 'jungle-frog', every: [8, 20], place: 'pool', level: 0.16 },
    { sound: 'jungle-cicada', every: [12, 30], place: 'far', level: 0.18 }],
  desert: [
    { sound: 'desert-sand', every: [12, 28], place: 'far', level: 0.14, not: 'wind' }, { sound: 'desert-hawk', every: [18, 40], place: 'far', level: 0.2 },
    { sound: 'desert-rattle', every: [18, 40], place: 'far', level: 0.18 }],
  winter: [
    { sound: 'winter-gust', every: [14, 32], place: 'far', level: 0.22, not: 'wind' }, { sound: 'winter-ice', every: [12, 28], place: 'far', level: 0.23 },
    { sound: 'winter-snow', every: [15, 35], place: 'far', level: 0.2 }],
  volcano: [
    { sound: 'volcano-bloop', every: [5, 14], place: 'pool', level: 0.24 }, { sound: 'volcano-steam', every: [14, 32], place: 'far', level: 0.22, not: 'wind' },
    { sound: 'volcano-stones', every: [12, 28], place: 'far', level: 0.24 }],
  caves: [{ sound: 'cave-drip', every: [2, 7], place: 'pool', level: 0.2 }],
};

/** The versions of a background sound: itself, then name-2, name-3 (art/sfx/build.py `takes`). */
export const takesOf = (sound: Sound): Sound[] => SOUNDS.filter(s => s === sound || (s.startsWith(`${sound}-`) && /^\d$/.test(s.slice(sound.length + 1))));
/** A biome's files. */
export const filesOf = (biome: Level['biome']): Sound[] => BACKGROUND[biome].flatMap(b => takesOf(b.sound));
