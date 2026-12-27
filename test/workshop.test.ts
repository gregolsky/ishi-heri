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
import { bars, BUTTONS, chosen, describeShop, onShelf, openFor, OPEN_SHOP, shopHit, shopKey, slotRect, stepShop, type Shop, type ShopAction } from '../src/app/workshop';
import { testLevel } from '../src/core/level';
import { newWorld } from '../src/core/world';
import { newStats, pilotStats } from '../src/core/stats';
import { activeOf, ITEMS, SHELVES, UPGRADES, type Purse } from '../src/core/upgrades';
import { PROTOCOL } from '../src/net/protocol';
import { HostSession } from '../src/net/session';
import { T } from './helpers';
import { pair } from './pair';

const RICH: Purse = { nuggets: 1000, gear: {} };
const walk = (...as: ShopAction[]) => as.reduce((s, a) => stepShop(s, a, RICH).shop, OPEN_SHOP);

describe('the workshop', () => {
  it('the arrows reach every upgrade and the way out', () => {
    const seen = new Set<string>();
    for (let row = 0; row < SHELVES.length; row++) for (let col = 0; col < onShelf(row).length; col++)
      seen.add(chosen(walk(...Array<ShopAction>(row).fill('down'), ...Array<ShopAction>(col).fill('right'))).id);
    expect(seen.size).toBe(ITEMS.length);
    const past = SHELVES.map((): ShopAction => 'down');
    expect(walk(...past)).toMatchObject({ flying: true });
    expect(walk(...past, 'up').flying).toBe(false);
    expect(walk('back').flying).toBe(true);
  });
  it('opens on the first thing on the shelves the pilot can buy, a next stage too, and on Fly on when there is none', () => {
    const shelves = SHELVES.flatMap((_, row) => onShelf(row)), full = Object.fromEntries(shelves.map(u => [u.id, u.prices.length]));
    for (let nuggets = 0; nuggets <= 300; nuggets++) {
      const s = openFor({ nuggets, gear: {} }), first = shelves.find(u => u.prices[0]! <= nuggets);
      expect(s.flying ? undefined : chosen(s), `${nuggets}`).toBe(first);
    }
    const u = shelves.find(u => u.prices.length > 1)!, rest = { ...full, [u.id]: 1 };
    expect(chosen(openFor({ nuggets: u.prices[1]!, gear: rest }))).toBe(u);
    expect(openFor({ nuggets: u.prices[1]! - 1, gear: rest }).flying).toBe(true);
    expect(openFor({ nuggets: 9999, gear: full }).flying).toBe(true);
  });
  it('left and right go round a shelf; a shorter shelf keeps the focus on it', () => {
    expect(walk('left').col).toBe(onShelf(0).length - 1);
    expect(chosen(walk('left', 'down'))).toBeDefined();
  });
  it('Enter buys, X sells, and only Fly on leaves', () => {
    const u = chosen(OPEN_SHOP), bought = stepShop(OPEN_SHOP, 'ok', RICH);
    expect(bought).toMatchObject({ purse: { nuggets: 1000 - u.prices[0]!, gear: { [u.id]: 1 } }, shop: { note: 'Fitted!' } });
    expect(bought.leave).toBeUndefined();
    expect(shopKey('KeyX')).toBe('sell');
    expect(stepShop(bought.shop, 'sell', bought.purse).purse).toEqual(RICH);
    expect(stepShop(walk('back'), 'ok', RICH).leave).toBe(true);
  });
  it('Enter on an owned active item puts it on the gear key instead of the other', () => {
    const at = (id: string): Shop => stepShop(OPEN_SHOP, { item: UPGRADES.findIndex(u => u.id === id) }, RICH).shop;
    const both = { nuggets: 0, gear: { horn: 1, turbo: 1 }, active: 'turbo' };
    expect(describeShop(at('horn'), both)).toContain('Enter to put it on the gear key');
    const s = stepShop(at('horn'), 'ok', both);
    expect(activeOf(s.purse)).toBe('horn');
    expect(stepShop(s.shop, 'ok', s.purse).purse).toBe(s.purse);
  });
  it('every slot is on the screen, above the slab, and none overlap', () => {
    const rects = SHELVES.flatMap((_, row) => onShelf(row).map((_, col) => slotRect(row, col)));
    for (const r of rects) { expect(r.x + r.w).toBeLessThanOrEqual(944); expect(r.y + r.h).toBeLessThan(384); }
    for (const [i, a] of rects.entries()) for (const b of rects.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });
  it('says why when nothing is bought or sold, and keeps the purse', () => {
    const poor = { nuggets: 0, gear: {} };
    expect(stepShop(OPEN_SHOP, 'ok', poor)).toMatchObject({ purse: poor, shop: { note: 'Not enough nuggets.' } });
    expect(stepShop(OPEN_SHOP, 'sell', poor)).toMatchObject({ purse: poor, shop: { note: 'Nothing to sell.' } });
  });
  it('the mouse: a slot picks, the buttons act, the rest does nothing', () => {
    const mid = (r: { x: number; y: number; w: number; h: number }) => shopHit(r.x + r.w / 2, r.y + r.h / 2)!;
    const s: Shop = stepShop(OPEN_SHOP, mid(slotRect(1, 1)), RICH).shop;
    expect(chosen(s)).toBe(onShelf(1)[1]);
    expect(Object.keys(stepShop(s, mid(BUTTONS.buy), RICH).purse.gear)).toEqual([chosen(s).id]);
    expect(stepShop(s, mid(BUTTONS.fly), RICH).leave).toBe(true);
    expect(shopHit(5, 5)).toBeNull();
  });
  it('the bars show now and one level on, equal once fully upgraded', () => {
    for (const u of UPGRADES) {
      const { now, next } = bars(T, {}, u);
      expect(next).toBeGreaterThan(now);
      const top = bars(T, { [u.id]: u.prices.length }, u);
      expect(top.now).toBe(top.next);
    }
  });
  it('a screen reader hears the upgrade, its price and the purse', () => {
    const text = describeShop(OPEN_SHOP, RICH), u = chosen(OPEN_SHOP);
    for (const part of [u.name, u.line, String(u.prices[0]), '1000 nuggets']) expect(text).toContain(part);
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
  it('everyone dunked was rescued or drowned', () => expect(levelLines(Object.assign(newStats(), { knocked: 4, rescued: 2, drowned: 1 }), 5)[1]).toBe('Knocked off 4 · Fell 0 · Dunked 3 · Rescued 2 · Drowned 1'));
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
  it('the workshop fits the copter on show anew only when the purse changes', () => {
    const { g } = stub(), w = newWorld(testLevel(), ['hero-b'], T), seen: unknown[] = [], scene = new WorkshopScene();
    const draw = (purse: Purse) => scene.draw(g, { shop: OPEN_SHOP, purse, wait: null }, w, 0, { drawCopter: (_: unknown, shown: unknown) => seen.push(shown) } as never, 0);
    draw(RICH); draw(RICH); draw({ ...RICH, gear: { plates: 1 } });
    expect(seen[1]).toBe(seen[0]);
    expect(seen[2]).toMatchObject({ copters: [{ plates: 1 }] });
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
  it('by keys: any key ends the count, Enter opens the workshop, buying is saved, Fly on starts the next level with it fitted', () => {
    const { session, after, clear, purse, reload } = setup();
    purse.set({ nuggets: 500, gear: {} }); clear(5);
    after.key('KeyQ'); after.key('Enter');
    expect(session.levelIndex).toBe(0);
    after.update(DEAF);
    after.key('Enter'); // buys the first upgrade
    expect(reload().gear).toEqual({ [UPGRADES[0]!.id]: 1 });
    after.key('Escape'); after.key('Enter');
    expect(session.levelIndex).toBe(1);
    expect(session.world.gear[0]).toEqual({ [UPGRADES[0]!.id]: 1 });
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
  it('what is bought is the session\'s at once: a guest who reconnects before Fly on keeps it', () => {
    const { session, after, clear, purse, open } = setup();
    purse.set({ nuggets: 500, gear: {} }); clear(0); open();
    after.key('Enter');
    expect(session.gear).toEqual({ [UPGRADES[0]!.id]: 1 });
  });
  it('Esc pressed twice leaves the results, but not while they count up; in the workshop it goes to Fly on, and pressed twice leaves once waiting', () => {
    const a = setup(); a.clear(7); a.after.key('Escape'); a.after.key('Escape'); expect(a.quits()).toBe(0); a.after.key('Escape'); expect(a.quits()).toBe(1); expect(a.reload().nuggets).toBe(7);
    const b = setup(); b.session.ready = () => {}; b.clear(0); b.open();
    b.after.key('Escape'); expect(b.quits()).toBe(0); b.after.key('Enter'); b.after.key('Escape'); expect(b.quits()).toBe(0); b.after.key('Escape'); expect(b.quits()).toBe(1);
    const c = setup(); c.clear(0); c.after.key('Enter'); c.after.key('Enter'); Object.assign(c.session, { stranded: true }); c.after.key('Escape'); expect(c.quits()).toBe(1);
  });
  it('bug: Enter pressed twice on the results bought the first thing on the shelf; the workshop is deaf for a moment, to the mouse too', () => {
    const { after, clear, purse } = setup(), slot = BUTTONS.buy;
    purse.set({ nuggets: 500, gear: {} }); clear(0);
    after.key('Enter'); after.key('Enter'); after.key('Enter'); after.click(slot.x + 5, slot.y + 5);
    expect(purse.get()).toEqual({ nuggets: 500, gear: {} });
    after.update(DEAF); after.key('Enter'); expect(purse.get().gear).toEqual({ [UPGRADES[0]!.id]: 1 });
  });
  it('after buying the focus stays, though the money is gone', () => {
    const { after, clear, purse, open } = setup(), first = UPGRADES[0]!;
    purse.set({ nuggets: first.prices[0]!, gear: {} }); clear(0); open();
    after.key('Enter'); expect(purse.get()).toEqual({ nuggets: 0, gear: { [first.id]: 1 } });
    after.key('Enter'); expect(after.on).toBe(true); // still on it, not on Fly on
  });
  it('Enter hammered on from the results neither buys nor flies on, rich or poor, until it pauses', () => {
    for (const nuggets of [500, 0]) {
      const { session, after, clear, purse } = setup();
      purse.set({ nuggets, gear: {} }); clear(0);
      for (let i = 0; i < 20; i++) { after.key('Enter'); after.update(0.2); }
      expect([session.levelIndex, purse.get()]).toEqual([0, { nuggets, gear: {} }]);
      after.update(DEAF); after.key('Enter');
      expect(nuggets ? purse.get().gear : session.levelIndex).toEqual(nuggets ? { [UPGRADES[0]!.id]: 1 } : 1);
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
