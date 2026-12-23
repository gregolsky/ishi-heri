/** Small pictures drawn from rows of letters, with a dark outline added round them. */
export const INK: Record<string, string> = {
  y: '#ffd040', Y: '#fff0a0', k: '#c07820', w: '#f4ead2', W: '#c8b498', b: '#8a5430', B: '#5a3420', t: '#d89a58',
  r: '#c8483a', R: '#8a2c30', g: '#6aa048', G: '#3c6a38', s: '#8c8a98', S: '#5c5868', c: '#8fd8ff', n: '#4a3c44',
};
const OUTLINE = '#241a1c';

/** Draws `rows` with its top-left cell at (x, y), `px` screen pixels per cell; '.' is empty, `tint` replaces every colour. */
export function drawPixels(g: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, px: number, tint?: string) {
  const x0 = Math.round(x), y0 = Math.round(y);
  const each = (draw: (i: number, j: number, ch: string) => void) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') draw(x0 + i * px, y0 + j * px, ch); }));
  g.fillStyle = OUTLINE;
  each((cx, cy) => g.fillRect(cx - px, cy - px, 3 * px, 3 * px));
  each((cx, cy, ch) => { g.fillStyle = tint ?? INK[ch]!; g.fillRect(cx, cy, px, px); });
}
