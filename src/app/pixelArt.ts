/** Small pictures drawn from rows of letters, with a dark outline added round them. */
export const INK: Record<string, string> = {
  y: '#ffd040', Y: '#fff0a0', k: '#c07820', w: '#f4ead2', W: '#c8b498', b: '#8a5430', B: '#5a3420', t: '#d89a58',
  r: '#c8483a', R: '#8a2c30', g: '#6aa048', G: '#3c6a38', s: '#8c8a98', S: '#5c5868', c: '#8fd8ff', n: '#4a3c44',
};
const OUTLINE = '#241a1c';

/** Draws `rows` with its top-left cell at (x, y), `px` screen pixels per cell; '.' is empty, `tint` replaces every colour. */
export function drawPixels(g: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, px: number, tint?: string) {
  const x0 = Math.round(x), y0 = Math.round(y);
  drawPixelsAt(g, rows, px, (i, j) => [x0 + i * px, y0 + j * px], tint);
}

/** drawPixels with each cell's top-left placed by `at` (whole canvas px): art turned or squeezed along with a body. */
export function drawPixelsAt(g: CanvasRenderingContext2D, rows: readonly string[], px: number, at: (i: number, j: number) => readonly [number, number], tint?: string) {
  const cells: [number, number, string][] = [];
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') { const [cx, cy] = at(i, j); cells.push([cx, cy, row[i]!]); } });
  g.fillStyle = OUTLINE;
  for (const [cx, cy] of cells) g.fillRect(cx - px, cy - px, 3 * px, 3 * px);
  for (const [cx, cy, ch] of cells) { g.fillStyle = tint ?? INK[ch]!; g.fillRect(cx, cy, px, px); }
}
