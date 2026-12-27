import { buy, equip, isActive, isSupply, ITEMS, levelOf, priceOf, sell, SHELVES, tune, type Gear, type Purse, type Shelf, type Upgrade } from '../core/upgrades';
import type { Tuning } from '../core/tuning';
import { keyAction, type Key, type Rect } from './menu';
import { using, within } from './using';

/** The workshop between levels as a pure state machine: the shelves of upgrades, and the way out. workshopScene.ts draws it. */

/** Focus: slot `col` on shelf `row`; one row past the shelves is Fly on (the slot last looked at stays on show). */
export interface Shop { row: number; col: number; flying: boolean; note: string }
export const OPEN_SHOP: Shop = { row: 0, col: 0, flying: false, note: '' };

/** The workshop as it opens: on the first thing on the shelves this purse can buy, or on Fly on. */
export function openFor(purse: Purse): Shop {
  const u = SHELVES.flatMap((_, row) => onShelf(row)).find(u => buy(purse, u));
  return u ? { ...OPEN_SHOP, row: SHELVES.indexOf(u.shelf), col: onShelf(SHELVES.indexOf(u.shelf)).indexOf(u) } : { ...OPEN_SHOP, flying: true };
}

export type ShopAction = Key | 'sell' | { item: number } | { button: Button };
export type Button = 'buy' | 'sell' | 'fly';

export const onShelf = (row: number): Upgrade[] => ITEMS.filter(u => u.shelf === SHELVES[row]);
export const chosen = (s: Shop): Upgrade => onShelf(s.row)[s.col]!;

/** The menu's keys, plus X (or Delete, or a gamepad's gear button) to sell. */
export const shopKey = (code: string): Key | 'sell' | null => (code === 'KeyX' || code === 'Delete' || code === 'Backspace' || code === 'Pad0Gear' || code === 'Pad1Gear' ? 'sell' : keyAction(code));

export interface ShopStep { shop: Shop; purse: Purse; leave?: boolean }

export function stepShop(s: Shop, a: ShopAction, purse: Purse): ShopStep {
  const stay = (over: Partial<Shop>): ShopStep => ({ shop: { ...s, note: '', ...over }, purse });
  if (typeof a === 'object') {
    if ('item' in a) { const u = ITEMS[a.item]!, row = SHELVES.indexOf(u.shelf); return stay({ row, col: onShelf(row).indexOf(u), flying: false }); }
    return stepShop({ ...s, flying: a.button === 'fly' }, a.button === 'sell' ? 'sell' : 'ok', purse);
  }
  const u = chosen(s), slots = onShelf(s.row).length;
  switch (a) {
    case 'back': return stay({ flying: true });
    case 'up': case 'down': {
      if (s.flying) return stay(a === 'up' ? { flying: false } : {});
      const row = s.row + (a === 'up' ? -1 : 1);
      if (row < 0) return stay({});
      return row >= SHELVES.length ? stay({ flying: true }) : stay({ row, col: Math.min(s.col, onShelf(row).length - 1) });
    }
    case 'left': case 'right': return s.flying ? stay({}) : stay({ col: (s.col + (a === 'left' ? -1 : 1) + slots) % slots });
    case 'sell': {
      const p = s.flying ? null : sell(purse, u);
      return p ? { shop: { ...s, note: `${isSupply(u.id) ? 'Returned' : 'Sold'} for ${p.nuggets - purse.nuggets}.` }, purse: p } : stay({ note: s.flying ? '' : isSupply(u.id) ? 'Nothing to return.' : 'Nothing to sell.' });
    }
    case 'ok': {
      if (s.flying) return { ...stay({}), leave: true };
      const chosen = equip(purse, u), p = chosen ?? buy(purse, u);
      return p ? { shop: { ...s, note: chosen || isActive(u.id) ? `On the gear ${using.touch ? 'button' : 'key'}!` : isSupply(u.id) ? 'Packed!' : 'Fitted!' }, purse: p }
        : stay({ note: priceOf(purse.gear, u) === null ? (isSupply(u.id) ? 'One is enough.' : 'Nothing better to buy.') : 'Not enough nuggets.' });
    }
  }
}

