import { allSteps, buy, equip, isActive, isSupply, ITEMS, levelOf, priceOf, sell, SHELVES, stepsOf, SUPPLIES, type Bonus, type Gear, type Purse, type Shelf, type Upgrade } from '../core/upgrades';
import { keyAction, type Key, type Rect } from './menu';
import { using, within } from './using';

/** The workshop between levels as a pure state machine: three shelves of upgrades, the supplies, and the way out. workshopScene.ts draws it. */

export interface Shop {
  /** The item on show, by id: an upgrade (its shelf is then the open one) or a supply (the supplies are then open). */
  item: string;
  /** The upgrade to go back to from the supplies. */
  from: string;
  /** What Enter works: the item, or one of the two buttons below. Only one thing is lit. */
  focus: 'item' | 'supplies' | 'next';
  /** Selling was asked for once: asking again sells. */
  selling: boolean;
  note: string;
}
const at = (item: string): Shop => ({ item, from: item, focus: 'item', selling: false, note: '' });
export const OPEN_SHOP: Shop = at(SHELVES[0]!.items[0]!);

const itemById = (id: string): Upgrade => ITEMS.find(u => u.id === id)!;
export const chosen = (s: Shop): Upgrade => itemById(s.item);
export const onShelf = (s: Shelf): Upgrade[] => s.items.map(itemById);
/** The shelf that is open, or null when the supplies are. */
export const openShelf = (s: Shop): Shelf | null => SHELVES.find(h => h.items.includes(s.item)) ?? null;
/** The first thing on these shelves this purse can buy. */
const firstOf = (purse: Purse, shelves: readonly Shelf[]) => shelves.flatMap(onShelf).find(u => buy(purse, u));

/** The workshop as it opens: on the first upgrade this purse can buy, or, with none, on Next level. */
export function openFor(purse: Purse): Shop {
  const u = firstOf(purse, SHELVES);
  return u ? at(u.id) : { ...OPEN_SHOP, focus: 'next' };
}

export type Button = 'buy' | 'sell' | 'supplies' | 'next' | 'back';
export type ShopAction = Key | 'sell' | { item: string } | { shelf: number } | { button: Button };

/** The menu's keys, plus X (or Delete, or a gamepad's gear button) to sell. */
export const shopKey = (code: string): Key | 'sell' | null => (code === 'KeyX' || code === 'Delete' || code === 'Backspace' || code === 'Pad0Gear' || code === 'Pad1Gear' ? 'sell' : keyAction(code));

export interface ShopStep { shop: Shop; purse: Purse; leave?: boolean }

/** Upgrades lie two in a row, supplies one. */
const COLS = 2;
/** Where an arrow leads from the item on show: another item, or down to the buttons. Left and right go on into the next shelf. */
function walk(s: Shop, a: 'up' | 'down' | 'left' | 'right'): Partial<Shop> {
  const shelf = openShelf(s), list = shelf?.items ?? SUPPLIES.map(u => u.id), cols = shelf ? COLS : 1, i = list.indexOf(s.item), col = i % cols;
  if (a === 'up') return { item: list[i - cols] ?? s.item };
  if (a === 'down') return Math.floor(i / cols) === Math.floor((list.length - 1) / cols) ? { focus: 'supplies' } : { item: list[Math.min(i + cols, list.length - 1)]! };
  if (!shelf) return {};
  const by = a === 'left' ? -1 : 1, beside = list[i + by];
  if (beside && col + by >= 0 && col + by < cols) return { item: beside };
  const next = SHELVES[(SHELVES.indexOf(shelf) + by + SHELVES.length) % SHELVES.length]!.items, row = Math.min(i - col, Math.floor((next.length - 1) / cols) * cols);
  return { item: next[Math.min(row + (by < 0 ? cols - 1 : 0), next.length - 1)]! };
}

/** The bonuses a purse has reached. */
const reached = (p: Purse) => SHELVES.flatMap(s => s.bonuses.filter(b => stepsOf(p.gear, s) >= b.at));

