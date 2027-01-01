// Turns the painted biome backdrops (art/backgrounds/source/<biome>.jpg, from Google Flow) into small pixel PNGs in
// public/backgrounds/. Needs ImageMagick 7 (`magick`). The game draws each pixel as a 2×2 block (src/app/backdrop.ts),
// so 672×378 here fills 1344×756 on screen: 1.4× the 960×540 view, room for slow parallax.
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname, OUT = `${ROOT}public/backgrounds`;
const SIZE = '672x378', COLORS = 64;
/**
 * Readability per biome: `sat` and `bright` are percent (100 = unchanged), `contrast` is the sigmoidal flattening
 * strength, `dark` how much the bottom `band` of the image fades towards black (0..1) behind the busy foreground.
 */
const TUNE = {
  plains:  { sat: 82, bright: 92, contrast: 2, dark: 0.45, band: 0.32 },
  jungle:  { sat: 80, bright: 90, contrast: 2, dark: 0.5, band: 0.32 },
  desert:  { sat: 80, bright: 90, contrast: 2.5, dark: 0.45, band: 0.3 },
  winter:  { sat: 85, bright: 88, contrast: 2.5, dark: 0.4, band: 0.3 },
  volcano: { sat: 92, bright: 95, contrast: 1.5, dark: 0.3, band: 0.28 }, // keep the lava glow
  caves:   { sat: 60, bright: 68, contrast: 1.5, dark: 0.4, band: 0.3, hue: 96 }, // dim, cooler: the cave's own light does the rest
};
/** `node tools/build-backgrounds.mjs caves`: only the biomes named (default: all). */
const only = process.argv.slice(2);

mkdirSync(OUT, { recursive: true });
for (const [biome, t] of Object.entries(TUNE)) {
  if (only.length && !only.includes(biome)) continue;
  const [w, h] = SIZE.split('x').map(Number), band = Math.round(h * t.band), out = `${OUT}/${biome}.png`;
  execFileSync('magick', [
    `${ROOT}art/backgrounds/source/${biome}.jpg`,
    '-filter', 'Box', '-resize', `${SIZE}^`, '-gravity', 'center', '-extent', SIZE, // cover-crop, then one pixel per art block
    '-modulate', `${t.bright},${t.sat}${t.hue ? `,${t.hue}` : ''}`, '+sigmoidal-contrast', `${t.contrast}x50%`,
    // a gradient that fades the bottom band towards black
    '(', '-size', `${w}x${h - band}`, 'xc:white', '-size', `${w}x${band}`, `gradient:white-gray${Math.round(100 * (1 - t.dark))}`, '-append', ')',
    '-compose', 'multiply', '-composite',
    '+dither', '-colors', String(COLORS), '-strip', `PNG8:${out}`,
  ]);
  console.log(`${biome}: ${SIZE}, ${(statSync(out).size / 1024).toFixed(0)} KB`);
}
