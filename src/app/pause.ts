import { Layer } from './layer';
import type { Key, Rect } from './menu';
import { GOLD } from './nuggets';
import { drawText, PLAIN, STONE, textHeight, textWidth } from './pixelFont';
import type { VolumeStep } from './sound';

/** The menu Esc opens during a level: a pure step, where its items are, and the picture. main.ts pauses a solo game behind it. */

export type PauseItem = 'Carry on' | 'Restart level' | 'Leave' | 'Sound' | 'Music';
/** Only a pilot alone may start the level again. */
export const menuItems = (solo: boolean): PauseItem[] => solo ? ['Carry on', 'Restart level', 'Leave', 'Sound', 'Music'] : ['Carry on', 'Leave', 'Sound', 'Music'];
/** The two volumes, as sound.ts words them (soundLabel, musicLabel). */
export type Volumes = readonly [sound: string, music: string];
const UNSAID: Volumes = ['Sound', 'Music'];
/** The items with the volumes in their place. */
export const withSound = (items: readonly string[], sound: Volumes) => items.map(i => i === 'Sound' ? sound[0] : i === 'Music' ? sound[1] : i);
/** What a key on the Sound or the Music item does to its volume, or null for nothing. */
export function soundKey(item: PauseItem | undefined, a: Key): VolumeStep | null {
  if ((item !== 'Sound' && item !== 'Music') || (a !== 'left' && a !== 'right' && a !== 'ok')) return null;
  return { what: item === 'Sound' ? 'volume' : 'music', by: a === 'left' ? -1 : a === 'right' ? 1 : 0 };
}

/** What Leave says once it has been chosen: choosing it again leaves, anything else does not. */
export const SURE = 'Leave? Enter again';
/** The level's word, so whoever leaves here can come back here. */
export const wordLine = (word: string) => `Level word: ${word}`;

/** `sure`: Leave was chosen just before. */
export function stepPause(cursor: number, a: Key, solo: boolean, sure = false): { cursor: number; sure?: true; pick?: PauseItem } {
  const items = menuItems(solo), n = items.length;
  switch (a) {
    case 'up': return { cursor: (cursor + n - 1) % n };
    case 'down': return { cursor: (cursor + 1) % n };
    case 'ok': return items[cursor] === 'Leave' && !sure ? { cursor, sure: true } : { cursor, pick: items[cursor]! };
    case 'back': return { cursor, pick: 'Carry on' };
    default: return { cursor };
  }
}

const W = 960, H = 540, PX = 3, PAD = 8;
export const itemRect = (label: string, i: number): Rect => { const w = textWidth(label, PX) + 2 * PAD; return { x: W / 2 - w / 2, y: 250 + i * 44 - PAD, w, h: textHeight(PX) + 2 * PAD }; };
/** The item under a point in canvas pixels, or null. */
export function itemAt(items: readonly string[], x: number, y: number): number | null {
  const i = items.map(itemRect).findIndex(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  return i < 0 ? null : i;
}
export const pauseHit = (x: number, y: number, solo: boolean, sound = UNSAID) => itemAt(withSound(menuItems(solo), sound), x, y);

/** What a screen reader hears. */
export const describePause = (cursor: number, solo: boolean, sure = false, sound = UNSAID) => sure ? `${SURE}. Escape to carry on.` :
  `${solo ? 'Paused' : 'Menu; the game goes on'}. ${withSound(menuItems(solo), sound)[cursor]}, ${cursor + 1} of ${menuItems(solo).length}. Up and Down to move, Enter to choose, Escape to carry on.`;

const card = new Layer();
/** `word`: the level's, or null in a race; `sound`: the volumes; `items`: as two pilots here see them. */
export function drawPause(g: CanvasRenderingContext2D, cursor: number, solo: boolean, sure: boolean, word: string | null, sound = UNSAID, shown: readonly string[] = menuItems(solo).map(i => (sure && i === 'Leave' ? SURE : i))) {
  const items = withSound(shown, sound);
  const w = Math.max(460, ...items.map(l => textWidth(l, PX) + 2 * PAD + 96)); // two pilots' questions are longer
  card.draw(g, JSON.stringify([cursor, solo, items, word]), own => {
    own.fillStyle = 'rgba(16, 10, 24, 0.95)'; own.fillRect(Math.round(W / 2 - w / 2), 170, w, H - 252 + (word ? 40 : 0));
    drawText(own, solo ? 'Paused' : 'The game goes on', W / 2, 192, solo ? 4 : 3, STONE);
    drawItems(own, items, cursor);
    if (word) drawText(own, wordLine(word), W / 2, 472, 2, PLAIN);
  });
}

export function drawItems(g: CanvasRenderingContext2D, items: readonly string[], cursor: number) {
  items.forEach((label, i) => {
    const r = itemRect(label, i), on = i === cursor;
    if (on) { g.fillStyle = 'rgba(20, 12, 28, 0.55)'; g.fillRect(r.x - 40, r.y, r.w + 80, r.h); drawText(g, '>', r.x - 22, r.y + PAD, PX, STONE, 'left'); }
    drawText(g, label, W / 2, r.y + PAD, PX, on ? GOLD : PLAIN);
  });
}
