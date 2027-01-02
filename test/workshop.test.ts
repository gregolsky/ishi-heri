import { describe, expect, it, vi } from 'vitest';
import { AfterLevel, DEAF } from '../src/app/afterLevel';
import { drawFailed } from '../src/app/failed';
import { Layer } from '../src/app/layer';
import { drawPause } from '../src/app/pause';
import { WorkshopScene } from '../src/app/workshopScene';
import { route } from '../src/app/route';
import { nuggetAt } from '../src/app/nuggetFx';
import { parsePurse, PurseStore } from '../src/app/purse';
import { counted, COUNT_UP, levelLines, PAY_ROWS, table } from '../src/app/results';
import { BACK_TILE, bonusLine, buySell, chosen, describeShop, itemRect, NEXT_TILE, onShelf, openFor, openShelf, OPEN_SHOP, PANEL, SHOP_WAIT, shopHit, shopKey, shown, stepShop, SUPPLIES_TILE, tabRect, VIEW, type Shop, type ShopAction } from '../src/app/workshop';
import { testLevel } from '../src/core/level';
import { newWorld } from '../src/core/world';
import { newStats, pilotStats } from '../src/core/stats';
import { EMPTY_PURSE, activeOf, ITEMS, SHELVES, SUPPLIES, UPGRADES, type Purse } from '../src/core/upgrades';
import { textWidth } from '../src/app/pixelFont';
import { using } from '../src/app/using';
import { ICONS } from '../src/app/gearArt';
import { PROTOCOL } from '../src/net/protocol';
import { HostSession } from '../src/net/session';
import { T } from './helpers';
import { pair } from './pair';

