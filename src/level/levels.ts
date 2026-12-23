import type { Level } from '../core/level';
import { levelFromTiled, type TiledMap } from './tiled';

// Every map in levels/, in file-name order (01-…, 02-…). Bundled by Vite; also read by the tests.
const files = import.meta.glob<string>('../../levels/*.tmj', { eager: true, query: '?raw', import: 'default' });

export const LEVEL_FILES = Object.keys(files).sort();
export const LEVELS: Level[] = LEVEL_FILES.map(f => levelFromTiled(JSON.parse(files[f]!) as TiledMap, f.split('/').pop()!));
