// The water body's colour by depth, shared by the live water (water.ts) and the bake (rock under water is tinted by it).
const DITHER = [0, 0.5, 0.25, 0.75];
/** Body colour of a row `t` px under the surface, at world row phase `y & 3`: ramp index and alpha. */
export function bodyShade(t, phase, n, clarity) {
  const d = Math.min(1, t / 150), v = 0.74 - Math.pow(d, 0.7) * 0.62 + (t < 6 ? (6 - t) * 0.03 : 0);
  const idx = Math.max(0, Math.min(n - 1, Math.floor(v * (n - 1) + DITHER[phase & 3] - 0.3))); // ordered dither down the rows
  return [idx, clarity ? 0.56 + d * 0.34 : 0.9 + d * 0.1]; // a bit see-through: clear near the top, murky deep down
}
/** How much of the body's alpha tints rock `t` px under the surface (rock reads more solid than open water). */
export const rockTint = t => 0.45 + 0.35 * Math.min(1, t / 150);
/** Share of the body's opacity laid over the sprites when the water is drawn in two passes (the rest goes under them). */
export const VEIL = 0.4;
/** How far a rock face in a pool may sit back from its rect's edge (surface.mjs): the veil reaches that far over the rock, and the bake allows for it. */
export const FACE_CUT = 32;