const RICH: Purse = { nuggets: 1000, gear: {} };
const FIRST = SHELVES[0]!.items[0]!;
const walk = (...as: ShopAction[]) => as.reduce<Shop>((s, a) => stepShop(s, a, RICH).shop, OPEN_SHOP);
const on = (item: string, purse = RICH): Shop => stepShop(OPEN_SHOP, { item }, purse).shop;
type R = { x: number; y: number; w: number; h: number };
const mid = (r: R) => [r.x + r.w / 2, r.y + r.h / 2] as const, apart = (a: R, b: R) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe('the workshop', () => {
  it('every upgrade is on one shelf, every supply on none', () => {
    expect(SHELVES.flatMap(s => s.items).sort()).toEqual(UPGRADES.map(u => u.id).sort());
  });
  it('the arrows alone reach every item, both buttons and every shelf, and never get stuck', () => {
    const seen = new Set<string>(), key = (s: Shop) => `${s.item} ${s.focus} ${s.from}`, todo = [OPEN_SHOP], items = new Set<string>();
    while (todo.length) { const s = todo.pop()!; if (seen.has(key(s))) continue; seen.add(key(s)); if (s.focus === 'item') items.add(s.item); for (const a of ['up', 'down', 'left', 'right', ...(s.focus === 'supplies' ? ['ok' as const] : [])] as const) todo.push(stepShop(s, a, { nuggets: 0, gear: {} }).shop); }
    expect(items.size).toBe(ITEMS.length);
    expect([...seen].some(k => k.includes(' next '))).toBe(true);
  });
  it('left and right run along the row and on into the next shelf, round and round', () => {
    expect(chosen(walk('right')).id).toBe('snorkel');
    expect(chosen(walk('right', 'right')).id).toBe('pontoons');
    expect(chosen(walk('right', 'right', 'left')).id).toBe('snorkel');
    expect(openShelf(walk('left'))).toBe(SHELVES.at(-1));
    expect(chosen(stepShop(on('hook'), 'left', RICH).shop).id).toBe('turbo'); // legs has two rows: its last one
  });
  it('down from the last row is Supplies, right of it Next level, up goes back to the item', () => {
    const s = stepShop(on('seat'), 'down', RICH).shop;
    expect(s).toMatchObject({ item: 'seat', focus: 'supplies' });
    expect(stepShop(s, 'right', RICH).shop.focus).toBe('next');
    expect(stepShop(s, 'up', RICH).shop).toMatchObject({ item: 'seat', focus: 'item' });
    expect(stepShop(stepShop(s, 'right', RICH).shop, 'left', RICH).shop.focus).toBe('supplies');
    expect(chosen(stepShop(on('horn'), 'down', RICH).shop).id).toBe('pillows'); // nothing under it: the last tile
  });
  it('Esc jumps to Next level from the shelves, and out of the supplies back to the item before them', () => {
    const inside = walk({ item: 'rudder' }, { button: 'supplies' });
    expect(openShelf(inside)).toBeNull();
    const back = stepShop(inside, 'back', RICH);
    expect(back).toMatchObject({ shop: { item: 'rudder', focus: 'item' } }); expect(back.leave).toBeUndefined();
    expect(stepShop(back.shop, 'back', RICH).shop.focus).toBe('next');
    for (const button of ['back', 'supplies'] as const) expect(stepShop(inside, { button }, RICH).shop.item).toBe('rudder'); // a tap on either
  });
  it('opens on the first thing the pilot can buy, a next step too, and on Next level when there is none', () => {
    const all = SHELVES.flatMap(onShelf), full = Object.fromEntries(all.map(u => [u.id, u.prices.length]));
    for (let nuggets = 0; nuggets <= 300; nuggets++) {
      const s = openFor({ nuggets, gear: {} }), first = all.find(u => u.prices[0]! <= nuggets);
      expect(s.focus === 'next' ? undefined : chosen(s), `${nuggets}`).toBe(first);
    }
    const u = all.find(u => u.prices.length > 1)!, rest = { ...full, [u.id]: 1 };
    expect(chosen(openFor({ nuggets: u.prices[1]!, gear: rest }))).toBe(u);
    expect(openFor({ nuggets: u.prices[1]! - 1, gear: rest }).focus).toBe('next');
    expect(openFor({ nuggets: 9999, gear: full }).focus).toBe('next');
  });
  it('a tab opens on what can be bought there, and the open one keeps its item', () => {
    expect(chosen(walk({ shelf: 2 })).id).toBe('frame');
    expect(chosen(stepShop(OPEN_SHOP, { shelf: 1 }, { nuggets: 30, gear: {} }).shop).id).toBe('sling');
    expect(chosen(walk({ item: 'seat' }, { shelf: 0 })).id).toBe('seat');
  });
  it('Enter buys, X sells at the second press, and only Next level leaves', () => {
    const u = chosen(OPEN_SHOP), bought = stepShop(OPEN_SHOP, 'ok', RICH);
    expect(bought).toMatchObject({ purse: { nuggets: 1000 - u.prices[0]!, gear: { [u.id]: 1 } }, shop: { note: 'Fitted!' } });
    expect(bought.leave).toBeUndefined();
    expect(shopKey('KeyX')).toBe('sell');
    const sure = stepShop(bought.shop, 'sell', bought.purse);
    expect(sure).toMatchObject({ purse: bought.purse, shop: { selling: true } });
    expect(stepShop(sure.shop, 'sell', sure.purse).purse).toEqual(RICH);
    expect(stepShop(stepShop(sure.shop, 'right', sure.purse).shop, 'left', sure.purse).shop.selling).toBe(false); // moving off takes the question back
    expect(stepShop(walk('back'), 'ok', RICH).leave).toBe(true);
    expect(stepShop(walk('back'), 'sell', bought.purse).purse).toBe(bought.purse); // no item is lit, none is sold
  });
  it('Enter on an owned active item puts it on the gear key instead of the other', () => {
    const both = { nuggets: 0, gear: { horn: 1, turbo: 1 }, active: 'turbo' };
    expect(describeShop(on('horn'), both)).toContain('Enter to put it on the gear key');
    const s = stepShop(on('horn'), 'ok', both);
    expect(activeOf(s.purse)).toBe('horn');
    expect(stepShop(s.shop, 'ok', s.purse).purse).toBe(s.purse);
  });
  it('says why when nothing is bought or sold, and keeps the purse', () => {
    const poor = { nuggets: 0, gear: {} };
    expect(stepShop(OPEN_SHOP, 'ok', poor)).toMatchObject({ purse: poor, shop: { note: 'Not enough nuggets.' } });
    expect(stepShop(OPEN_SHOP, 'sell', poor)).toMatchObject({ purse: poor, shop: { note: 'Nothing to sell.' } });
  });
  it('the line about the bonuses: how far, what this one brings, what selling loses, complete', () => {
    const line = (item: string, gear: Purse['gear'], selling = false) => bonusLine({ ...on(item), selling }, gear, SHELVES.find(s => s.items.includes(item))!);
    expect(line('frame', {})).toEqual({ text: '3 more steps: stamina refills faster', tone: 'plain' });
    expect(line('rudder', { frame: 2 })).toEqual({ text: 'This one brings: stamina refills faster', tone: 'gain' });
    expect(line('pouch', { frame: 1, pouch: 1 }).text).toBe('1 more step: stamina refills faster'); // the pouch itself is full
    expect(line('frame', { frame: 3 }, true)).toEqual({ text: 'Selling loses: stamina refills faster', tone: 'loss' });
    expect(line('frame', { frame: 3, pouch: 1 }, true).text).toBe('3 more steps: the copter flies faster'); // still 3 without it
    expect(line('turbo', { frame: 3, rudder: 2, pouch: 1, turbo: 1 })).toEqual({ text: 'Complete: the copter flies faster', tone: 'gain' });
    expect(line('turbo', { frame: 3, rudder: 2, pouch: 1, turbo: 1 }, true).text).toBe('Selling loses: the copter flies faster');
    expect(stepShop(on('rudder'), 'ok', { nuggets: 28, gear: { frame: 2 } }).shop.note).toBe('Bonus: stamina refills faster!');
  });
  it('a screen reader hears the item, its price, the shelf, the bonus and the purse, and the two buttons', () => {
    const text = describeShop(OPEN_SHOP, RICH), u = chosen(OPEN_SHOP);
    for (const part of [u.name, u.line, String(u.prices[0]), '1000 nuggets', 'Good host, 0 of 9 steps', '3 more steps: perfect rides tip more']) expect(text).toContain(part);
    expect(describeShop(stepShop(on('frame'), 'sell', { nuggets: 0, gear: { frame: 3 } }).shop, { nuggets: 0, gear: { frame: 3 } })).toBe('Sell Light frame for 88? Selling loses: stamina refills faster. X again to sell.');
    expect(describeShop({ ...OPEN_SHOP, focus: 'supplies' }, { nuggets: 3, gear: { cake: 1 } })).toBe('Supplies, used once. Packed: Honey cake. 3 nuggets. Enter to open them.');
    expect(describeShop({ ...OPEN_SHOP, focus: 'next' }, RICH)).toContain('Next level.');
  });
});

