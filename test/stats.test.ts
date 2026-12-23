import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../src/core/events';
import { testLevel } from '../src/core/level';
import { averageWait, newStats, pilotStats, rank, rating, stats, totals } from '../src/core/stats';
import { newWorld, type World } from '../src/core/world';
import { fly, restY, T } from './helpers';

const world = () => newWorld(testLevel(), ['hero-b', 'heroine-c'], T);
const pay = (left: number, tip = 0) => ({ full: 10, slow: 10 - left, rough: 0, rescue: 0, tip, total: left + tip });
const tick = (w: World, ...events: GameEvent[]) => { w.events = events; stats(w, {}); };

describe('level stats', () => {
  it('every copter gets a column, even with nothing to show', () => {
    const w = world(); tick(w);
    expect(w.stats.pilots.map(p => p.id)).toEqual([0, 1]);
  });
  it('fares delivered and nuggets earned, per pilot, with what was lost and tipped', () => {
    const w = world();
    tick(w, { type: 'delivered', copter: 0, passenger: 0, pay: pay(8) }, { type: 'delivered', copter: 1, passenger: 1, pay: pay(5, 2) });
    tick(w, { type: 'delivered', copter: 0, passenger: 2, pay: pay(4) });
    expect(pilotStats(w.stats, 0)).toMatchObject({ delivered: 2, fares: 20, slow: 8, tips: 0, nuggets: 12 });
    expect(totals(w.stats)).toMatchObject({ delivered: 3, fares: 30, slow: 13, tips: 2, nuggets: 19 });
  });
  it('hard landings, perfect landings, crashes, fruit and pterodactyl hits are counted for whoever had them', () => {
    const w = world();
    tick(w, { type: 'hardLanding', copter: 0 }, { type: 'perfectLanding', copter: 1 }, { type: 'crash', copter: 1 },
      { type: 'fruitEaten', copter: 0 }, { type: 'pteroHit', copter: 1, dir: 1 });
    expect(pilotStats(w.stats, 0)).toMatchObject({ hardLandings: 1, perfectLandings: 0, crashes: 0, fruit: 1, pteroHits: 0 });
    expect(pilotStats(w.stats, 1)).toMatchObject({ hardLandings: 0, perfectLandings: 1, crashes: 1, fruit: 0, pteroHits: 1 });
  });
  it('a stone hit (pterodactyl knocked out, fruit shaken loose) belongs to whoever dropped the stone last', () => {
    const w = world();
    tick(w, { type: 'stoneDropped', copter: 1 });
    tick(w, { type: 'pteroKnockedOut' });
    tick(w, { type: 'stoneDropped', copter: 0 });
    tick(w, { type: 'fruitFell' });
    expect([pilotStats(w.stats, 0), pilotStats(w.stats, 1)].map(p => [p.stoneDrops, p.stoneHits])).toEqual([[1, 1], [1, 1]]);
  });
  it('the clock runs until the level is over, then stops', () => {
    const w = world();
    for (let i = 0; i < 60; i++) tick(w);
    w.done = true; tick(w); tick(w);
    expect(w.stats.time).toBeCloseTo(60 * T.dt);
  });
  it('nothing that happens behind the results counts: a co-op copter still in the air may crash then', () => {
    const w = world(); w.done = true;
    tick(w, { type: 'crash', copter: 0 });
    expect(totals(w.stats).crashes).toBe(0);
  });
  it('the average wait is over everyone who came out, the drowned too', () => {
    const s = Object.assign(newStats(), { waited: 30, drowned: 1 });
    pilotStats(s, 0).delivered = 2;
    expect(averageWait(s)).toBe(10);
    expect(averageWait(newStats())).toBe(0);
  });
  it('one to three stones for the share of full fares earned; a drowned passenger counts as unpaid', () => {
    const s = newStats(), p = pilotStats(s, 0), full = T.fare.start / T.fare.nugget;
    expect(rating(s, T)).toBe(1);
    Object.assign(p, { delivered: 2, nuggets: Math.ceil(2 * full * T.rating[1]) });
    expect(rating(s, T)).toBe(3);
    s.drowned = 1;
    expect(rating(s, T)).toBe(2);
    p.nuggets = 2;
    expect(rating(s, T)).toBe(1);
  });
  it('impatient time adds up the seconds waiting passengers spend past TUNING.impatientAfter of fare decay', () => {
    const w = world(), below = T.fare.start - T.fare.decayPerSecond * T.impatientAfter;
    const p = (id: number, value: number, state: 'waiting' | 'riding' = 'waiting') => ({ id, from: 1, to: 2, weight: 'light' as const, state, copter: null, x: 0, y: 0, vx: 0, vy: 0, air: 0, value, back: 0 });
    w.passengers = [p(0, below - 1), p(1, below + 1), p(2, below - 1, 'riding'), p(3, below - 5)];
    for (let i = 0; i < 60; i++) tick(w);
    expect(w.stats.impatient).toBeCloseTo(2); // two impatient waiters for one second
  });
  it('the rank: no crashes and a perfect landing for every fare', () => {
    const s = newStats();
    expect(rank(s)).toBeNull(); // nothing delivered yet
    Object.assign(pilotStats(s, 0), { delivered: 2, perfectLandings: 2 });
    expect(rank(s)).toBe('Stone-cold pro!');
    pilotStats(s, 1).crashes = 1;
    expect(rank(s)).toBeNull();
  });
});

describe('perfect landings', () => {
  const settle = (vy: number, ang = 0) => fly({ y: restY - 2, vy, ang, ground: false }, {}, 2);
  it('a slow, level touchdown is perfect', () => {
    const r = settle(T.perfectLanding.speed - 20);
    expect(r.count('landed')).toBe(1);
    expect(r.count('perfectLanding')).toBe(1);
  });
  it('a soft but quicker touchdown lands, not perfectly', () => {
    const r = settle((T.perfectLanding.speed + T.softLanding) / 2);
    expect(r.count('landed')).toBe(1);
    expect(r.count('perfectLanding')).toBe(0);
  });
  it('a slow touchdown leaning past the perfect tilt is not perfect', () => {
    const r = settle(T.perfectLanding.speed - 20, (T.perfectLanding.tilt + T.landTilt) / 2);
    expect(r.count('landed')).toBe(1);
    expect(r.count('perfectLanding')).toBe(0);
  });
});
