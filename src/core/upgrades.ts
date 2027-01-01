import type { Tuning } from './tuning';
import type { World } from './world';

/**
 * The workshop's upgrades. One is one entry in UPGRADES: its price per level, and one effect on the pilot's own copy of
 * the tuning table. The rules read that copy (tuningOf), so nothing else knows which upgrade is behind a number.
 */
export interface Upgrade {
  id: string;
  name: string;
  /** What the upgrade does, in one line. */
  line: string;
  /** Price of each level; as many levels as prices. */
  prices: readonly number[];
  /** Changes the tuning for `level` (1 is the first). */
  apply(T: Tuning, level: number): void;
  /** Worked with the gear key, one per level. The rest always work. */
  active?: boolean;
  /** It helps every pilot in the level, not just the one who brought it; two of them count as one. */
  shared?: boolean;
}

/** What an active item does to the tuning. */
const active = (id: NonNullable<Tuning['active']>['id'], wait: number, time: number): Pick<Upgrade, 'id' | 'active' | 'apply'> =>
  ({ id, active: true, apply: T => { T.active = { id, wait, time }; } });

/** Prices against earnings: docs/DESIGN.md, checked by test/economy.test.ts. */
export const UPGRADES: readonly Upgrade[] = [
  { id: 'pillows', name: 'Pillow skids', line: 'No more hard landings, short of a crash.', prices: [84],
    apply: T => { T.softLanding = T.crashSpeed; } },
  { id: 'plates', name: 'Bone bumpers', line: 'Each bumper takes one crash per level for you.', prices: [52, 96],
    apply: (T, n) => { T.plates = n; } },
  { id: 'frame', name: 'Light frame', line: 'Pedalling tires you slower.', prices: [24, 52, 88],
    apply: (T, n) => { T.stamina.tire *= 1 - 0.15 * n; } },
  { id: 'rudder', name: 'Wind rudder', line: 'Side winds push you less.', prices: [28, 64],
    apply: (T, n) => { T.windPush = 1 - 0.3 * n; } },
  { id: 'pontoons', name: 'Log pontoons', line: 'Float higher and leave the water sooner.', prices: [36],
    apply: T => { T.water.buoyancy = 2.8; T.water.drag = 1.5; } },
  { id: 'seat', name: 'Second seat', line: 'Carry two passengers at once.', prices: [164],
    apply: T => { T.seats = 2; } },
  { id: 'cushions', name: 'Fur cushions', line: 'Passengers stay patient longer, so they pay more.', prices: [36, 76],
    apply: (T, n) => { T.fare.ridePatience = 1 + n; } },
  { id: 'pouch', name: 'Fruit pouch', line: 'Packed with a fruit, eaten when you run out of breath.', prices: [60],
    apply: T => { T.pouch = 1; } },
  { id: 'hook', name: 'Hook line', line: 'Hover over a passenger to pull them up.', prices: [124],
    apply: T => { T.hook.length = 110; } },
  { id: 'snorkel', name: 'Reed snorkels', line: 'Passengers in the water drown slower.', prices: [12, 36],
    apply: (T, n) => { T.overboard.drown += 6 * n; } },
  { id: 'sling', name: 'Better sling', line: 'Scoop stones up in flight, carry light, throw far.', prices: [28],
    apply: T => { T.stone.scoop = 60; T.stone.throw *= 1.5; T.weight.stone /= 2; } },
  { id: 'chute', name: 'Leaf parachutes', line: 'Those who fall off a cliff float down unhurt.', prices: [48, 88],
    apply: (T, n) => { T.chutes = n; } },
  { ...active('turbo', 12, 1.5), name: 'Turbo pedals', line: 'A short burst of lift, even when worn out.', prices: [76] },
  { ...active('whistle', 30, 8), name: 'Timer whistle', line: 'Those waiting stay patient for 8 seconds.', prices: [60] },
  { ...active('horn', 40, 8), name: 'Bone horn', line: 'Scares a pterodactyl away for 8 seconds.', prices: [36] },
];

/** A small reward for `at` steps on one shelf (a step is one level of one upgrade); its effect, like an upgrade's, is on the pilot's own tuning. */
export interface Bonus { at: number; line: string; apply(T: Tuning): void }
export interface Shelf { id: 'host' | 'nut' | 'legs'; name: string; items: readonly string[]; bonuses: readonly [Bonus, Bonus] }
/**
 * The workshop's shelves, three ways to fly (user, 2026-12-27: nothing is ever locked). The bonuses follow from the gear alone: not
 * saved, gone when a step is sold. No level needs one; numbers in docs/DESIGN.md. The last one takes every step, and hangs a badge on the copter.
 */