describe('the workshop on the screen', () => {
  const states = [...SHELVES.map(s => on(s.items[0]!)), on('cake')], owned = { gear: Object.fromEntries(ITEMS.map(u => [u.id, 1])) };
  const targets = (s: Shop, sell: boolean): R[] => {
    const shelf = openShelf(s), b = buySell(sell);
    return [...shown(s).map((_, k) => itemRect(k, !shelf)), ...(shelf ? SHELVES.map((_, i) => tabRect(i)) : [BACK_TILE]), VIEW, b.buy, ...(b.sell ? [b.sell] : []), SUPPLIES_TILE, NEXT_TILE];
  };
  it('nothing overlaps, all is on the screen, and each target means its own thing', () => {
    for (const touch of [false, true]) for (const s of states) for (const sell of [false, true]) {
      using.touch = touch; const rs = targets(s, sell), gear = sell ? owned.gear : {};
      for (const [i, a] of rs.entries()) { expect(a.x >= 4 && a.y >= 4 && a.x + a.w <= 956 && a.y + a.h <= 536).toBe(true); for (const b of rs.slice(i + 1)) expect(apart(a, b), JSON.stringify([a, b])).toBe(true); }
      const seen = rs.map(r => JSON.stringify(shopHit(...mid(r), s, gear)));
      expect(new Set(seen).size).toBe(rs.length); expect(seen.filter(t => t === 'null')).toHaveLength(1); // the demo
      using.touch = false;
    }
    expect(shopHit(5, 5, OPEN_SHOP, {})).toBeNull();
  });
  it('a finger\'s targets are at least 44 px on a phone (915x412)', () => {
    using.touch = true;
    for (const s of states) for (const sell of [false, true]) for (const r of [...targets(s, sell), SHOP_WAIT]) expect(Math.min(r.w, r.h) * 412 / 540).toBeGreaterThanOrEqual(44);
    using.touch = false;
  });
  it('the mouse buys, sells at the second click, opens the supplies and leaves', () => {
    const click = (s: { shop: Shop; purse: Purse }, r: R) => stepShop(s.shop, shopHit(...mid(r), s.shop, s.purse.gear)!, s.purse);
    let s = click({ shop: OPEN_SHOP, purse: RICH }, tabRect(1)); expect(openShelf(s.shop)).toBe(SHELVES[1]);
    s = click(s, itemRect(2, false)); s = click(s, buySell(false).buy); expect(s.purse.gear).toEqual({ sling: 1 });
    s = click(s, buySell(true).sell!); expect(s.purse.gear).toEqual({ sling: 1 }); s = click(s, buySell(true).sell!); expect(s.purse).toEqual(RICH);
    s = click(s, SUPPLIES_TILE); expect(chosen(s.shop)).toBe(SUPPLIES[0]); s = click(s, BACK_TILE); expect(chosen(s.shop).id).toBe('sling');
    expect(click(s, NEXT_TILE).leave).toBe(true);
  });
  it('every word fits its place, with and without a finger', () => {
    for (const u of ITEMS) {
      expect(textWidth(u.line, 2), u.line).toBeLessThan(716 - 28 - 6);
      expect(textWidth(u.name, 2)).toBeLessThan(SUPPLIES.includes(u) ? 230 : 216 - 20);
      expect(textWidth(u.name, 3) + 16 + (u.active ? textWidth('Gear key: Shift. One at a time.', 2) : 0), u.name).toBeLessThan(682);
      expect(ICONS[u.id]!.length * 10).toBeLessThan(VIEW.h);
    }
    for (const s of SHELVES) for (const b of s.bonuses) expect(textWidth(`This one brings: ${b.line}`, 2)).toBeLessThan(682);
    expect(textWidth('Enter: use this', 2)).toBeLessThan(210); expect(textWidth('Sell 140', 2)).toBeLessThan(99); expect(textWidth('Leave? Tap again', 2)).toBeLessThan(210);
    expect(PANEL.y + PANEL.h).toBeLessThan(SUPPLIES_TILE.y);
  });
});

