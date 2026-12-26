// What the terrain art is painted from. Shared with tools/build-terrain.mjs (Node runs this file as TypeScript), so a
// test can tell when a level's rects or the painter changed after its terrain was baked. Keep it free of runtime imports.
import type { Biome, Cave } from '../../core/level';
import type { Rect } from '../../core/geom';

/** `gates`: a race course's, in order (their posts are baked); a level has none. */
export interface TerrainSource { width: number; height: number; biome: Biome; solids: Rect[]; caves: Cave[]; water: (Rect & { rise?: { to: number } })[]; gates?: Rect[] }

/** FNV-1a over the rects in a fixed order: same rects, same key. */
export function terrainKey(lv: TerrainSource): string {
  const r = (a: Rect[]) => a.map(o => `${o.x},${o.y},${o.w},${o.h}`).join(';');
  return fnv(`${lv.width}x${lv.height}|${lv.biome}|${r(lv.solids)}|${lv.caves.map(c => `${c.n},${c.x},${c.w},${c.floor}`).join(';')}|${r(lv.water)}|${lv.water.map(o => o.rise?.to ?? '').join(';')}${lv.gates ? `|gates ${r(lv.gates)}` : ''}`); // rising water: rock is painted behind its reach
}

/** The files the bakes are painted with, from the repo root: a change to any of them makes every bake stale. */
export const PAINTER_SOURCES = [
  'tools/build-terrain.mjs', 'tools/terrain/surface.mjs', 'tools/terrain/painter.cjs', 'tools/terrain/race.mjs',
  'src/app/terrain/biomes.mjs', 'src/app/terrain/waterShade.mjs', 'src/app/bubble.ts', 'src/app/roman.ts',
];
/** The hash of the painter sources' text, in PAINTER_SOURCES order (line endings as on disk). */
export const painterKey = (texts: readonly string[]) => fnv(texts.join('\0'));
/** What index.json holds for a fresh bake: the level's key and the painter's. */
export const bakeStamp = (lv: TerrainSource, painter: string) => `${terrainKey(lv)}/${painter}`;

function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The widest image every device takes as one texture; a wider bake is cut into equal columns. */
export const MAX_IMAGE = 4096;
/** The files a baked image of a level `width` px wide is stored in, and where each starts: one file up to MAX_IMAGE. */
export function imageParts(url: string, width: number): { url: string; x: number; w: number }[] {
  const n = Math.ceil(width / MAX_IMAGE);
  if (n <= 1) return [{ url, x: 0, w: width }];
  const w = Math.ceil(width / n);
  return Array.from({ length: n }, (_, i) => ({ url: url.replace(/\.png$/, `-${i}.png`), x: i * w, w: Math.min(w, width - i * w) }));
}

/** The baked files of a level, by its map's file name (levels/02-step-up.tmj -> terrain/02-step-up.*): `back` (back walls,
 * cave heaps and doors, drawn before the water; '' for a race course, whose few are in its rock), `png` (the solid rock, drawn
 * after it) and `fringe` (over the sprites). */
export const terrainFiles = (mapFile: string) => {
  const name = mapFile.split('/').pop()!.replace(/\.tmj$/, ''), base = `./terrain/${name}`;
  return { back: name.startsWith('race-') ? '' : `${base}-back.png`, png: `${base}.png`, fringe: `${base}-fringe.png` };
};
