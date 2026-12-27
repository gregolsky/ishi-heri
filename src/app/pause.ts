import { Layer } from './layer';
import type { Key, Rect } from './menu';
import { GOLD } from './nuggets';
import { drawText, PLAIN, STONE, textHeight, textWidth } from './pixelFont';
import type { VolumeStep } from './sound';
import { plate, tiles, using, within } from './using';

/** The menu Esc opens during a level: a pure step, where its items are, and the picture. main.ts pauses a solo game behind it. */

export type PauseItem = 'Continue' | 'Restart level' | 'Leave' | 'Sound' | 'Music';
/** Only a pilot alone may start the level again. */
export const menuItems = (solo: boolean): PauseItem[] => solo ? ['Continue', 'Restart level', 'Leave', 'Sound', 'Music'] : ['Continue', 'Leave', 'Sound', 'Music'];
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
export const sureText = () => using.touch ? 'Really leave?' : SURE;
/** The level's word, so whoever leaves here can come back here. */
export const wordLine = (word: string) => `Level code: ${word}`;

/** `sure`: Leave was chosen just before. */
export function stepPause(cursor: number, a: Key, solo: boolean, sure = false): { cursor: number; sure?: true; pick?: PauseItem } {
  const items = menuItems(solo), n = items.length;
  switch (a) {
    case 'up': return { cursor: (cursor + n - 1) % n };
    case 'down': return { cursor: (cursor + 1) % n };
    case 'ok': return items[cursor] === 'Leave' && !sure ? { cursor, sure: true } : { cursor, pick: items[cursor]! };
    case 'back': return { cursor, pick: 'Continue' };
    default: return { cursor };
  }
}

const W = 960, H = 540, PX = 3, PAD = 8;
/** The Sound and the Music item have a minus at the left end and a plus at the right one, this wide; the item keeps its width whatever the volume. */
const isVolume = (label: string) => /^(Sound|Music)\b/.test(label), sideOf = () => using.touch ? 80 : 44, VOLUME_W = 300;
export const itemRect = (label: string, i: number): Rect => { const w = isVolume(label) ? VOLUME_W : textWidth(label, PX) + 2 * PAD; return { x: W / 2 - w / 2, y: 250 + i * 44 - PAD, w, h: textHeight(PX) + 2 * PAD }; };
/** For touch: a choice of two side by side, the pause menu in two columns; of its five items Leave has a row alone, so that a finger meant for a minus never lands on it. */
function rectsOf(items: readonly string[]): Rect[] {
  if (!using.touch) return items.map(itemRect);
  if (items.length <= 2) return tiles(items.length, 2, { x: 196, y: 254, w: 568, h: 80 });
  const box = { x: 176, y: 226, w: 608, h: 258 };
  if (items.length !== 5) return tiles(items.length, 2, box);
  const [go, again, leave, , sound, music] = tiles(6, 2, box);
  return [go!, again!, { ...leave!, w: music!.x + music!.w - leave!.x }, sound!, music!];
}
/** The item under a point in canvas pixels, or null. */
export function itemAt(items: readonly string[], x: number, y: number): number | null {
  const i = rectsOf(items).findIndex(r => within(r, x, y));
  return i < 0 ? null : i;
}
/** The pause menu's item under a point, and the key a click there stands for: Left on a minus, Right on a plus, else Enter. */
export function pauseHit(x: number, y: number, solo: boolean): { item: number; key: 'left' | 'right' | 'ok' } | null {
  const items = menuItems(solo), item = itemAt(items, x, y);
  if (item === null) return null;
  const r = rectsOf(items)[item]!, side = isVolume(items[item]!) ? sideOf() : 0;
  return { item, key: x < r.x + side ? 'left' : x >= r.x + r.w - side ? 'right' : 'ok' };
}

/** What a screen reader hears. */
export const describePause = (cursor: number, solo: boolean, sure = false, sound = UNSAID) => sure ? `${sureText()}. Escape to continue.` :
  `${solo ? 'Paused' : 'Menu; the game goes on'}. ${withSound(menuItems(solo), sound)[cursor]}, ${cursor + 1} of ${menuItems(solo).length}. Up and Down to move, Enter to choose, Escape to continue.`;

const card = new Layer();
/** `word`: the level's, or null in a race; `sound`: the volumes; `items`: as two pilots here see them. */
export function drawPause(g: CanvasRenderingContext2D, cursor: number, solo: boolean, sure: boolean, word: string | null, sound = UNSAID, shown: readonly string[] = menuItems(solo).map(i => (sure && i === 'Leave' ? sureText() : i))) {
  const items = withSound(shown, sound);
  const w = Math.max(460, ...items.map(l => textWidth(l, PX) + 2 * PAD + 96)); // two pilots' questions are longer
  card.draw(g, JSON.stringify([cursor, solo, items, word, using.touch]), own => {
    own.fillStyle = 'rgba(16, 10, 24, 0.95)';
    if (using.touch) own.fillRect(160, 130, 640, 370); else own.fillRect(Math.round(W / 2 - w / 2), 170, w, H - 252 + (word ? 40 : 0));
    drawText(own, solo ? 'Paused' : 'The game goes on', W / 2, using.touch ? 148 : 192, solo ? 4 : 3, STONE);
    drawItems(own, items, cursor);
    if (word) drawText(own, wordLine(word), W / 2, using.touch ? 196 : 472, 2, PLAIN);
  });
}

export function drawItems(g: CanvasRenderingContext2D, items: readonly string[], cursor: number) {
  const at = rectsOf(items);
  items.forEach((label, i) => {
    const r = at[i]!, on = i === cursor, sides = isVolume(label);
    if (using.touch && sides) { // the name over its volume: beside each other they do not fit between the two buttons
      plate(g, r); drawSides(g, r);
      label.split(': ').forEach((l, k) => drawText(g, l, r.x + r.w / 2, r.y + r.h / 2 - 25 + k * 29, PX, PLAIN));
      return;
    }
    if (using.touch) { plate(g, r); drawText(g, label, r.x + r.w / 2, r.y + (r.h - textHeight(PX)) / 2, PX, PLAIN); return; }
    if (on) { g.fillStyle = 'rgba(20, 12, 28, 0.55)'; g.fillRect(r.x - 40, r.y, r.w + 80, r.h); drawText(g, '>', r.x - 22, r.y + PAD, PX, STONE, 'left'); }
    if (sides) drawSides(g, r);
    drawText(g, label, W / 2, r.y + PAD, PX, on ? GOLD : PLAIN);
  });
}

function drawSides(g: CanvasRenderingContext2D, r: Rect) {
  const w = sideOf(), px = using.touch ? 5 : PX;
  for (const [x, sign] of [[r.x, '-'], [r.x + r.w - w, '+']] as const) {
    plate(g, { ...r, x, w }, true);
    drawText(g, sign, x + w / 2, r.y + (r.h - textHeight(px)) / 2, px, PLAIN);
  }
}