describe('the saved purse', () => {
  const saved = (o: object) => parsePurse(JSON.stringify({ v: 1, nuggets: 5, gear: { hook: 1 }, ...o }));
  const FRESH = { nuggets: 0, gear: {} };
  it('comes back as it was saved', () => expect(saved({})).toEqual({ nuggets: 5, gear: { hook: 1 } }));
  it('bug: one unknown upgrade wiped it all; now only the bad part is dropped', () => {
    expect(saved({ nuggets: 900, gear: { hook: 1, laser: 1, frame: 0, seat: 'x' } })).toEqual({ nuggets: 900, gear: { hook: 1 } });
    expect(saved({ gear: { frame: 9 } }).gear).toEqual({ frame: 3 }); // a level that is gone: the highest there is
    for (const gear of [null, 7, 'x', [1], undefined]) expect(saved({ gear }), JSON.stringify(gear)).toEqual({ nuggets: 5, gear: {} });
    for (const nuggets of [-1, 1.5, '5', 1e9, null]) expect(saved({ nuggets })).toEqual({ nuggets: 0, gear: { hook: 1 } });
  });
  it('bug: two tabs on one browser overwrote each other; now each sees the other\'s changes', () => {
    const box = new Map<string, string>(), store = () => new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
    const a = store(), b = store(); a.get(); b.get();
    a.set({ nuggets: 40, gear: { hook: 1 } });
    b.set({ ...b.get(), nuggets: b.get().nuggets + 30 });
    expect(a.get()).toEqual({ nuggets: 70, gear: { hook: 1 } });
    expect(a.get()).toBe(a.get()); // read again only when it changed
  });
  it('a full storage keeps the purse for the visit', () => {
    const p = new PurseStore(() => ({ getItem: () => null, setItem: () => { throw new Error('quota'); } }));
    p.set({ nuggets: 9, gear: {} });
    expect(p.get().nuggets).toBe(9);
    p.set({ nuggets: 1e9, gear: {} });
    expect(p.get().nuggets).toBe(99_999);
  });
  it('another version or no save at all is a fresh start', () => {
    expect(saved({ v: 2 })).toEqual(FRESH);
    for (const text of [null, '', '{', 'null', '[]', '7']) expect(parsePurse(text)).toEqual(FRESH);
  });
  it('a browser that refuses storage still plays: the purse lasts for the visit', () => {
    const p = new PurseStore(() => { throw new Error('denied'); });
    p.set({ nuggets: 9, gear: {} });
    expect(p.get().nuggets).toBe(9);
  });
});

