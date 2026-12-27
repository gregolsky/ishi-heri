import { copterById, newWorld, type World } from '../core/world';
import { equip, fitted, isActive, isSupply, levelOf, priceOf, SHELVES, type Purse } from '../core/upgrades';
import { ICONS } from './gearArt';
import { Layer } from './layer';
import { drawAmount, GOLD, NUGGET_W } from './nuggets';
import { drawPixels } from './pixelArt';
import { SHOWN_2 } from './pilotMarks';
import { drawText, PLAIN, STONE, textWidth, type TextStyle } from './pixelFont';
import type { SpriteRenderer } from './spriteRender';
import { plate, using } from './using';
import { bars, buttons, chosen, onShelf, plankRect, slotRect, type Button, type Shop } from './workshop';

/** Draws the workshop on the game canvas: the copter in the cave, the shelves, and the slab with the chosen upgrade. */

const W = 960, H = 540, GROUND = 366;
const SHOWN = -1;
const DIM: TextStyle = { fill: '#b8a8c8', outline: '#241a1c' };
const SHORT: TextStyle = { fill: '#ff8070', outline: '#241a1c' };

/** What the way out says while waiting: null shows the Fly on button. */
export interface ShopView { shop: Shop; purse: Purse; wait: string | null; /** Two pilots here, by turns: whose turn, their stone key, and what the way out says. */ who?: string; ok?: string; fly?: string }

export class WorkshopScene {
  private cave = new Layer();
  private counter = new Layer();
  /** The copter on show, kept until the purse changes: fitting it copies the whole tuning table. */
  private shown: { purse: Purse; from: World; pilot: string; world: World } | null = null;

  /** `w`: the cleared level, for the pilot and the game's tuning; `t`: seconds. */
  draw(g: CanvasRenderingContext2D, v: ShopView, w: World, ownId: number, sprites: SpriteRenderer | null, t: number) {
    g.imageSmoothingEnabled = false;
    this.cave.draw(g, 'cave', paintCave);
    this.fire(g, t);
    this.copter(g, v.purse, w, ownId, sprites);
    this.counter.draw(g, JSON.stringify([v, using.touch]), own => this.paintCounter(own, v, w));
  }

  /** Everything in front that changes only with a key press: shelves, slab and purse. */
  private paintCounter(g: CanvasRenderingContext2D, v: ShopView, w: World) {
    drawText(g, v.who ? `Workshop: ${v.who}` : 'Workshop', 24, 18, 4, STONE, 'left');
    drawAmount(g, v.purse.nuggets, W - 28 - textWidth(String(v.purse.nuggets), 4) - (NUGGET_W + 2) * 4, 14, 4);
    SHELVES.forEach((name, row) => {
      const p = plankRect(row);
      g.fillStyle = '#241a1c'; g.fillRect(p.x, p.y, p.w, p.h);
      g.fillStyle = '#8a5430'; g.fillRect(p.x + 2, p.y + 2, p.w - 4, 14);
      g.fillStyle = '#5a3420'; g.fillRect(p.x + 2, p.y + 16, p.w - 4, 2);
      drawText(g, name === 'Gear' ? (using.touch ? 'Gear button: one at a time' : 'Gear key: Shift. One at a time') : name, p.x + 12, p.y + 2, 2, PLAIN, 'left');
      onShelf(row).forEach((_, col) => this.slot(g, v, row, col));
    });
    this.slab(g, v, w);
  }

  /** The copter as it flies, 1.5 times its size (below the shelf for the next level), wearing what is installed. */
  private copter(g: CanvasRenderingContext2D, purse: Purse, w: World, ownId: number, sprites: SpriteRenderer | null) {
    const pilot = copterById(w, ownId)?.pilot;
    if (!sprites || !pilot) return;
    if (this.shown?.purse !== purse || this.shown.pilot !== pilot || this.shown.from !== w) {
      // its own id, so it does not borrow the pose the real copter landed in
      const id = ownId === 1 ? SHOWN_2 : SHOWN, gear = fitted(purse), world = { ...newWorld(w.level, [pilot], w.T, [gear]), gear: { [id]: gear } };
      Object.assign(world.copters[0]!, { id, x: 0, y: -w.T.copter.h / 2, ground: true });
      this.shown = { purse, from: w, pilot, world };
    }
    const shown = this.shown.world;
    g.save(); g.translate(262, GROUND); g.scale(1.5, 1.5);
    sprites.drawCopter(g, shown, shown.copters[0]!);
    g.restore();
  }

