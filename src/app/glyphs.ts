import type { Reaction } from './look';

/** A pilot's reactions, and the bored passenger's speech bubble. */
export type Glyph = Reaction | 'bored';

/** Pixel symbols over a head, drawn in code (no emoji font): '#' = ink, 'o' = outline. */
export const GLYPHS: Record<Glyph, { ink: string; rows: string[] }> = {
  bored: { ink: '#ffffff', rows: [ // … speech bubble, drawn at 1×: 18×12 with 2×2 dots, tail down-left to the head
    '..oooooooooooooo..',
    '.o##############o.',
    'o################o',
    'o################o',
    'o################o',
    'o###oo##oo##oo###o',
    'o###oo##oo##oo###o',
    'o################o',
    'o################o',
    'o################o',
    '.o##############o.',
    '..ooo##ooooooooo..',
    '....o##o..........',
    '....o#o...........',
    '....oo............',
  ] },
  bonk: { ink: '#e8303a', rows: [ // 💢 anger mark: four curved ticks at the corners, bowing toward the middle
    '..ooo.ooo..',
    '..o#o.o#o..',
    'ooo#o.o#ooo',
    'o##oo.oo##o',
    'oooo...oooo',
    '...........',
    'oooo...oooo',
    'o##oo.oo##o',
    'ooo#o.o#ooo',
    '..o#o.o#o..',
    '..ooo.ooo..',
  ] },
  panting: { ink: '#6cc8ff', rows: [ // 💧 sweat drop
    '..ooo..',
    '.oo#oo.',
    '.o###o.',
    'oo###oo',
    'o#####o',
    'oo###oo',
    '.ooooo.',
  ] },
  scared: { ink: '#ffe040', rows: [ // !
    'ooo',
    'o#o',
    'o#o',
    'o#o',
    'ooo',
    'o#o',
    'ooo',
  ] },
  cheer: { ink: '#ffffff', rows: [ // ♪
    '..oooo',
    '..o##o',
    '..o#oo',
    'ooo#o.',
    'o###o.',
    'o###o.',
    'ooooo.',
  ] },
};

/** Draws a glyph centred on x with its bottom at y, `px` screen pixels per glyph pixel. */
export function drawGlyph(g: CanvasRenderingContext2D, r: Glyph, x: number, y: number, px = 3) {
  const { ink, rows } = GLYPHS[r], w = rows[0]!.length, x0 = Math.round(x - w * px / 2), y0 = Math.round(y - rows.length * px);
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return;
    g.fillStyle = ch === '#' ? ink : '#1a1420';
    g.fillRect(x0 + i * px, y0 + j * px, px, px);
  }));
}
