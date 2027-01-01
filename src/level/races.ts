import type { Level } from '../core/level';
import { levelFromTiled, type TiledMap } from './tiled';

// Every race course in races/ (docs/RACE.md), in the order of the biomes. Written by tools/make-races.ts.
const files = import.meta.glob<string>('../../races/*.tmj', { eager: true, query: '?raw', import: 'default' });
const ORDER = ['plains', 'jungle', 'desert', 'winter', 'caves', 'volcano'];
const rank = (f: string) => { const i = ORDER.findIndex(b => f.endsWith(`race-${b}.tmj`)); return i < 0 ? ORDER.length : i; };

export const RACE_FILES = Object.keys(files).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
export const RACES: Level[] = RACE_FILES.map(f => levelFromTiled(JSON.parse(files[f]!) as TiledMap, f.split('/').pop()!));
