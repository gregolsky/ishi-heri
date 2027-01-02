import { drawKept, PLAIN, STONE, textWidth } from './pixelFont';
import { GOLD } from './titleScene';

/** The last picture of the ending: all four pilots on a stone couch by the fire, their guests behind them, the golden copter outside. */

const W = 960, H = 540;
export const PARTY_FILE = './ending/party.png';
export const PARTY_WORDS = 'A party in a big cave at night. On a stone couch by the fire sit all four pilots: Kachi raises a mug, Fuwari holds a bowl of fruit, Mogu a roast drumstick, and Piko a toy copter. Behind them passengers drink and dance. Outside, under the stars, stands the golden copter.';

/** The file is the picture with a strip of small ones under it: the fire as it also looks, then each pilot's closed eyes. */
export const FIRE = { x: 430, y: 418, w: 86, h: 88, n: 2, fps: 8 };
/** Kachi's, Fuwari's, Mogu's, Piko's: where in the picture, where in the strip, and when they blink (s). */
export const EYES = [
  { x: 295, y: 268, w: 24, h: 12, from: 172, every: 3.7, first: 1.4 },
  { x: 410, y: 269, w: 27, h: 14, from: 196, every: 4.6, first: 2.9 },
  { x: 520, y: 249, w: 26, h: 15, from: 223, every: 5.3, first: 0.8 },
  { x: 627, y: 252, w: 38, h: 25, from: 249, every: 4.1, first: 2.2 },
];
const STARS = [[850, 174], [922, 203], [812, 187], [936, 219], [914, 175], [829, 180]] as const;
const SPARKS = 9, BLINK = 0.14, FADE = 0.5;

/** Which fire burns at `t`: 0 is the picture's own; never the same twice running. */
export const flameAt = (t: number) => { const k = Math.floor(t * FIRE.fps); return [0, 1, 2, 0, 2, 1][k % 6]!; };
export const blinks = (i: number, t: number) => { const e = EYES[i]!; return t >= e.first && (t - e.first) % e.every < BLINK; };

/** `t`: seconds since the party began, null for the still picture. */
export function drawParty(g: CanvasRenderingContext2D, img: CanvasImageSource, t: number | null) {
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, W, H, 0, 0, W, H);
  if (t === null) return;
  const fx = FIRE.x + FIRE.w / 2, fy = FIRE.y + FIRE.h * 0.7, flame = flameAt(t);
  if (flame) g.drawImage(img, (flame - 1) * FIRE.w, H, FIRE.w, FIRE.h, FIRE.x, FIRE.y, FIRE.w, FIRE.h);
  EYES.forEach((e, i) => { if (blinks(i, t)) g.drawImage(img, e.from, H, e.w, e.h, e.x, e.y, e.w, e.h); });
  STARS.forEach(([x, y], i) => { // now and then one grows a cross
    if (Math.sin(t * (1.3 + i * 0.17) + i * 2.1) < 0.6) return;
    g.fillStyle = '#dce8ff'; g.fillRect(x - 2, y, 6, 2); g.fillRect(x, y - 2, 2, 6);
  });
  for (let i = 0; i < SPARKS; i++) {
    const life = 1.6 + (i % 4) * 0.5, age = t / life + i * 0.37, u = age % 1, way = Math.sin(Math.floor(age) * 2.4 + i * 1.9), size = u < 0.4 ? 4 : 2;
    g.fillStyle = u < 0.5 ? '#ffd870' : u < 0.8 ? '#f08830' : '#a04828';
    g.fillRect(Math.round((fx + way * (18 + 34 * u) + 5 * Math.sin(u * 9 + i)) / 2) * 2, Math.round((fy - 30 - 130 * u) / 2) * 2, size, size);
  }
  const R = 300, warm = 0.13 + 0.025 * Math.sin(t * 7.3) + 0.02 * Math.sin(t * 11.9 + 1), glow = g.createRadialGradient(fx, fy, 20, fx, fy, R);
  glow.addColorStop(0, `rgba(255, 150, 60, ${warm})`); glow.addColorStop(1, 'rgba(255, 110, 40, 0)');
  g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = glow; g.fillRect(fx - R, fy - R, 2 * R, H - fy + R); g.restore();
}

/** The party with "The end" over it, coming out of the dark. */
export function drawEnd(g: CanvasRenderingContext2D, img: CanvasImageSource, t: number, still: boolean, prize: string, hint: string) {
  drawParty(g, img, still ? null : t);
  drawKept(g, 'The end', W / 2, 30, 9, STONE);
  if (prize) drawKept(g, prize, W / 2, 109, 3, GOLD);
  const dark = still ? 0 : 1 - Math.min(1, t / FADE);
  if (dark > 0) { g.fillStyle = `rgba(17, 13, 24, ${dark})`; g.fillRect(0, 0, W, H); }
  drawKept(g, hint, W - 16 - textWidth(hint, 2), H - 26, 2, PLAIN, 'left');
}