export const SHELVES: readonly Shelf[] = [
  { id: 'host', name: 'Good host', items: ['cushions', 'snorkel', 'chute', 'whistle', 'hook', 'seat'], bonuses: [
    { at: 3, line: 'perfect rides tip more', apply: T => { T.fare.tip += 1; } },
    { at: 9, line: 'everyone waits longer', apply: T => { T.fare.waitPatience *= 1.2; } }] },
  { id: 'nut', name: 'Tough nut', items: ['pontoons', 'plates', 'sling', 'horn', 'pillows'], bonuses: [
    { at: 3, line: 'back in the air sooner', apply: T => { T.respawnTime = 0.5; } },
    { at: 6, line: 'one more crash forgiven', apply: T => { T.plates += 1; } }] },
  { id: 'legs', name: 'Strong legs', items: ['frame', 'rudder', 'pouch', 'turbo'], bonuses: [
    { at: 3, line: 'stamina refills faster', apply: T => { T.stamina.rest *= 1.2; } },
    { at: 7, line: 'the copter flies faster', apply: T => { T.dragX *= 0.92; } }] },
];

/**
 * One-time items, for the next cleared level only (user, 2026-12-27): cheap, noticeable, never needed. A failed level keeps
 * them for the retry; a race neither uses nor spends them. One of each at most (one price), returned for the full price.
 */
export const SUPPLIES: readonly Upgrade[] = [
  { id: 'cake', name: 'Honey cake', line: 'Stamina comes back faster.', prices: [5],
    apply: T => { T.stamina.rest *= 1.5; } },
  { id: 'drum', name: 'Drum song', line: 'Those waiting stay patient longer.', prices: [6], shared: true,
    apply: T => { T.fare.waitPatience *= 1.5; } },
  { id: 'feather', name: 'Lucky feather', line: 'One more passenger may be lost.', prices: [6], shared: true,
    apply: T => { T.spareLoss = 1; } },
];
/** Everything the workshop sells. */
export const ITEMS: readonly Upgrade[] = [...UPGRADES, ...SUPPLIES];

/** What a pilot has installed: upgrade id to level. In flight, 0 is an active item left at home for another (`fitted`): it does nothing but count as a step. */
export type Gear = Readonly<Record<string, number>>;

const byId = new Map(ITEMS.map(u => [u.id, u]));
export const levelOf = (gear: Gear, id: string) => gear[id] ?? 0;
export const isActive = (id: string) => !!byId.get(id)?.active;
export const isSupply = (id: string) => SUPPLIES.some(u => u.id === id);
/** The shelf's steps this gear has, and how many there are. */
export const stepsOf = (gear: Gear, s: Shelf) => s.items.reduce((n, id) => n + (id in gear ? Math.max(1, gear[id]!) : 0), 0);
export const allSteps = (s: Shelf) => s.items.reduce((n, id) => n + byId.get(id)!.prices.length, 0);
/** Gear without its one-time items, and the items alone. */
export const lasting = (gear: Gear): Gear => Object.fromEntries(Object.entries(gear).filter(([id]) => !isSupply(id)));
export const suppliesOf = (gear: Gear): string[] => Object.keys(gear).filter(isSupply);
/** Gear with these one-time items added (unknown ids and repeats count once). */
export const withSupplies = (gear: Gear, ids: readonly string[] = []): Gear => ids.some(id => isSupply(id) && !gear[id]) ? { ...gear, ...Object.fromEntries(ids.filter(isSupply).map(id => [id, 1])) } : gear;

/** The active items owned but not in use, and gear with these added. */
export const spareOf = (gear: Gear): string[] => Object.keys(gear).filter(id => gear[id] === 0);
export const withSpare = (gear: Gear, ids: readonly string[] = []): Gear => ids.length ? { ...Object.fromEntries(ids.map(id => [id, 0])), ...gear } : gear;

/** Is this well-formed gear: known ids only, each at a level that exists, and one active item at most? What a peer flies with is untrusted. */
export const isGear = (v: unknown): v is Gear => typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([id, n]) => Number.isInteger(n) && n >= 1 && n <= (byId.get(id)?.prices.length ?? 0)) && Object.keys(v).filter(isActive).length <= 1;

/** What of saved gear still exists: an upgrade that is gone is dropped, a level that is gone becomes the highest there is. */
export const knownGear = (v: unknown): Gear => Object.fromEntries(Object.entries(v ?? {}).flatMap(([id, n]) => {
  const u = byId.get(id);
  return u && Number.isInteger(n) && n >= 1 ? [[id, Math.min(n, u.prices.length)]] : [];
}));

/** The tuning table with every installed upgrade and every bonus reached applied. */
export function tune(T: Tuning, gear: Gear): Tuning {
  const out = structuredClone(T);
  for (const u of ITEMS) if (levelOf(gear, u.id)) u.apply(out, levelOf(gear, u.id));
  for (const s of SHELVES) for (const b of s.bonuses) if (stepsOf(gear, s) >= b.at) b.apply(out);
  return out;
}