describe('results', () => {
  it('a column per pilot, side by side; losses show as minus', () => {
    const s = newStats();
    Object.assign(pilotStats(s, 0), { fares: 20, slow: 6, nuggets: 14 });
    Object.assign(pilotStats(s, 1), { fares: 10, tips: 2, nuggets: 12 });
    const rows = table(PAY_ROWS, s.pilots);
    expect(rows[0]).toMatchObject({ label: 'Full fares', values: ['20', '10'] });
    expect(rows[1]).toMatchObject({ label: 'Slow service', loss: true, values: ['-6', '0'] });
    expect(rows.at(-1)).toMatchObject({ label: 'Nuggets', values: ['14', '12'] });
  });
  it('everyone dunked was rescued or drowned', () => expect(levelLines(Object.assign(newStats(), { knocked: 4, rescued: 2, drowned: 1 }), 5)[1]).toBe('Pushed off 4 · Fell 0 · Fell in water 3 · Rescued 2 · Drowned 1'));
  it('the numbers count up to their value', () => {
    expect([0, COUNT_UP / 2, COUNT_UP, 99].map(t => counted(10, t))).toEqual([0, 5, 10, 10]);
  });
  it('paid nuggets pop up, then fall', () => {
    expect(nuggetAt(0, 5, 0.2).y).toBeLessThan(0);
    expect(nuggetAt(0, 5, 1.4).y).toBeGreaterThan(nuggetAt(0, 5, 0.4).y);
  });
});

describe('cards are painted once', () => {
  it('a layer repaints only when what it shows changes, and is put on the screen every frame', () => {
    let paints = 0, puts = 0;
    const own = { clearRect() {} }, layer = new Layer(() => ({ getContext: () => own }) as never), g = { drawImage() { puts++; } } as never;
    for (const key of ['a', 'a', 'a', 'b', 'b']) layer.draw(g, key, () => { paints++; });
    expect([paints, puts]).toEqual([2, 5]);
  });
});

