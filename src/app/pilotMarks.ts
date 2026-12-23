import { drawText, type TextStyle } from './pixelFont';

/** What tells two pilots on one computer apart: a flag with their number, and the colour of the wings, the tail, the rotor tips and the flag. */

/** The id of pilot 2's copter on show in the workshop, to have their colours there too. */
export const SHOWN_2 = -2;
export const MARKS = [{ cloth: '#d8402c', dark: '#7c1c18' }, { cloth: '#2c7cd8', dark: '#183c7c' }] as const;
const INK: TextStyle = { fill: '#fff6e0', outline: '#241a1c' };
/** The flag's cloth on screen, whatever the view's size; the pole is under its middle. */
export const FLAG = { w: 20, h: 20, pole: 10 };

/** The flag of copter `id`, its pole's foot at (x, y). */
export function drawFlag(g: CanvasRenderingContext2D, id: number, x: number, y: number) {
  const m = MARKS[id] ?? MARKS[0], { w, h, pole } = FLAG; // the cloth centred on the pole, so it is the same whichever way the copter faces
  const x0 = Math.round(x) - w / 2, y0 = Math.round(y) - pole - h;
  g.fillStyle = '#241a1c'; g.fillRect(x0 - 2, y0 - 2, w + 4, h + 4); g.fillRect(x0 + w / 2 - 3, y0 + h, 6, pole);
  g.fillStyle = '#c8a070'; g.fillRect(x0 + w / 2 - 1, y0 + h + 2, 2, pole - 2);
  g.fillStyle = m.cloth; g.fillRect(x0, y0, w, h);
  g.fillStyle = m.dark; g.fillRect(x0, y0 + h - 3, w, 3);
  drawText(g, String(id + 1), x0 + w / 2, y0 + 2, 2, INK);
}

/** Pure reds made blue, wood and skin left alone: pilot 2's wings, tail and rotor tips. `px`: RGBA, changed in place. */
export function redToBlue(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]!, gr = px[i + 1]!, b = px[i + 2]!;
    if (r > 100 && r > gr * 3 && r > b * 3) { px[i] = b; px[i + 1] = Math.min(255, gr + (r - gr) * 0.35); px[i + 2] = r; }
  }
}
/** A sprite sheet with its reds made blue; the sheet itself if its pixels cannot be read. */
export function blueSheet(img: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  try {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height); redToBlue(d.data); g.putImageData(d, 0, 0);
    return c;
  } catch { return img; }
}
