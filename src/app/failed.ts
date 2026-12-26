import { tally } from '../core/goal';
import type { World } from '../core/world';
import { Layer } from './layer';
import { drawItems, sureText, wordLine } from './pause';
import { using } from './using';
import { lostWords } from './results';
import { drawText, PLAIN, STONE, type TextStyle } from './pixelFont';

/** The screen after a failed level: how many were delivered, how many it takes, the level's word, and try again or leave. */

export const FAILED_ITEMS = ['Try again', 'Leave'] as const;

export const failedLines = (w: World): string[] => {
  const { total, need } = tally(w);
  return [`Delivered ${w.delivered} of ${total}, ${need} needed.`, `${lostWords(w.stats).join(', ')}.`];
};

const W = 960, H = 540;
export const RED: TextStyle = { fill: '#ff8070', outline: '#241a1c' };

const card = new Layer();
/** `sure`: Leave was chosen once; `wait`: shown instead of the choice, while the other pilot makes up their mind or once the host is gone; `items`: the choice as two pilots here see it. */
export function drawFailed(g: CanvasRenderingContext2D, w: World, word: string, cursor: number, sure: boolean, wait: string | null, items: readonly string[] = sure ? FAILED_ITEMS.map(l => (l === 'Leave' ? sureText() : l)) : FAILED_ITEMS) {
  const lines = failedLines(w);
  card.draw(g, JSON.stringify([w.level.name, lines, word, cursor, items, wait, using.touch]), own => {
    own.fillStyle = 'rgba(16, 10, 24, 0.6)'; own.fillRect(0, 0, W, H);
    own.fillStyle = '#241a1c'; own.fillRect(180, 80, W - 360, 300);
    own.fillStyle = '#3a2c34'; own.fillRect(184, 84, W - 368, 292);
    own.fillStyle = '#4a3840'; own.fillRect(184, 84, W - 368, 4);
    drawText(own, 'Level failed', W / 2, 104, 5, RED);
    drawText(own, w.level.name, W / 2, 152, 2, STONE);
    lines.forEach((l, i) => drawText(own, l, W / 2, 180 + i * 26, 2, PLAIN));
    if (wait) wait.split('\n').forEach((l, i) => drawText(own, l, W / 2, 262 + i * 26, 2, STONE));
    else drawItems(own, items, cursor);
    drawText(own, wordLine(word), W / 2, 346, 2, PLAIN);
  });
}