export function stepShop(s: Shop, a: ShopAction, purse: Purse): ShopStep {
  const stay = (over: Partial<Shop>): ShopStep => ({ shop: { ...s, note: '', selling: false, ...over }, purse });
  /** Another item; an upgrade is also where the supplies' Back leads. */
  const to = (id: string) => stay({ item: id, focus: 'item', ...(isSupply(id) ? {} : { from: id }) });
  const u = chosen(s), inSupplies = isSupply(s.item);
  if (typeof a === 'object') {
    if ('item' in a) return to(a.item);
    if ('shelf' in a) { const shelf = SHELVES[a.shelf]!; return openShelf(s) === shelf ? stay({ focus: 'item' }) : to((firstOf(purse, [shelf]) ?? onShelf(shelf)[0]!).id); }
    switch (a.button) {
      case 'back': return to(s.from);
      case 'supplies': return to(inSupplies ? s.from : (SUPPLIES.find(u => buy(purse, u)) ?? SUPPLIES[0]!).id);
      case 'next': return { ...stay({ focus: 'next' }), leave: true };
      default: return stepShop({ ...s, focus: 'item' }, a.button === 'sell' ? 'sell' : 'ok', purse);
    }
  }
  switch (a) {
    case 'back': return inSupplies && s.focus !== 'next' ? to(s.from) : stay({ focus: 'next' });
    case 'up': case 'down': case 'left': case 'right':
      if (s.focus === 'item') { const { item, ...over } = walk(s, a); return item ? to(item) : stay(over); }
      return stay(a === 'up' ? { focus: 'item' } : a === 'left' ? { focus: 'supplies' } : a === 'right' ? { focus: 'next' } : {});
    case 'sell': {
      const p = s.focus === 'item' ? sell(purse, u) : null;
      if (!p) return stay({ note: s.focus === 'item' ? 'Nothing to sell.' : '' });
      return s.selling ? { shop: { ...s, selling: false, note: `Sold for ${p.nuggets - purse.nuggets}.` }, purse: p } : stay({ selling: true });
    }
    case 'ok': {
      if (s.focus !== 'item') return stepShop(s, { button: s.focus }, purse);
      const swapped = equip(purse, u), p = swapped ?? buy(purse, u);
      if (!p) return stay({ note: priceOf(purse.gear, u) === null ? (inSupplies ? 'One is enough.' : 'Nothing better to buy.') : 'Not enough nuggets.' });
      const won = reached(p).find(b => !reached(purse).includes(b));
      return { shop: { ...s, selling: false, note: won ? `Bonus: ${won.line}!` : swapped || isActive(u.id) ? `On the gear ${using.touch ? 'button' : 'key'}!` : inSupplies ? 'Packed!' : 'Fitted!' }, purse: p };
    }
  }
}

/** The one line about the shelf's bonuses: what selling this step loses, what the next one brings, or how far that is. */
export function bonusLine(s: Shop, gear: Gear, shelf: Shelf): { text: string; tone: 'loss' | 'gain' | 'plain' } {
  const n = stepsOf(gear, shelf), lost = shelf.bonuses.find(b => b.at === n), next: Bonus | undefined = shelf.bonuses.find(b => b.at > n);
  if (s.selling && lost) return { text: `Selling loses: ${lost.line}`, tone: 'loss' };
  if (!next) return { text: `Complete: ${shelf.bonuses.at(-1)!.line}`, tone: 'gain' };
  const more = next.at - n;
  return more === 1 && priceOf(gear, chosen(s)) !== null ? { text: `This one brings: ${next.line}`, tone: 'gain' } : { text: `${more} more step${more > 1 ? 's' : ''}: ${next.line}`, tone: 'plain' };
}

// ---------- where things are (960×540), shared by the drawing and the mouse ----------

