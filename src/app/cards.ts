import type { Rect } from '../core/geom';
import { MARKS } from './pilotMarks';
import { Layer } from './layer';
import { drawText, PLAIN, STONE, textWidth } from './pixelFont';
import { using } from './using';

/** Full-screen cards over the game: the level's title card (the results after it are results.ts). */

export const W = 960, H = 540;
const SHADE = 'rgba(16, 10, 24, 0.6)';

/** The card's last this-many seconds slide it up off the screen. */
export const CARD_SLIDE = 0.3;

/** Whole pixels the title card has slid up with `left` seconds of it to go: still until the slide, then off the top. */
export const cardOffset = (left: number) => left >= CARD_SLIDE ? 0 : Math.round((1 - Math.max(0, left) / CARD_SLIDE) * H);

const card = new Layer();
export function drawTitleCard(g: CanvasRenderingContext2D, heading: string, name: string, left: number) {
  card.draw(g, `${heading} ${name}`, own => {
    own.fillStyle = SHADE; own.fillRect(0, 0, W, H);
    drawText(own, heading, W / 2, 196, 3, PLAIN);
    drawText(own, name, W / 2, 240, 6, STONE);
  }, -cardOffset(left));
}

/** Shown to a guest whose host has gone, over the frozen game. */
export const hostLeft = () => ['The host has left', `${using.touch ? 'Tap' : 'Enter'}: back to the title`] as const;
const goodbye = new Layer();
export function drawHostLeft(g: CanvasRenderingContext2D) {
  const [left, home] = hostLeft();
  goodbye.draw(g, home, own => {
    own.fillStyle = SHADE; own.fillRect(0, 0, W, H);
    drawText(own, left, W / 2, 210, 5, STONE);
    drawText(own, home, W / 2, 290, 3, PLAIN);
  });
}

/** On the room screens; in a game a shorter line, between the display's corners. */
export const OTHER_VERSION = 'The other player has another version. Both: reload the page';
/** A line at the top of the screen about the other player, or null. The game goes on under it. */
export const noticeOf = (s: { away: boolean; otherVersion: boolean; waiting: boolean }) =>
  s.away ? 'No word from the other pilot...' : s.otherVersion ? 'Another version: both reload the page' : s.waiting ? 'Waiting for your friend...' : null;
/** A pilot's number at the left of a hint of their own. */
const PLATE = 26;
/** The size of a hint (`own`: one of two pilots'), and its box about the middle of the screen from row `y` down. */
export const hintBox = (lines: readonly string[], y: number, own = false): Rect => { const w = Math.max(...lines.map(l => textWidth(l, 2))) + 24 + (own ? PLATE : 0); return { x: Math.round((W - w) / 2), y, w, h: 6 + lines.length * 24 }; };
const helps = [new Layer(), new Layer(), new Layer()];
/** In `box` (hintPlace.ts); `n`: which of those that may show at once: 0 for all, or a pilot's own. */
export function drawHint(g: CanvasRenderingContext2D, lines: readonly string[], box: Rect, solid: number, n: number) {
  const mark = n ? MARKS[n - 1]! : null, left = mark ? PLATE : 0;
  g.save(); g.globalAlpha = solid;
  helps[n]!.draw(g, JSON.stringify([lines, box]), own => {
    own.fillStyle = SHADE; own.fillRect(box.x, box.y, box.w, box.h);
    if (mark) { own.fillStyle = mark.cloth; own.fillRect(box.x, box.y, PLATE, box.h); drawText(own, `${n}`, box.x + PLATE / 2, box.y + box.h / 2 - 7, 2, PLAIN); }
    lines.forEach((l, i) => drawText(own, l, box.x + (box.w + left) / 2, box.y + 8 + i * 24, 2, PLAIN));
  });
  g.restore();
}
const bar = new Layer();
/** `y`: the row it is on; lower for two pilots here, whose map is top centre, and solid there: it may lie over a screen's own text. */
export function drawNotice(g: CanvasRenderingContext2D, text: string, y = 80) {
  bar.draw(g, `${y} ${text}`, own => {
    const w = textWidth(text, 2) + 24;
    own.fillStyle = y === 80 ? SHADE : '#241a1c'; own.fillRect(Math.round(W / 2 - w / 2), y - 8, w, 30);
    drawText(own, text, W / 2, y, 2, STONE);
  });
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
