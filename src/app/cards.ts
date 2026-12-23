import { Layer } from './layer';
import { drawText, PLAIN, STONE, textWidth } from './pixelFont';

/** Full-screen cards over the game: the level's title card (the results after it are results.ts). */

const W = 960, H = 540;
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
export const HOST_LEFT = ['The host has left', 'Enter: back to the title'] as const;
const goodbye = new Layer();
export function drawHostLeft(g: CanvasRenderingContext2D) {
  goodbye.draw(g, 'host left', own => {
    own.fillStyle = SHADE; own.fillRect(0, 0, W, H);
    drawText(own, HOST_LEFT[0], W / 2, 210, 5, STONE);
    drawText(own, HOST_LEFT[1], W / 2, 290, 3, PLAIN);
  });
}

export const OTHER_VERSION = 'The other player has another version';
/** A line at the top of the screen about the other player, or null. The game goes on under it. */
export const noticeOf = (s: { away: boolean; otherVersion: boolean }) =>
  s.away ? 'No word from the other pilot...' : s.otherVersion ? OTHER_VERSION : null;
/** Where a hint goes, clear of the HUD: near the top, or near the bottom while the copter (`y` on the screen) is up there. */
export const hintY = (y: number) => (y < 260 ? 456 : 116);
const help = new Layer();
export function drawHint(g: CanvasRenderingContext2D, lines: readonly string[], y: number) {
  const w = Math.max(...lines.map(l => textWidth(l, 2))) + 24;
  help.draw(g, JSON.stringify([lines, y]), own => {
    own.fillStyle = SHADE; own.fillRect(Math.round(W / 2 - w / 2), y - 8, w, 6 + lines.length * 24);
    lines.forEach((l, i) => drawText(own, l, W / 2, y + i * 24, 2, PLAIN));
  });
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