export const tabRect = (i: number): Rect => ({ x: 12 + i * 315, y: 44, w: 306, h: 60 });
export const PANEL: Rect = { x: 12, y: 101, w: 936, h: 361 };
/** The k-th item of what is open: tiles two in a row for a shelf, one wide row each for the supplies. */
export const itemRect = (k: number, supplies: boolean): Rect => supplies ? { x: 24, y: 114 + k * 88, w: 438, h: 83 } : { x: 24 + (k % COLS) * 222, y: 114 + Math.floor(k / COLS) * 88, w: 216, h: 83 };
/** Where the demo plays. */
export const VIEW: Rect = { x: 475, y: 118, w: 464, h: 261 };
export const BACK_TILE: Rect = { x: 12, y: 40, w: 150, h: 60 }, SUPPLIES_TILE: Rect = { x: 12, y: 470, w: 450, h: 62 }, NEXT_TILE: Rect = { x: 704, y: 470, w: 244, h: 62 };
/** Buy, and Sell where there is something to sell: larger and side by side for a finger. */
export function buySell(owned: boolean): { buy: Rect; sell: Rect | null } {
  if (using.touch) return { buy: { x: 716, y: 392, w: owned ? 105 : 216, h: 60 }, sell: owned ? { x: 827, y: 392, w: 105, h: 60 } : null };
  return { buy: { x: 716, y: 385, w: 216, h: 34 }, sell: owned ? { x: 716, y: 422, w: 216, h: 34 } : null };
}
/** How a finger leaves while waiting for the other pilot: in the place of Buy. */
export const SHOP_WAIT: Rect = { x: 716, y: 392, w: 216, h: 60 };
/** The items on show, in the order they lie. */
export const shown = (s: Shop): Upgrade[] => { const shelf = openShelf(s); return shelf ? onShelf(shelf) : [...SUPPLIES]; };

/** What a click at a point in canvas pixels means, or null. */
export function shopHit(x: number, y: number, s: Shop, gear: Gear): ShopAction | null {
  const shelf = openShelf(s), hit = (r: Rect | null) => !!r && within(r, x, y), k = shown(s).findIndex((_, k) => hit(itemRect(k, !shelf)));
  if (k >= 0) return { item: shown(s)[k]!.id };
  if (shelf) { const i = SHELVES.findIndex((_, i) => hit(tabRect(i))); if (i >= 0) return { shelf: i }; } else if (hit(BACK_TILE)) return { button: 'back' };
  const { buy, sell } = buySell(levelOf(gear, s.item) > 0), all: Record<Exclude<Button, 'back'>, Rect | null> = { buy, sell, supplies: SUPPLIES_TILE, next: NEXT_TILE };
  const button = (Object.keys(all) as (keyof typeof all)[]).find(b => hit(all[b]));
  return button ? { button } : null;
}

/** What a screen reader hears (the canvas itself says nothing). */
export function describeShop(s: Shop, purse: Purse): string {
  const money = `${purse.nuggets} nuggets.`, tidy = (t: string) => t.replace(/ +/g, ' ').trim();
  if (s.focus === 'next') return `Next level. ${money} Enter to leave the workshop, Up to go back to the shelves.`;
  if (s.focus === 'supplies') return `Supplies, used once. Packed: ${SUPPLIES.filter(u => purse.gear[u.id]).map(u => u.name).join(', ') || 'none'}. ${money} Enter to ${isSupply(s.item) ? 'close' : 'open'} them.`;
  const u = chosen(s), n = levelOf(purse.gear, u.id), price = priceOf(purse.gear, u), shelf = openShelf(s), buying = price === null ? '' : `Price ${price}, Enter to buy.`;
  if (s.selling) return tidy(`Sell ${u.name} for ${u.prices[n - 1]}? ${shelf ? `${bonusLine(s, purse.gear, shelf).text}.` : ''} X again to sell.`);
  if (!shelf) return tidy(`${s.note} Supplies, used once: ${u.name}: ${u.line} ${n ? 'Packed, used up when the level is cleared. X to sell it.' : buying} ${money}`);
  const state = price === null ? (equip(purse, u) ? 'Owned, not in use. Enter to put it on the gear key.' : isActive(u.id) ? 'In use.' : 'Full.') : buying;
  return tidy(`${s.note} ${u.name}: ${u.line} Level ${n} of ${u.prices.length}. ${state} ${n ? 'X to sell.' : ''} ${shelf.name}, ${stepsOf(purse.gear, shelf)} of ${allSteps(shelf)} steps. ${bonusLine(s, purse.gear, shelf).text}. ${money}`);
}