  private fire(g: CanvasRenderingContext2D, t: number) {
    const flick = Math.floor(t * 8);
    g.fillStyle = `rgba(255, 150, 60, ${0.05 + 0.02 * (flick % 3)})`;
    for (const r of [150, 110, 70]) g.fillRect(500 - r, GROUND - r, 2 * r, r);
    drawPixels(g, ['.b....b.', '..b..b..', 'bbbbbbbb'], 484, GROUND - 14, 4);
    const tongues = [['...r....', '..rr.r..', '..ryrr..', '.rryyrr.', '.ryYYyr.'], ['....r...', '.r..rr..', '.rrryr..', '.ryyyrr.', '.ryYYyr.']];
    drawPixels(g, tongues[flick % 2]!, 484, GROUND - 36, 4);
  }

  private slot(g: CanvasRenderingContext2D, v: ShopView, row: number, col: number) {
    const r = slotRect(row, col), u = onShelf(row)[col]!, n = levelOf(v.purse.gear, u.id), price = priceOf(v.purse.gear, u);
    const looked = v.shop.row === row && v.shop.col === col, icon = ICONS[u.id]!;
    if (looked) {
      g.fillStyle = v.shop.flying ? '#6a5860' : '#ffe890'; g.fillRect(r.x, r.y, r.w, r.h);
      g.fillStyle = '#4a3840'; g.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
    }
    drawPixels(g, icon, r.x + 12 + (r.w - 12 - icon[0]!.length * 3) / 2, r.y + 38 - icon.length * 3, 3);
    u.prices.forEach((_, i) => { g.fillStyle = '#241a1c'; g.fillRect(r.x + 6, r.y + 5 + i * 12, 10, 10); g.fillStyle = i < n ? '#ffd040' : '#6a5860'; g.fillRect(r.x + 8, r.y + 7 + i * 12, 6, 6); });
    if (price === null) drawText(g, equip(v.purse, u) ? 'Owned' : isActive(u.id) ? 'In use' : isSupply(u.id) ? 'Packed' : 'Fitted', r.x + r.w / 2, r.y + 40, 2, equip(v.purse, u) ? DIM : GOLD);
    else drawAmount(g, price, r.x + (r.w - textWidth(String(price), 2) - (NUGGET_W + 2) * 2) / 2, r.y + 40, 2, price > v.purse.nuggets ? SHORT : GOLD);
  }

  private slab(g: CanvasRenderingContext2D, v: ShopView, w: World) {
    const u = chosen(v.shop), n = levelOf(v.purse.gear, u.id), price = priceOf(v.purse.gear, u);
    g.fillStyle = '#241a1c'; g.fillRect(12, 384, W - 24, H - 392);
    g.fillStyle = '#4a3840'; g.fillRect(16, 388, W - 32, H - 400);
    g.fillStyle = '#5c4850'; g.fillRect(16, 388, W - 32, 3);
    drawText(g, u.name, 32, 400, 3, GOLD, 'left');
    const once = isSupply(u.id);
    drawText(g, once ? (n ? 'Packed for the next level' : 'For one level only') : n ? `Installed ${n} of ${u.prices.length}` : 'Not installed', 48 + textWidth(u.name, 3), 407, 2, DIM, 'left');
    drawText(g, u.line, 32, 430, 2, PLAIN, 'left');
    const { now, next } = bars(w.T, v.purse.gear, u);
    drawText(g, u.bar.label, 32, 456, 2, DIM, 'left');
    this.bar(g, 'Now', now, 478, '#d8c8a8');
    if (price !== null) this.bar(g, 'Next', next, 500, '#7ac860');
    if (v.shop.note) drawText(g, v.shop.note, 690 - textWidth(v.shop.note, 2), 456, 2, GOLD, 'left');
    if (v.wait) { v.wait.split('\n').forEach((l, i) => drawText(g, l, 824, 430 + i * 24, 2, PLAIN)); return; }
    const swap = !!equip(v.purse, u);
    if (using.touch) {
      this.button(g, 'buy', swap ? 'Use it' : price === null ? (isActive(u.id) ? 'In use' : once ? 'Packed' : 'Fully fitted') : `Buy ${price}`, swap || (price !== null && price <= v.purse.nuggets));
      this.button(g, 'sell', `${once ? 'Return' : 'Sell'}${n ? ` ${u.prices[n - 1]}` : ''}`, n > 0);
      this.button(g, 'fly', 'Fly on', true);
      return;
    }
    const ok = v.ok ?? 'Enter';
    this.button(g, 'buy', swap ? `${ok}: use it` : price === null ? (isActive(u.id) ? 'In use' : once ? 'Packed' : 'Fully fitted') : `${ok}: buy ${price}`, swap || (price !== null && price <= v.purse.nuggets));
    this.button(g, 'sell', `${v.ok === 'Stone' ? 'Gear' : 'X'}: ${once ? 'return' : 'sell'}${n ? ` ${u.prices[n - 1]}` : ''}`, n > 0);
    this.button(g, 'fly', v.fly ?? 'Fly on', true, v.shop.flying);
  }

