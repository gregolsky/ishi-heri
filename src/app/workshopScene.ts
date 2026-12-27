import { allSteps, equip, isActive, isSupply, levelOf, priceOf, SHELVES, stepsOf, SUPPLIES, type Purse, type Shelf, type Upgrade } from '../core/upgrades';
import { copterById, type World } from '../core/world';
import { Demos } from './demos';
import { BADGES, ICONS } from './gearArt';
import { Layer } from './layer';
import { pilotSprite } from './look';
import type { Rect } from './menu';
import { drawAmount, GOLD, NUGGET_W } from './nuggets';
import { MARKS } from './pilotMarks';
import { drawPixels } from './pixelArt';
import { drawText, PLAIN, STONE, textWidth, type TextStyle } from './pixelFont';
import type { SpriteRenderer } from './spriteRender';
import { plate, using } from './using';
import { BACK_TILE, bonusLine, buySell, chosen, itemRect, NEXT_TILE, onShelf, openShelf, PANEL, SHOP_WAIT, shown, SUPPLIES_TILE, tabRect, VIEW, type Shop } from './workshop';

/** Draws the workshop on the game canvas: three tabs of upgrades or the supplies, the demo of the item on show, and the buttons. */

const W = 960, H = 540;
const DIM: TextStyle = { fill: '#b8a8c8', outline: '#241a1c' };
const SHORT: TextStyle = { fill: '#ff8070', outline: '#241a1c' };
/** Each shelf's colour, and its pale one for the steps done. Colour is never the only sign. */
const HUES: Record<Shelf['id'], readonly [string, string]> = { host: ['#c8483a', '#f0a090'], nut: ['#c08048', '#e8b878'], legs: ['#6aa048', '#a8d078'] };
/** The way out is green, the colour of go, and the only thing that is: its fill, its top edge, both lit, and its fill while waiting. */
const GO = { fill: '#1e7048', edge: '#3c9c6c', lit: '#227846', litEdge: '#7cd8a4', wait: '#1c4030' };
const LIT = '#ffe890';
const ARROW = ['w....', 'www..', 'wwwww', 'www..', 'w....'], ARROW_BACK = ARROW.map(r => [...r].reverse().join(''));

export interface ShopView {
  shop: Shop; purse: Purse;
  /** Waiting for the other pilot: two lines for the way out's place, and the words of the button that leaves (null: none). */
  wait: { lines: readonly string[]; leave: string | null } | null;
  /** Two pilots here, by turns: whose turn, their stone key, and who comes after them. */
  pair?: { turn: 0 | 1; name: string; ok: string; next?: string };
}

export class WorkshopScene {
  private cave = new Layer();
  private counter = new Layer();
  private demos = new Demos();
  /** The item whose demo plays, and since when: a new one starts at its beginning. */
  private playing = { id: '', since: 0 };

