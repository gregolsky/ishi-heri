// Types for the tests (test/terrain.test.ts); the painter itself is plain JS run by Node and the build tool.
export const KINDS: { K_TERRAIN: 1; K_OVER: 2; K_BACK: 3; K_MOUTH: 4 };
export interface SurfaceLevel { width: number; height: number; solids: { x: number; y: number; w: number; h: number }[]; caves: { n: number; x: number; w: number; floor: number }[]; water: { x: number; y: number; w: number; h: number; rise?: { to: number } }[]; biome?: string; gates?: { x: number; y: number; w: number; h: number }[] }
export function buildSurface(lv: SurfaceLevel, biome: unknown, seed?: number): { W: number; H: number; M: Uint8Array; kind: Uint8Array; ramp: Uint8Array; val: Float32Array };
export const RAMP_KEYS: string[];
export const CAVE_KINDS: string[];
export function caveKind(c: { n: number; x: number }, biome: string): number;
