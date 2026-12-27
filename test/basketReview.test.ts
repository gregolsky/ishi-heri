import { describe, expect, it } from 'vitest';
import { AfterLevel } from '../src/app/afterLevel';
import { PurseStore } from '../src/app/purse';
import { paid, payRows, table } from '../src/app/results';
import { hostSystems } from '../src/core/game';
import { tally } from '../src/core/goal';
import { testLevel } from '../src/core/level';
import { newStats, pilotStats } from '../src/core/stats';
import { newWorld, stepWorld, type World } from '../src/core/world';
import type { DropSpot } from '../src/core/baskets';
import type { Gear } from '../src/core/upgrades';
import type { Message } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { input, T } from './helpers';

// Bugs an independent review found in the baskets and the one-time items (2026-12-27).
const lv = testLevel({ stone: { x: 1000, y: 900 } }), SPOT: DropSpot = { x: 1000, y: 900, water: false, from: 620 };
/** A host with a guest who can leave and come back, as the same player or as another. */
function room(guestGear: Gear = {}, old = false) {
  const [a, b] = memoryPair(), host = new HostSession([lv, lv], 'hero-b', T, a, 0, {}, undefined, () => [SPOT]);
  host.skipIntro();
  const h = host as unknown as { join(peer: string, user: string, pilot: string, gear: Gear, baskets: boolean): void; part(): void };
  const guest = new GuestSession([lv, lv], 'heroine-c', T, b, guestGear);
  if (old) { const send = b.send.bind(b); b.send = (m: Message) => send(m.t === 'hello' ? (({ baskets: _, ...rest }) => rest)(m) as Message : m); }
  const run = (n: number) => { for (let i = 0; i < n; i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); } };
  const back = (user: string, gear = guestGear) => { h.part(); h.join('again', user, 'heroine-c', gear, true); };
  const enter = () => { a.connect(); a.flush(); b.flush(); a.flush(); run(6); };
  const user = () => (host as unknown as { guestUser: string }).guestUser;
  return { host, guest, run, back, enter, user, a, b };
}

describe('1. what the guest found in baskets', () => {
  const found = (r: ReturnType<typeof room>) => { r.host.world.baskets!.found = { 0: 5, 1: 8 }; r.host.world.baskets!.pranks[1] = { bees: 0, mixed: r.host.world.t + 9 }; };
  it('stays theirs when they come back before the end, but is not paid a second time after it', () => {
    const r = room(); r.enter(); found(r);
    r.back(r.user()); expect(r.host.world.baskets!.found).toEqual({ 0: 5, 1: 8 });
    r.host.world.done = true; (r.host as unknown as { paidUser: string }).paidUser = r.user();
    r.back(r.user()); expect(r.host.world.baskets!.found).toEqual({ 0: 5 });
  });
  it('is not another player\'s, nor is the prank', () => {
    const r = room(); r.enter(); found(r); r.back('somebody else');
    expect(r.host.world.baskets!.found).toEqual({ 0: 5 }); expect(r.host.world.baskets!.pranks).toEqual({});
  });
});

describe('2. a guest with an older build joins', () => {
  it('the host keeps the nuggets it found; no more baskets or pranks; the guest hears of none', () => {
    const r = room({}, true), bw = r.host.world.baskets!;
    bw.found[0] = 6; bw.pranks[0] = { bees: 0, mixed: 99 }; bw.plan = [{ at: 0, prize: 'cake' }]; const sent: Message[] = [], send = r.a.send.bind(r.a);
    r.a.send = (m: Message) => { sent.push(structuredClone(m)); send(m); };
    r.enter();
    expect(r.host.world.baskets).toMatchObject({ plan: [], basket: null, pranks: {}, found: { 0: 6 } });
    const snaps = sent.filter(m => m.t === 'snap'); expect(snaps.length).toBeGreaterThan(0); expect(snaps.some(m => 'baskets' in (m as { s: object }).s)).toBe(false);
  });
});