  /** `w`: the cleared level, for the pilot; `t`: seconds. */
  draw(g: CanvasRenderingContext2D, v: ShopView, w: World, ownId: number, sprites: SpriteRenderer | null, t: number) {
    g.imageSmoothingEnabled = false;
    this.cave.draw(g, 'cave', paintCave);
    this.counter.draw(g, JSON.stringify([v, using.touch]), own => paintCounter(own, v));
    const id = v.shop.item, pilot = copterById(w, ownId)?.pilot;
    if (this.playing.id !== id) this.playing = { id, since: t };
    if (sprites && pilot) this.demos.draw(g, id, (t - this.playing.since) * 1000, sprites.paintOf(ownId), pilotSprite(pilot), VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  }
}

const fill = (g: CanvasRenderingContext2D, c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const boxed = (g: CanvasRenderingContext2D, r: Rect, c: string) => { fill(g, '#241a1c', r.x, r.y, r.w, r.h); fill(g, c, r.x + 3, r.y + 3, r.w - 6, r.h - 6); };
const halo = (g: CanvasRenderingContext2D, r: Rect) => fill(g, LIT, r.x - 4, r.y - 4, r.w + 8, r.h + 8);
const can = (p: Purse, u: Upgrade) => { const price = priceOf(p.gear, u); return price !== null && price <= p.nuggets; };

/** Everything that changes only with a key press. */
function paintCounter(g: CanvasRenderingContext2D, v: ShopView) {
  const { shop, purse } = v, shelf = openShelf(shop);
  heading(g, v);
  boxed(g, PANEL, shelf ? '#4a3840' : '#6e4e34'); // slate for the upgrades, hide for the supplies
  if (shelf) SHELVES.forEach((s, i) => tab(g, purse, s, i, s === shelf));
  else {
    button(g, BACK_TILE, 'Back', 'quiet', 12); drawPixels(g, ARROW_BACK, 40, 63, 3);
    drawText(g, 'Supplies', 184, 60, 3, GOLD, 'left'); drawText(g, 'use once', 344, 67, 2, DIM, 'left');
  }
  shown(shop).forEach((u, k) => (shelf ? tile : ration)(g, v, u, itemRect(k, !shelf)));
  // the item's picture, under its demo: seen until that is here, and where there is none
  fill(g, '#241a1c', VIEW.x - 4, VIEW.y - 4, VIEW.w + 8, VIEW.h + 8); fill(g, '#302430', VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  const icon = ICONS[shop.item]!; drawPixels(g, icon, VIEW.x + (VIEW.w - icon[0]!.length * 10) / 2, VIEW.y + (VIEW.h - icon.length * 10) / 2, 10);
  slab(g, v, shelf);
  suppliesButton(g, v);
  wayOut(g, v);
}

function heading(g: CanvasRenderingContext2D, v: ShopView) {
  if (v.pair) {
    fill(g, '#241a1c', 14, 6, 32, 32); fill(g, MARKS[v.pair.turn].cloth, 16, 8, 28, 28); drawText(g, String(v.pair.turn + 1), 30, 12, 3, PLAIN);
    drawText(g, `Workshop: ${v.pair.name}`, 58, 8, 4, STONE, 'left');
  } else drawText(g, 'Workshop', 24, 8, 4, STONE, 'left');
  drawAmount(g, v.purse.nuggets, W - 22 - textWidth(String(v.purse.nuggets), 4) - (NUGGET_W + 2) * 4, 6, 4);
}

function tab(g: CanvasRenderingContext2D, purse: Purse, s: Shelf, i: number, on: boolean) {
  const r = tabRect(i), n = stepsOf(purse.gear, s), all = allSteps(s), x = r.x + 14, y = r.y + 16;
  fill(g, '#241a1c', r.x, r.y, r.w, r.h + (on ? 8 : 0)); fill(g, on ? '#4a3840' : '#302430', r.x + 3, r.y + 3, r.w - 6, r.h - (on ? -8 : 6)); // the open one runs into the panel
  if (on) fill(g, HUES[s.id][0], r.x + 3, r.y + 3, r.w - 6, 4);
  if (n >= all) ring(g, x - 8, y - 8, 43);
  drawPixels(g, BADGES[s.id], x, y, 3);
  drawText(g, s.name, r.x + 58, r.y + 13, 2, on ? GOLD : PLAIN, 'left');
  // a square a step; those that bring a bonus are bigger
  for (let k = 1, px = r.x + 58; k <= all; k++) {
    const big = s.bonuses.some(b => b.at === k), side = big ? 16 : 10, py = r.y + 42 - side / 2;
    fill(g, '#241a1c', px, py, side, side); fill(g, k <= n ? HUES[s.id][1] : big ? '#7a6470' : '#5c4a54', px + 2, py + 2, side - 4, side - 4); px += side + 3;
  }
  if (!on && onShelf(s).some(u => can(purse, u))) { fill(g, '#241a1c', r.x + r.w - 24, r.y + 12, 14, 14); fill(g, '#ffd040', r.x + r.w - 22, r.y + 14, 10, 10); fill(g, '#fff0a0', r.x + r.w - 22, r.y + 14, 4, 4); } // gold: you can buy something here
}
/** A gold ring: every step done. */
function ring(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  for (const [dx, dy, w, h] of [[4, 0, s - 8, 3], [4, s - 3, s - 8, 3], [0, 4, 3, s - 8], [s - 3, 4, 3, s - 8], [2, 2, 3, 3], [s - 5, 2, 3, 3], [2, s - 5, 3, 3], [s - 5, s - 5, 3, 3]] as const) fill(g, '#ffd040', x + dx, y + dy, w, h);
}

/** An item's ground, framed when it is lit. */
function ground(g: CanvasRenderingContext2D, v: ShopView, u: Upgrade, r: Rect, plain: string, lit: string) {
  const on = v.shop.item === u.id && v.shop.focus === 'item', e = on ? 3 : 0;
  if (on) fill(g, LIT, r.x, r.y, r.w, r.h);
  fill(g, on ? lit : plain, r.x + e, r.y + e, r.w - 2 * e, r.h - 2 * e);
}
/** The next step's price, or what the item is once there is none. */
function price(g: CanvasRenderingContext2D, purse: Purse, u: Upgrade, x: number, y: number) {
  const p = priceOf(purse.gear, u), spare = !!equip(purse, u);
  if (p !== null) drawAmount(g, p, x + 8, y, 2, can(purse, u) ? GOLD : SHORT);
  else drawText(g, spare ? 'Owned' : isActive(u.id) ? 'In use' : isSupply(u.id) ? 'Packed' : 'Full', x, y, 2, spare ? DIM : GOLD, 'left');
}
function tile(g: CanvasRenderingContext2D, v: ShopView, u: Upgrade, r: Rect) {
  const icon = ICONS[u.id]!;
  ground(g, v, u, r, '#3a2c36', '#5c4850');
  drawText(g, u.name, r.x + 14, r.y + 12, 2, PLAIN, 'left');
  drawPixels(g, icon, r.x + 46 - icon[0]!.length * 1.5, r.y + 55 - icon.length * 1.5, 3);
  u.prices.forEach((_, k) => { fill(g, '#241a1c', r.x + 84 + k * 14, r.y + 50, 10, 10); fill(g, k < levelOf(v.purse.gear, u.id) ? '#ffd040' : '#6a5860', r.x + 86 + k * 14, r.y + 52, 6, 6); });
  price(g, v.purse, u, r.x + 132, r.y + 48);
}
function ration(g: CanvasRenderingContext2D, v: ShopView, u: Upgrade, r: Rect) {
  const icon = ICONS[u.id]!, y = r.y + (r.h - 14) / 2;
  ground(g, v, u, r, '#5a4030', '#8a6440');
  drawPixels(g, icon, r.x + 48 - icon[0]!.length * 2, r.y + r.h / 2 - icon.length * 2, 4);
  drawText(g, u.name, r.x + 100, y, 2, PLAIN, 'left'); price(g, v.purse, u, r.x + 340, y);
}

/** Under the shelves: the item on show in words, with Buy and Sell. */
function slab(g: CanvasRenderingContext2D, v: ShopView, shelf: Shelf | null) {
  const { shop, purse } = v, u = chosen(shop), n = levelOf(purse.gear, u.id), p = priceOf(purse.gear, u);
  drawText(g, u.name, 28, 384, 3, GOLD, 'left'); drawText(g, u.line, 28, 414, 2, PLAIN, 'left');
  if (isActive(u.id)) drawText(g, `${using.touch ? 'Gear button' : 'Gear key: Shift'}. One at a time.`, 44 + textWidth(u.name, 3), 391, 2, DIM, 'left');
  const line = shop.note ? { text: shop.note, tone: 'gain' as const } : shelf && bonusLine(shop, purse.gear, shelf);
  if (line) drawText(g, line.text, 28, 437, 2, { loss: SHORT, gain: GOLD, plain: DIM }[line.tone], 'left');
  if (v.wait) { if (v.wait.leave) button(g, SHOP_WAIT, v.wait.leave, 'quiet'); return; }
  const at = buySell(n > 0), key = (k: string, words: string) => using.touch || shop.focus !== 'item' ? words : `${k}: ${words.toLowerCase()}`, tight = using.touch && n > 0;
  const swap = !!equip(purse, u), short = p === null ? 0 : p - purse.nuggets;
  if (swap) button(g, at.buy, tight ? 'Use' : key(v.pair?.ok ?? 'Enter', 'Use this'), 'main');
  else if (p !== null && short <= 0) button(g, at.buy, key(v.pair?.ok ?? 'Enter', `Buy ${p}`), 'main');
  else button(g, at.buy, p !== null ? `Need ${short}${tight ? '' : ' more'}` : isActive(u.id) ? 'In use' : shelf ? 'Full' : 'Packed', 'off');
  if (at.sell) button(g, at.sell, key('X', shop.selling ? 'Sell?' : `Sell ${u.prices[n - 1]}`), shop.selling ? 'ask' : 'quiet');
}

function button(g: CanvasRenderingContext2D, r: Rect, label: string, rank: 'main' | 'quiet' | 'off' | 'ask', dx = 0) {
  if (rank === 'main') plate(g, r); else boxed(g, r, { quiet: '#5c4850', off: '#40323a', ask: '#8a2c30' }[rank]);
  drawText(g, label, r.x + r.w / 2 + dx, r.y + (r.h - 14) / 2, 2, rank === 'off' ? DIM : PLAIN);
}

/** The bag for the next level: what is packed lies in it, with an empty place for the rest. */
function suppliesButton(g: CanvasRenderingContext2D, v: ShopView) {
  const r = SUPPLIES_TILE;
  if (v.shop.focus === 'supplies') halo(g, r);
  if (openShelf(v.shop)) plate(g, r); else boxed(g, r, '#6e4e34'); // open: part of the brown panel above, not a second lit thing
  drawText(g, 'Supplies', r.x + 16, r.y + 12, 2, PLAIN, 'left'); drawText(g, 'use once', r.x + 16, r.y + 35, 2, { fill: '#e8c8a0', outline: '#241a1c' }, 'left');
  SUPPLIES.forEach((u, i) => {
    const x = r.x + 262 + i * 56, y = r.y + 10, packed = levelOf(v.purse.gear, u.id) > 0, icon = ICONS[u.id]!;
    fill(g, '#241a1c', x, y, 46, 42); fill(g, packed ? '#c89858' : '#4e3020', x + 2, y + 2, 42, 38);
    if (packed) drawPixels(g, icon, x + (46 - icon[0]!.length * 3) / 2, y + (42 - icon.length * 3) / 2, 3);
  });
}

/** On to the next level, or to the other pilot's turn; dark while waiting. */
function wayOut(g: CanvasRenderingContext2D, v: ShopView) {
  const r = NEXT_TILE, on = v.shop.focus === 'next' && !v.wait;
  if (v.wait) { boxed(g, r, GO.wait); v.wait.lines.forEach((l, i) => drawText(g, l, r.x + r.w / 2, r.y + 12 + i * 23, 2, PLAIN)); return; }
  if (on) halo(g, r);
  boxed(g, r, on ? GO.lit : GO.fill); fill(g, on ? GO.litEdge : GO.edge, r.x + 3, r.y + 3, r.w - 6, 4);
  if (v.pair?.next) { drawText(g, 'Done', r.x + 16, r.y + 12, 2, PLAIN, 'left'); drawText(g, `Next: ${v.pair.next}`, r.x + 16, r.y + 35, 2, PLAIN, 'left'); }
  else drawText(g, 'Next level', r.x + 16, r.y + 21, 3, PLAIN, 'left');
  drawPixels(g, ARROW, r.x + r.w - 32, r.y + r.h / 2 - 7, 3);
}

/** The cave: rock in dithered bands lighter toward the fire, stalactites. Painted once, on a 4 px grid. */
function paintCave(g: CanvasRenderingContext2D) {
  const C = 4, BANDS = ['#5c3a38', '#4a3036', '#3a2830', '#2c202a', '#221a24'];
  const hash = (n: number) => { const v = Math.sin(n * 91.7) * 4375.5; return v - Math.floor(v); };
  for (let y = 0; y < H; y += C) for (let x = 0; x < W; x += C) {
    const far = Math.hypot((x - 500) / 1.3, y - 366) / 110, odd = ((x + y) / C) % 2 ? 0.25 : -0.25;
    g.fillStyle = BANDS[Math.min(BANDS.length - 1, Math.max(0, Math.floor(far + odd)))]!; g.fillRect(x, y, C, C);
  }
  for (let i = 0; i < 17; i++) { // stalactites, each narrowing in steps
    const x = Math.round((i * 58 + hash(i) * 40) / C) * C, len = 24 + Math.round(hash(i + 50) * 14) * C;
    for (let y = 0; y < len; y += C) { const half = Math.round((1 - y / len) * 4) * C; g.fillStyle = '#1a141c'; g.fillRect(x - half, y, 2 * half, C); g.fillStyle = '#3a2c36'; g.fillRect(x + half - C, y, C, C); }
  }
}