describe('nothing is worked out again every frame', () => {
  const stub = () => {
    let rects = 0;
    const ctx = new Proxy({}, { get: (_, k) => (k === 'fillRect' ? () => { rects++; } : () => {}), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    return { g: ctx as never, count: (draw: () => void) => { rects = 0; draw(); return rects; } };
  };
  it('the pause and failed screens paint their text once, and again only when it changes', () => {
    const { g, count } = stub(), w = newWorld(testLevel(), ['hero-b'], T);
    for (const draw of [(c: number, sure: boolean) => drawPause(g, c, true, sure, 'GRUNT'), (c: number, sure: boolean) => drawFailed(g, w, 'GRUNT', c, sure, null)]) {
      expect(count(() => draw(0, false))).toBeGreaterThan(0);
      expect(count(() => draw(0, false))).toBe(0);
      expect(count(() => draw(1, false))).toBeGreaterThan(0);
      expect(count(() => draw(1, true))).toBeGreaterThan(0);
    }
    vi.unstubAllGlobals();
  });
  it('the workshop paints only what a key press changes', () => {
    const { g, count } = stub(), w = newWorld(testLevel(), ['hero-b'], T), scene = new WorkshopScene(), draw = (shop: Shop, purse: Purse, t: number) => count(() => scene.draw(g, { shop, purse, wait: null }, w, 0, null, t));
    expect(draw(OPEN_SHOP, RICH, 0)).toBeGreaterThan(0);
    expect(draw({ ...OPEN_SHOP }, { ...RICH }, 1)).toBe(0);
    expect(draw(on('snorkel'), RICH, 1)).toBeGreaterThan(0);
    expect(draw(on('snorkel'), { ...RICH, nuggets: 1 }, 1)).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});

describe('after a level', () => {
  const setup = (levels = 2) => {
    const box = new Map<string, string>(), storage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); } };
    const purse = new PurseStore(() => storage), session = new HostSession(Array.from({ length: levels }, () => testLevel()), 'hero-b', T);
    let quit = 0;
    const after = new AfterLevel(session, purse, levels, () => {}, () => { quit++; });
    const clear = (nuggets: number) => { session.world.done = true; pilotStats(session.world.stats, 0).nuggets = nuggets; after.update(0.1); };
    return { session, after, clear, purse, open: () => { after.key('Enter'); after.key('Enter'); after.update(DEAF); }, quits: () => quit, reload: () => new PurseStore(() => storage).get() };
  };
  it('the level pays once, and only when it is cleared: leaving it half-way earns nothing', () => {
    const { after, clear, session, reload } = setup();
    pilotStats(session.world.stats, 0).nuggets = 7; after.update(1);
    expect(reload().nuggets).toBe(0);
    clear(7); after.update(1); after.update(1);
    expect(reload().nuggets).toBe(7);
  });
  it('replaying a finished level in a later visit pays its nuggets again, on purpose', () => {
    const { clear, purse, reload } = setup();
    clear(7);
    const again = new HostSession([testLevel(), testLevel()], 'hero-b', T), after = new AfterLevel(again, purse, 2, () => {}, () => {});
    again.world.done = true; pilotStats(again.world.stats, 0).nuggets = 7; after.update(0.1);
    expect(reload().nuggets).toBe(14);
  });
  it('a host that claims impossible or broken earnings pays no more than the level could', () => {
    const a = setup(); a.clear(1e6); expect(a.reload().nuggets).toBeLessThan(100);
    const b = setup(); b.clear(-50); expect(b.reload().nuggets).toBe(0);
    const c = setup(); c.clear(0.5); expect(c.reload().nuggets).toBe(0);
  });
  it('by keys: any key ends the count, Enter opens the workshop, buying is saved, Next level starts the next one with it fitted', () => {
    const { session, after, clear, purse, reload } = setup();
    purse.set({ nuggets: 500, gear: {} }); clear(5);
    after.key('KeyQ'); after.key('Enter');
    expect(session.levelIndex).toBe(0);
    after.update(DEAF);
    after.key('Enter'); // buys the first upgrade
    expect(reload().gear).toEqual({ [FIRST]: 1 });
    after.key('Escape'); after.key('Enter');
    expect(session.levelIndex).toBe(1);
    expect(session.world.gear[0]).toEqual({ [FIRST]: 1 });
    expect(after.on).toBe(false);
  });
  it('once the results cover the game it is no longer drawn behind them; the next level is', () => {
    const { session, after, clear } = setup();
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true }), g = ctx as never;
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    expect(after.covers).toBe(false);
    clear(1);
    expect(after.covers).toBe(false); // one more picture of the game, to keep
    after.draw(g, null);
    expect(after.covers).toBe(true);
    session.next();
    expect(after.covers).toBe(false);
    vi.unstubAllGlobals();
  });
  it('in co-op one pilot may deliver every fare of both, and is paid for all of them', () => {
    const { clear, session, reload } = setup(), all = 2 * session.world.level.fares.length * T.fare.start / T.fare.nugget;
    clear(all);
    expect(reload().nuggets).toBe(all);
  });
  it('once ready, no more buying', () => {
    const { session, after, clear, purse, open } = setup();
    session.ready = () => {}; // the other pilot is still in the workshop
    purse.set({ nuggets: 500, gear: {} }); clear(0); open();
    after.key('Escape'); after.key('Enter');
    after.key('ArrowUp'); after.key('Enter');
    expect(purse.get()).toEqual({ nuggets: 500, gear: {} });
  });
  it('what is bought is the session\'s at once: a guest who reconnects before leaving keeps it', () => {
    const { session, after, clear, purse, open } = setup();
    purse.set({ nuggets: 500, gear: {} }); clear(0); open();
    after.key('Enter');
    expect(session.gear).toEqual({ [FIRST]: 1 });
  });
  it('Esc pressed twice leaves the results, but not while they count up; in the workshop it goes to Next level, and pressed twice leaves once waiting', () => {
    const a = setup(); a.clear(7); a.after.key('Escape'); a.after.key('Escape'); expect(a.quits()).toBe(0); a.after.key('Escape'); expect(a.quits()).toBe(1); expect(a.reload().nuggets).toBe(7);
    const b = setup(); b.session.ready = () => {}; b.clear(0); b.open();
    b.after.key('Escape'); expect(b.quits()).toBe(0); b.after.key('Enter'); b.after.key('Escape'); expect(b.quits()).toBe(0); b.after.key('Escape'); expect(b.quits()).toBe(1);
    const c = setup(); c.clear(0); c.after.key('Enter'); c.after.key('Enter'); Object.assign(c.session, { stranded: true }); c.after.key('Escape'); expect(c.quits()).toBe(1);
  });
  it('bug: Enter pressed twice on the results bought the first thing on the shelf; the workshop is deaf for a moment, to the mouse too', () => {
    const { after, clear, purse } = setup(), slot = buySell(false).buy;
    purse.set({ nuggets: 500, gear: {} }); clear(0);
    after.key('Enter'); after.key('Enter'); after.key('Enter'); after.click(slot.x + 5, slot.y + 5);
    expect(purse.get()).toEqual({ nuggets: 500, gear: {} });
    after.update(DEAF); after.key('Enter'); expect(purse.get().gear).toEqual({ [FIRST]: 1 });
  });
  it('after buying the focus stays, though the money is gone', () => {
    const { after, clear, purse, open } = setup(), first = UPGRADES.find(u => u.id === FIRST)!;
    purse.set({ nuggets: first.prices[0]!, gear: {} }); clear(0); open();
    after.key('Enter'); expect(purse.get()).toEqual({ nuggets: 0, gear: { [first.id]: 1 } });
    after.key('Enter'); expect(after.on).toBe(true); // still on it, not on Next level
  });
  it('Enter hammered on from the results neither buys nor flies on, rich or poor, until it pauses', () => {
    for (const nuggets of [500, 0]) {
      const { session, after, clear, purse } = setup();
      purse.set({ nuggets, gear: {} }); clear(0);
      for (let i = 0; i < 20; i++) { after.key('Enter'); after.update(0.2); }
      expect([session.levelIndex, purse.get()]).toEqual([0, { nuggets, gear: {} }]);
      after.update(DEAF); after.key('Enter');
      expect(nuggets ? purse.get().gear : session.levelIndex).toEqual(nuggets ? { [FIRST]: 1 } : 1);
    }
    expect(route({ code: 'Enter', repeat: true } as never, { pause: false, after: true, intro: false, stranded: false }).go).toBeNull(); // held down
  });
  it('Space goes on from the results like Enter', () => {
    const { after, clear, quits } = setup(1);
    clear(1); after.key('Space'); expect(quits()).toBe(0); after.key('Space'); expect(quits()).toBe(1);
  });
  it('stranded in the workshop: nothing to buy, and Enter or any click leaves', () => {
    for (const leave of [(a: AfterLevel) => a.key('Enter'), (a: AfterLevel) => a.click(5, 5)]) {
      const { session, after, clear, purse, quits } = setup();
      purse.set({ nuggets: 500, gear: {} }); clear(0);
      after.key('Enter'); after.key('Enter');
      Object.assign(session, { stranded: true });
      after.key('KeyX');
      expect(quits()).toBe(0);
      leave(after);
      expect(quits()).toBe(1);
      expect(purse.get()).toEqual({ nuggets: 500, gear: {} });
    }
  });
  it('bug: a second welcome for the same level paid it again', () => {
    const lv = [testLevel(), testLevel()], { a, b, host, guest, run } = pair(lv); run(3);
    const purse = new PurseStore(() => { throw new Error('none'); }), after = new AfterLevel(guest, purse, 2, () => {}, () => {});
    pilotStats(host.world.stats, 1).nuggets = 10; host.world.done = true; run(6); after.update(0.1);
    expect(purse.get().nuggets).toBe(10);
    a.send({ t: 'welcome', v: PROTOCOL, id: 1, level: 0 }); b.flush(); run(6); after.update(0.1);
    expect(purse.get().nuggets).toBe(10);
  });
  it('after the last level there is no workshop: back to the title', () => {
    const { after, clear, quits } = setup(1);
    clear(1); after.key('Enter'); after.key('Enter');
    expect(quits()).toBe(1);
  });
});

it('a new game empties the purse, in the browser too (user, 2027-01-02)', () => {
  const box = new Map<string, string>(), of = () => ({ getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); } });
  const store = new PurseStore(of); store.set({ nuggets: 40, gear: { rotor: 2 } });
  store.empty();
  expect(store.get()).toEqual(EMPTY_PURSE); expect(new PurseStore(of).get()).toEqual(EMPTY_PURSE);
});