/** The bar of an upgrade now and one level on (the same when there is no next), as shares of its end. */
export function bars(T: Tuning, gear: Gear, u: Upgrade): { now: number; next: number } {
  const n = levelOf(gear, u.id), at = (level: number) => Math.min(1, Math.max(0, u.bar.of(tune(T, level ? { [u.id]: level } : {})) / u.bar.max));
  return { now: at(n), next: at(Math.min(n + 1, u.prices.length)) };
}

// ---------- where things are (960×540), shared by the drawing and the mouse ----------

/** Where each shelf's first slot is, and its plank's width: the lasting upgrades in a column on the right, the next level's items up on the left. */
const SHELF_AT: Record<Shelf, { x: number; y: number; w: number }> = {
  Copter: { x: 530, y: 54, w: 418 }, Cabin: { x: 530, y: 134, w: 418 }, Rescue: { x: 530, y: 214, w: 418 }, Gear: { x: 530, y: 294, w: 418 },
  'For the next level': { x: 30, y: 54, w: 254 },
};
export const slotRect = (row: number, col: number): Rect => { const at = SHELF_AT[SHELVES[row]!]; return { x: at.x + col * 82, y: at.y, w: 80, h: 56 }; };
/** The plank a shelf's slots stand on, wide enough for its name. */
export const plankRect = (row: number): Rect => { const r = slotRect(row, 0); return { x: r.x - 4, y: r.y + r.h, w: SHELF_AT[SHELVES[row]!].w, h: 20 }; };
export const BUTTONS: Record<Button, Rect> = {
  buy: { x: 716, y: 398, w: 216, h: 34 }, sell: { x: 716, y: 440, w: 216, h: 34 }, fly: { x: 716, y: 482, w: 216, h: 38 },
};

/** The same, large enough for a finger. */
const TILES: Record<Button, Rect> = { buy: { x: 716, y: 392, w: 216, h: 64 }, sell: { x: 716, y: 461, w: 105, h: 64 }, fly: { x: 827, y: 461, w: 105, h: 64 } };
export const buttons = () => using.touch ? TILES : BUTTONS;
/** Where the line about the other pilot is, once you wait for them. */
export const SHOP_WAIT: Rect = { x: 700, y: 388, w: 244, h: 140 };

/** What a click at a point in canvas pixels means, or null. */
export function shopHit(x: number, y: number): ShopAction | null {
  const item = ITEMS.findIndex(u => { const row = SHELVES.indexOf(u.shelf), r = slotRect(row, onShelf(row).indexOf(u)); return within(using.touch ? { ...r, w: 82, h: 80 } : r, x, y); }); // a finger may mean the shelf under it
  if (item >= 0) return { item };
  const button = (Object.keys(BUTTONS) as Button[]).find(b => within(buttons()[b], x, y));
  return button ? { button } : null;
}

/** What a screen reader hears (the canvas itself says nothing). */
export function describeShop(s: Shop, purse: Purse): string {
  const money = `${purse.nuggets} nuggets.`;
  if (s.flying) return `Fly on. ${money} Enter to leave the workshop, Up to go back to the shelves.`;
  const u = chosen(s), n = levelOf(purse.gear, u.id), price = priceOf(purse.gear, u);
  if (isSupply(u.id)) return `${s.note} For the next level: ${u.name}: ${u.line} ${n ? 'Packed, used up when the level is cleared. X to return it for its price.' : `Price ${price}, Enter to buy.`} ${money}`.trim();
  const swap = equip(purse, u) ? 'Owned, not in use. Enter to put it on the gear key.' : 'Fully upgraded.';
  return `${s.note} ${u.name}: ${u.line} Level ${n} of ${u.prices.length}. ${price === null ? swap : `Price ${price}, Enter to buy.`} ${n ? 'X to sell.' : ''} ${money}`.trim();
}