  private bar(g: CanvasRenderingContext2D, label: string, share: number, y: number, colour: string) {
    drawText(g, label, 32, y, 2, PLAIN, 'left');
    g.fillStyle = '#241a1c'; g.fillRect(96, y - 1, 594, 16);
    g.fillStyle = '#5c4850'; g.fillRect(98, y + 1, 590, 12);
    g.fillStyle = colour; g.fillRect(98, y + 1, Math.round(590 * share), 12);
  }

  private button(g: CanvasRenderingContext2D, b: Button, label: string, live: boolean, focus = false) {
    const r = buttons()[b];
    if (using.touch && live) { plate(g, r); drawText(g, label, r.x + r.w / 2, r.y + (r.h - 14) / 2, 2, PLAIN); return; }
    g.fillStyle = focus ? '#ffe890' : '#241a1c'; g.fillRect(r.x, r.y, r.w, r.h);
    g.fillStyle = live ? '#7a4a30' : '#40323a'; g.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
    drawText(g, focus ? `> ${label}` : label, r.x + r.w / 2, r.y + (r.h - 14) / 2, 2, focus ? GOLD : live ? PLAIN : DIM);
  }
}

/** The cave: rock in dithered bands lighter toward the fire, stalactites, and a stone floor. Painted once, on a 4 px grid. */
function paintCave(g: CanvasRenderingContext2D) {
  const C = 4, BANDS = ['#5c3a38', '#4a3036', '#3a2830', '#2c202a', '#221a24'];
  const hash = (n: number) => { const v = Math.sin(n * 91.7) * 4375.5; return v - Math.floor(v); };
  for (let y = 0; y < H; y += C) for (let x = 0; x < W; x += C) {
    const far = Math.hypot((x - 500) / 1.3, y - GROUND) / 110, odd = ((x + y) / C) % 2 ? 0.25 : -0.25;
    g.fillStyle = BANDS[Math.min(BANDS.length - 1, Math.max(0, Math.floor(far + odd)))]!; g.fillRect(x, y, C, C);
  }
  for (let i = 0; i < 17; i++) { // stalactites, each narrowing in steps
    const x = Math.round((i * 58 + hash(i) * 40) / C) * C, len = 24 + Math.round(hash(i + 50) * 14) * C;
    for (let y = 0; y < len; y += C) { const half = Math.round((1 - y / len) * 4) * C; g.fillStyle = '#1a141c'; g.fillRect(x - half, y, 2 * half, C); g.fillStyle = '#3a2c36'; g.fillRect(x + half - C, y, C, C); }
  }
  g.fillStyle = '#241a1c'; g.fillRect(0, GROUND, W, H - GROUND);
  g.fillStyle = '#8a7468'; g.fillRect(0, GROUND, W, 4);
  g.fillStyle = '#5c4a48'; g.fillRect(0, GROUND + 4, W, 14);
  for (let i = 0; i < 24; i++) { g.fillStyle = '#4a3a3a'; g.fillRect(Math.round(hash(i + 9) * 240) * C, GROUND + 8, 12 + Math.round(hash(i + 30) * 6) * C, C); }
}