/** The shared one-time items in the level: those of every pilot flying it (one who left takes theirs along). */
const sharedIn = (w: Pick<World, 'gear'> & { copters?: readonly { id: number }[] }) =>
  [...new Set((w.copters ? w.copters.map(c => w.gear[c.id]) : Object.values(w.gear)).flatMap(g => suppliesOf(g ?? {}).filter(id => byId.get(id)!.shared)))].sort();
/** The one-time items at work for pilot `id`: their own, and anyone's shared ones. */
export const suppliesFor = (w: Pick<World, 'gear'> & { copters?: readonly { id: number }[] }, id: number): string[] => [...new Set([...suppliesOf(w.gear[id] ?? {}), ...sharedIn(w)])];
/** One object per gear and shared items, so the tuning cache below keeps working. */
const combos = new WeakMap<Gear, Map<string, Gear>>();
const combo = (gear: Gear, shared: string[]): Gear => {
  if (!shared.length) return gear;
  let by = combos.get(gear);
  if (!by) combos.set(gear, by = new Map());
  const key = shared.join();
  if (!by.has(key)) by.set(key, withSupplies(gear, shared));
  return by.get(key)!;
};

const tuned = new WeakMap<Gear, { from: Tuning; T: Tuning }>();
const NONE: Gear = {};
/** What everyone in the level shares, whoever flies: the level's allowance reads it. */
export const teamTuning = (w: Pick<World, 'T' | 'gear'> & { copters?: readonly { id: number }[] }): Tuning => tuningFor(w.T, combo(NONE, sharedIn(w)));
/** The tuning copter `id` flies with: the game's, plus that pilot's upgrades and anyone's shared one-time items. */
export function tuningOf(w: Pick<World, 'T' | 'gear'> & { copters?: readonly { id: number }[] }, id: number): Tuning {
  return tuningFor(w.T, combo(w.gear[id] ?? NONE, sharedIn(w)));
}
function tuningFor(T: Tuning, gear: Gear): Tuning {
  if (!Object.keys(gear).length) return T;
  let hit = tuned.get(gear);
  if (!hit || hit.from !== T) tuned.set(gear, hit = { from: T, T: tune(T, gear) });
  return hit.T;
}

// ---------- the counter ----------

/** A pilot's own: nuggets to spend, what is owned, and the active item chosen for the gear key (activeOf checks it). */
export interface Purse { nuggets: number; gear: Gear; active?: string }
export const EMPTY_PURSE: Purse = { nuggets: 0, gear: {} };

/** The next level's price, or null once fully upgraded. */
export const priceOf = (gear: Gear, u: Upgrade): number | null => u.prices[levelOf(gear, u.id)] ?? null;

/** The purse after buying the next level, or null if it cannot be bought. */
export function buy(p: Purse, u: Upgrade): Purse | null {
  const price = priceOf(p.gear, u);
  return price === null || price > p.nuggets ? null : { ...p, ...(isActive(u.id) ? { active: u.id } : {}), nuggets: p.nuggets - price, gear: { ...p.gear, [u.id]: levelOf(p.gear, u.id) + 1 } };
}

/** The purse after selling the top level back at today's price (default: trying things out is free, unless the price changed since), or null if there is none. */
export function sell(p: Purse, u: Upgrade): Purse | null {
  const n = levelOf(p.gear, u.id);
  if (!n) return null;
  const { [u.id]: _, ...rest } = p.gear;
  return { ...p, nuggets: p.nuggets + u.prices[n - 1]!, gear: n > 1 ? { ...rest, [u.id]: n - 1 } : rest };
}

/** The purse after a cleared level: the one-time items it was flown with are used up (`flown`: the gear the level had for this pilot). */
export function usedUp(p: Purse, flown: Gear | undefined): Purse {
  const gone = suppliesOf(flown ?? {}).filter(id => p.gear[id]);
  return gone.length ? { ...p, gear: Object.fromEntries(Object.entries(p.gear).filter(([id]) => !gone.includes(id))) } : p;
}

/** The active item in use: the one chosen, else any other that is owned. */
export function activeOf(p: Purse): string | undefined {
  const owned = Object.keys(p.gear).filter(isActive);
  return owned.find(id => id === p.active) ?? owned[0];
}

/** The purse with an owned active item put in use instead of the current one, or null if there is nothing to change. */
export const equip = (p: Purse, u: Upgrade): Purse | null =>
  isActive(u.id) && levelOf(p.gear, u.id) && activeOf(p) !== u.id ? { ...p, active: u.id } : null;

/** What the copter flies with: everything owned, but of the active items only the one in use works (the others are at 0). */
export const fitted = (p: Purse): Gear => Object.fromEntries(Object.entries(p.gear).map(([id, n]) => [id, isActive(id) && id !== activeOf(p) ? 0 : n]));
