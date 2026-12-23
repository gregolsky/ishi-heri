import { drawPixels } from './pixelArt';
import { drawText, type TextStyle } from './pixelFont';

/** Gold nuggets, the game's money: the picture, and an amount of them. */

export const NUGGET = ['..yyy..', '.yYYyy.', 'yYyyyyk', 'yyyykyk', '.kykkk.'];
export const NUGGET_W = NUGGET[0]!.length;
export const GOLD: TextStyle = { fill: '#ffe890', low: '#e8a840', outline: '#241a1c', lowFrom: 4 };

export const drawNugget = (g: CanvasRenderingContext2D, x: number, y: number, px: number, tint?: string) => drawPixels(g, NUGGET, x, y, px, tint);

/** A nugget icon and a number beside it, from x. */
export function drawAmount(g: CanvasRenderingContext2D, n: number, x: number, y: number, px: number, st: TextStyle = GOLD) {
  drawNugget(g, x, y + px, px);
  drawText(g, String(n), x + (NUGGET_W + 2) * px, y, px, st, 'left');
}
