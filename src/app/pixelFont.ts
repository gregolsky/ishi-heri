/** A 5×7 bitmap font drawn in code (no web fonts). Upper case only: lower case is drawn as upper case. */

const W = 5, H = 7;

// '#' = ink, '.' = blank; each glyph is 7 rows of 5.
const ROWS: Record<string, string> = {
  A: '.###. #...# #...# ##### #...# #...# #...#', B: '####. #...# #...# ####. #...# #...# ####.',
  C: '.###. #...# #.... #.... #.... #...# .###.', D: '####. #...# #...# #...# #...# #...# ####.',
  E: '##### #.... #.... ####. #.... #.... #####', F: '##### #.... #.... ####. #.... #.... #....',
  G: '.###. #...# #.... #.### #...# #...# .####', H: '#...# #...# #...# ##### #...# #...# #...#',
  I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.', J: '..### ...#. ...#. ...#. #..#. #..#. .##..',
  K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#', L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#', N: '#...# ##..# #.#.# #..## #...# #...# #...#',
  O: '.###. #...# #...# #...# #...# #...# .###.', P: '####. #...# #...# ####. #.... #.... #....',
  Q: '.###. #...# #...# #...# #.#.# #..#. .##.#', R: '####. #...# #...# ####. #.#.. #..#. #...#',
  S: '.#### #.... #.... .###. ....# ....# ####.', T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.', V: '#...# #...# #...# #...# #...# .#.#. ..#..',
  W: '#...# #...# #...# #.#.# #.#.# #.#.# .#.#.', X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
  Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..', Z: '##### ....# ...#. ..#.. .#... #.... #####',
  0: '.###. #...# #..## #.#.# ##..# #...# .###.', 1: '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
  2: '.###. #...# ....# ...#. ..#.. .#... #####', 3: '####. ....# ....# .###. ....# ....# ####.',
  4: '...#. ..##. .#.#. #..#. ##### ...#. ...#.', 5: '##### #.... ####. ....# ....# #...# .###.',
  6: '.###. #.... #.... ####. #...# #...# .###.', 7: '##### ....# ...#. ..#.. .#... .#... .#...',
  8: '.###. #...# #...# .###. #...# #...# .###.', 9: '.###. #...# #...# .#### ....# ....# .###.',
  ' ': '..... ..... ..... ..... ..... ..... .....', '-': '..... ..... ..... .###. ..... ..... .....',
  '_': '..... ..... ..... ..... ..... ..... #####',
  '+': '..... ..#.. ..#.. ##### ..#.. ..#.. .....',
  '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..', '.': '..... ..... ..... ..... ..... ..... ..#..',
  ',': '..... ..... ..... ..... ..... ..#.. .#...', ':': '..... ..#.. ..... ..... ..... ..#.. .....', ';': '..... ..#.. ..... ..... ..#.. ..#.. .#...',
  '/': '....# ....# ...#. ..#.. .#... #.... #....', '?': '.###. #...# ....# ...#. ..#.. ..... ..#..',
  "'": '..#.. ..#.. ..... ..... ..... ..... .....', '·': '..... ..... ..... ..#.. ..... ..... .....',
  '(': '...#. ..#.. .#... .#... .#... ..#.. ...#.', ')': '.#... ..#.. ...#. ...#. ...#. ..#.. .#...',
  '…': '..... ..... ..... ..... ..... ..... #.#.#',
  /** The menu cursor: a flint arrowhead. */
  '>': '#.... ##... ###.. ####. ###.. ##... #....',
};
export const FONT: Record<string, string[]> = Object.fromEntries(Object.entries(ROWS).map(([k, v]) => [k, v.split(' ')]));

/** One blank column between letters; anything the font lacks draws as '?'. */
const glyph = (ch: string) => FONT[ch.toUpperCase()] ?? FONT['?']!;
export const textWidth = (text: string, px: number) => text.length ? (text.length * (W + 1) - 1) * px : 0;
export const textHeight = (px: number) => H * px;

/** Fill colours by glyph row (top to bottom): two tones give the stone look; one tone is plain. */
export interface TextStyle { fill: string; low?: string; outline: string; lowFrom?: number }
export const STONE: TextStyle = { fill: '#d8c8a8', low: '#9a8468', outline: '#241a1c', lowFrom: 4 };
export const PLAIN: TextStyle = { fill: '#f4ead2', outline: '#241a1c' };

/** The ink cells of `text`, in font cells from its top-left: what drawText fills. */
export function inkCells(text: string): [number, number][] {
  const out: [number, number][] = [];
  [...text].forEach((ch, k) => glyph(ch).forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') out.push([k * (W + 1) + i, j]); })));
  return out;
}

/** Draws `text` centred on x (or from x with align 'left'), top at y, `px` screen pixels per font cell, with a 1-cell outline. */
export function drawText(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, st: TextStyle = PLAIN, align: 'center' | 'left' = 'center') {
  const x0 = Math.round(align === 'center' ? x - textWidth(text, px) / 2 : x), y0 = Math.round(y), cells = inkCells(text);
  g.fillStyle = st.outline;
  for (const [i, j] of cells) g.fillRect(x0 + (i - 1) * px, y0 + (j - 1) * px, 3 * px, 3 * px);
  for (const [i, j] of cells) {
    g.fillStyle = st.low && j >= (st.lowFrom ?? H) ? st.low : st.fill;
    g.fillRect(x0 + i * px, y0 + j * px, px, px);
  }
}

const kept = new Map<string, HTMLCanvasElement>();
/** drawText for a line that seldom changes, painted once: letter by letter, two pilots' display was a millisecond a frame. */
export function drawKept(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, st: TextStyle = PLAIN, align: 'center' | 'left' = 'center') {
  const key = JSON.stringify([text, px, st]), w = textWidth(text, px);
  let c = kept.get(key);
  if (!c) {
    if (kept.size > 100) kept.clear();
    c = document.createElement('canvas'); c.width = w + 2 * px; c.height = textHeight(px) + 2 * px;
    drawText(c.getContext('2d')!, text, px, px, px, st, 'left');
    kept.set(key, c);
  }
  g.drawImage(c, Math.round(align === 'center' ? x - w / 2 : x) - px, Math.round(y) - px);
}
