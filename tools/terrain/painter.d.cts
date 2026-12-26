// Types for the tests (test/terrain.test.ts): the painter's two layers of a level, as pixel buffers (RGBA packed, little-endian).
import type { SurfaceLevel } from './surface.mjs';
type Buf = { w: number; h: number; px: Uint32Array };
export function paintLevel(lv: SurfaceLevel, biome?: string, seed?: number): { terrain: Buf; back: Buf; water: Buf; fringe: Buf };