describe('3. throwing under the mushroom', () => {
  const mix = (w: World, id: number) => { w.baskets = { plan: [], basket: null, found: {}, pranks: { [id]: { bees: 0, mixed: 99 } }, n: 0 }; w.stone = { ...w.stone!, heldBy: id, resting: false }; };
  it('goes the way the copter leans', () => {
    const w = newWorld(lv, ['a'], T); mix(w, 0); Object.assign(w.copters[0]!, { x: 1000, y: 400, ground: false });
    stepWorld(w, { 0: input({ drop: true, right: true }) }, hostSystems([0]));
    expect(w.stone!.vx).toBeLessThan(0);
    for (let i = 0; i < 20; i++) stepWorld(w, { 0: input({ up: true, right: true }) }, hostSystems([0]));
    expect(w.copters[0]!.vx).toBeLessThan(0);
  });
  it('a guest\'s is swapped once, not twice', () => {
    const r = room(); r.enter(); mix(r.host.world, 1); r.run(4);
    Object.assign(r.guest.world.copters[0]!, { x: 1000, y: 400, vx: 0, vy: 0, ground: false }); r.run(4);
    r.guest.tick(input({ drop: true, right: true })); r.b.flush(); r.a.flush(); r.host.tick(input());
    expect(r.host.world.stone!.heldBy).toBeNull(); expect(r.host.world.stone!.vx).toBeLessThan(-50);
  });
});

describe('4. the line drops in the workshop and comes back', () => {
  it('nothing is paid again, and what was just bought is not used up', () => {
    const box = new Map<string, string>(), purse = new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } }));
    purse.set({ nuggets: 0, gear: { cake: 1 } });
    const s = new HostSession([lv, lv], 'hero-b', T, undefined, 0, { cake: 1 }), after = new AfterLevel(s, purse, 2, () => {}, () => {});
    pilotStats(s.world.stats, 0).nuggets = 9; s.world.done = true; after.update(0.1);
    expect(purse.get()).toMatchObject({ nuggets: 9, gear: {} });
    purse.set({ nuggets: 5, gear: { cake: 1 } });
    s.world = structuredClone(s.world); after.update(0.1); // the same level's end once more, as a snapshot brings it
    expect(purse.get()).toMatchObject({ nuggets: 5, gear: { cake: 1 } });
  });
});

describe('5. a guest\'s lucky feather', () => {
  it('allows one more loss a level, however often they leave and come back, and with whoever is here', () => {
    const r = room({ feather: 1 }), one = () => { const t = tally(r.host.world); return t.total - t.need; };
    r.enter(); const with2 = one();
    (r.host as unknown as { part(): void }).part(); expect(one()).toBe(with2); // it stays when they go
    for (let i = 0; i < 3; i++) { r.back(r.user()); expect(one(), `${i}`).toBe(with2); }
    r.back('another', { feather: 1 }); expect(one()).toBe(with2);
    r.back('a third', {}); expect(one()).toBe(with2);
  });
});

describe('6. the results', () => {
  const s = newStats(); Object.assign(pilotStats(s, 0), { fares: 40, slow: 4, tips: 2, nuggets: 38 }); Object.assign(pilotStats(s, 1), { fares: 20, nuggets: 20 });
  it('show what came from baskets, so the sum is what the purse got', () => {
    const rows = table(payRows({ 0: 7 }), paid(s.pilots, { 0: 7 }));
    expect(rows.map(r => r.label).slice(-3)).toEqual(['Perfect tips', 'From baskets', 'Nuggets']);
    expect(rows.slice(-2).map(r => r.values)).toEqual([['7', '0'], ['45', '20']]);
  });
  it('no such row without any', () => { for (const none of [undefined, {}, { 0: 0 }] as (Record<number, number> | undefined)[]) { expect(payRows(none).map(r => r[0])).not.toContain('From baskets'); expect(table(payRows(none), paid(s.pilots, none)).at(-1)!.values).toEqual(['38', '20']); } });
});
