import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { caveByNumber, padCentre, testLevel, type Level } from '../src/core/level';
import { pteroAt } from '../src/core/ptero';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { validateLevel } from '../src/level/validate';
import { H, seconds, T } from './helpers';

/** Rules that a broken version of the code once passed every test with (mutation run, 2026-12-22). */

const world = (lv: Level = testLevel(), pilots = ['hero-b']) => { const w = newWorld(lv, pilots, T); run(w, 1); return w; };
function run(w: World, ticks: number) { const seen = []; for (let i = 0; i < ticks; i++) { stepWorld(w, {}, hostSystems([0])); seen.push(...w.events); } return seen; }
const park = (w: World, cave: number, id = 0) => Object.assign(w.copters[id]!, padCentre(caveByNumber(w.level, cave), H), { ground: true, vx: 0, vy: 0 });
const riding = (lv?: Level) => { const w = world(lv); park(w, 1); while (w.passengers[0]!.state !== 'riding') run(w, 1); return w; };

describe('money', () => {
  it('the score is what the passenger pays now, not the full fare', () => {
    const w = riding(); w.passengers[0]!.value = T.fare.start / 2; park(w, 2);
    const paid = run(w, seconds(1)).find(e => e.type === 'delivered')!;
    expect(w.score).toBe(Math.ceil(w.passengers[0]!.value / T.fare.nugget));
    expect(paid).toMatchObject({ pay: { total: w.score } });
  });
  it('goodwill stops at the least they pay, on the pad, on board and after a hard landing', () => {
    const w = riding(), p = w.passengers[0]!; p.value = T.fare.min + 1;
    Object.assign(w.copters[0]!, { y: 900 - H / 2 - 3, vy: (T.softLanding + T.crashSpeed) / 2, ground: false });
    expect(run(w, 5).map(e => e.type)).toContain('hardLanding');
    expect(p.value).toBe(T.fare.min);
    run(w, seconds(5)); expect(p.value).toBe(T.fare.min);
  });
});

describe('after a crash', () => {
  const crashed = () => { const w = riding(); Object.assign(w.copters[0]!, { y: 700, vy: T.crashSpeed * 3, ground: false, stamina: 5 }); while (!run(w, 1).some(e => e.type === 'crash')); return w; };
  it('the copter comes back at the start, rested up to restTo and protected for a moment', () => {
    const w = crashed(), c = w.copters[0]!;
    while (c.dead > 0) run(w, 1);
    expect(c).toMatchObject({ x: w.level.start.x, stamina: T.stamina.restTo, hurt: T.invulnerableTime });
  });
  it('the dropped rider is back on their pad after the respawn delay, not before', () => {
    const w = crashed(), p = w.passengers[0]!;
    run(w, seconds(T.fare.respawnDelay) - 5); expect(p.state).toBe('walking');
    run(w, 10); expect(p).toMatchObject({ state: 'waiting', copter: null });
  });
  it('a wreck neither eats a fruit nor is hit by the pterodactyl', () => {
    const path = { points: [{ x: 0, y: 300 }, { x: 1000, y: 300 }], speed: 100 }, w = world(testLevel({ ptero: path }));
    const at = pteroAt(path, w.t + T.dt, T);
    Object.assign(w.copters[0]!, { x: at.x, y: at.y, dead: 1 }); w.fruit = { x: at.x, y: at.y, vy: 0, resting: false };
    expect(run(w, 1).map(e => e.type)).toEqual([]);
    expect(w.fruit).not.toBeNull();
  });
});

describe('the pterodactyl shoves away from itself', () => {
  it.each([[-20, -1], [20, 1]])('a copter %i px from its middle goes %i', (off, dir) => {
    const path = { points: [{ x: 500, y: 300 }, { x: 1500, y: 300 }], speed: 100 }, w = world(testLevel({ ptero: path })), at = pteroAt(path, w.t + T.dt, T), c = w.copters[0]!;
    Object.assign(c, { x: at.x + off, y: at.y, vx: 0, vy: 0, ground: false });
    expect(run(w, 1)).toContainEqual({ type: 'pteroHit', copter: 0, dir });
    expect(Math.sign(c.vx)).toBe(dir);
  });
});

describe('a busy pad', () => {
  it('the next passenger from the same cave stays in until the one outside has gone', () => {
    const w = world(testLevel({ fares: [{ from: 1, to: 2, weight: 'light', at: 0 }, { from: 1, to: 2, weight: 'light', at: 1 }], beats: [0.1, 0.2] }));
    Object.assign(w.copters[0]!, { x: 1000 }); run(w, seconds(3));
    expect(w.passengers).toHaveLength(1);
    park(w, 1); while (w.passengers[0]!.state !== 'riding') run(w, 1);
    run(w, 2); expect(w.passengers.map(p => p.state)).toEqual(['riding', 'emerging']);
  });
});

describe('fares a level may not have', () => {
  it('none at all, or one that goes nowhere', () => {
    expect(validateLevel(testLevel({ fares: [], beats: [] }), T)).toContain('no fares');
    expect(validateLevel(testLevel({ fares: [{ from: 1, to: 1, weight: 'light' }] }), T)).toContain('fare 1-1: goes nowhere');
  });
});
