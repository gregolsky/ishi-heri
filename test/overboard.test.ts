import { payment } from '../src/core/fare';
import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { testLevel, type Level } from '../src/core/level';
import { waitX } from '../src/core/passengers';
import { floatingFor } from '../src/core/overboard';
import { newCopter, submerged } from '../src/core/copter';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { drownGlyph, passengerPose, SWIM } from '../src/app/look';
import { LEVELS } from '../src/level/levels';
import { knockedLanding } from '../src/level/validate';
import { H, seconds, T } from './helpers';

/**
 * A ledge with cave 1 on it (pad 460..680 on 600), water below its right side (700..1100, top 800), and cave 2 on the floor.
 * Fares 1-2, 2-1, so a drowned fare opens the next.
 */
const pond = (): Level => testLevel({
  solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 400, h: 40 }],
  caves: [{ n: 1, x: 320, w: 360, floor: 600 }, { n: 2, x: 1560, w: 360, floor: 900 }],
  water: [{ x: 700, y: 800, w: 400, h: 100 }], start: { x: 1400, y: 849 },
  fares: [{ from: 1, to: 2, weight: 'normal' }, { from: 2, to: 1, weight: 'light' }], beats: [0.1, 0.2],
});
const world = (lv = pond()) => { const w = newWorld(lv, ['hero-b'], T); run(w, 1); return w; };
function run(w: World, ticks: number) {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) { stepWorld(w, {}, hostSystems([0])); seen.push(...w.events.map(e => e.type)); }
  return seen;
}
const runUntil = (w: World, done: () => boolean, max = seconds(20)) => { const seen: string[] = []; for (let i = 0; i < max && !done(); i++) seen.push(...run(w, 1)); return seen; };
/** Copter 0 hanging just over the pad, touching the waiting passenger from the left. */
const bump = (w: World) => Object.assign(w.copters[0]!, { x: waitX(w, 1) - 46, y: 600 - H / 2 - 10, vx: 0, vy: 30, ground: false });
/** Copter 0 floating on the pond at x, held there. */
const floatAt = (w: World, x: number) => Object.assign(w.copters[0]!, { x, y: 800 - H / 2 + 30, vx: 0, vy: 0, ground: false });

describe('knocked off a pad', () => {
  it('a copter touching a waiting passenger knocks them off, away from it', () => {
    const w = world(), p = w.passengers[0]!;
    bump(w);
    expect(run(w, 1)).toContain('passengerKnocked');
    expect(p).toMatchObject({ state: 'knocked', copter: null });
    expect(p.vx).toBeGreaterThan(0);
    expect(w.stats.knocked).toBe(1);
  });
  it('a copter standing still on the pad does not knock anyone over', () => {
    const w = world();
    Object.assign(w.copters[0]!, { x: waitX(w, 1) - 46, y: 600 - H / 2, vx: 0, vy: 0, ground: true });
    expect(run(w, 5)).not.toContain('passengerKnocked');
  });
  it('a copter landing anywhere else on the pad, clear of the passenger, never knocks them over', () => {
    const pad = pond().caves[0]!;
    for (let x = pad.x + T.copter.drawn / 2 - 40; ; x += 20) {
      const w = world(), p = w.passengers[0]!;
      if (x + T.copter.drawn / 2 >= p.x - T.overboard.body.w / 2) break; // from here on it would touch them
      Object.assign(w.copters[0]!, { x, y: 600 - H / 2 - 30, vx: 0, vy: 40, ground: false });
      expect(run(w, seconds(3)), `copter at ${x}`).not.toContain('passengerKnocked');
      expect(w.copters[0]!.ground).toBe(true);
    }
  });
  it('knocked over water, they land in it and tread water at the surface', () => {
    const w = world(), p = w.passengers[0]!;
    bump(w); run(w, 1); w.copters[0]!.y = 100;
    runUntil(w, () => p.state !== 'knocked');
    expect(p).toMatchObject({ state: 'swimming', y: 800, air: expect.any(Number) });
    expect(p.x).toBeGreaterThan(700);
  });
  it('knocked onto ground, they are stunned, then walk back and wait again, more impatient', () => {
    const w = world(testLevel()), p = w.passengers[0]!, home = waitX(w, 1), fare = p.value;
    Object.assign(w.copters[0]!, { x: home - 46, y: 900 - H / 2 - 10, vx: 0, vy: 30, ground: false }); run(w, 1); w.copters[0]!.y = 100;
    runUntil(w, () => p.state !== 'knocked');
    expect(p.state).toBe('stunned');
    expect(passengerPose(p, w).glyph).toBe('bonk');
    runUntil(w, () => p.state === 'waiting');
    expect(p).toMatchObject({ state: 'waiting', x: home, y: 900 });
    expect(p.value).toBeLessThan(fare - T.overboard.knockCost + 1);
  });
});

describe('in the water', () => {
  const swimmer = () => {
    const w = world(), p = w.passengers[0]!;
    bump(w); run(w, 1); w.copters[0]!.y = 100;
    runUntil(w, () => p.state !== 'knocked');
    return { w, p };
  };
  it('unrescued, they drown after the drown time: the fare is lost, counted, and the next fare opens', () => {
    const { w, p } = swimmer();
    runUntil(w, () => p.state === 'drowning');
    expect(p.air).toBeLessThanOrEqual(T.overboard.warn);
    const seen = runUntil(w, () => !w.passengers.includes(p));
    expect(seen).toContain('passengerDrowned');
    expect(w.stats.drowned).toBe(1);
    expect(w.delivered).toBe(0);
    run(w, 1);
    expect(w.passengers.some(q => q.from === 2)).toBe(true); // the next fare has its own arrival time
  });
  it('a copter floating on the same water: they swim to it and climb in, paying half the fare', () => {
    const { w, p } = swimmer();
    const fare = p.value, x0 = p.x;
    floatAt(w, 1000);
    run(w, seconds(0.5));
    expect(p.x).toBeGreaterThan(x0); // swimming over
    const seen = runUntil(w, () => p.state === 'riding', seconds(8));
    expect(seen).toContain('passengerRescued');
    expect(seen).toContain('boarded');
    expect(payment(p, T).total).toBeLessThanOrEqual(Math.ceil(Math.ceil(fare / T.fare.nugget) * T.overboard.rescueShare));
    expect(w.stats.rescued).toBe(1);
  });
  it('if the copter lifts off while they climb in, they are back in the water, breath and all', () => {
    const { w, p } = swimmer();
    floatAt(w, p.x + 80);
    runUntil(w, () => p.state === 'hopIn');
    const air = p.air;
    Object.assign(w.copters[0]!, { y: 300 });
    run(w, 1);
    expect(p).toMatchObject({ state: 'swimming', copter: null, air });
  });
  it('drawn cut at the water line with escalating warnings, sinking while drowning', () => {
    const { w, p } = swimmer();
    const pose = passengerPose(p, w);
    expect(pose).toMatchObject({ anim: 'drown', glyph: 'panting', swim: { line: 800, drop: 0 } }); // treading water: front view
    p.state = 'drowning'; p.air = T.overboard.warn / 2;
    expect(passengerPose(p, w).swim!.drop).toBeGreaterThan(pose.swim!.drop + SWIM.sink / 3);
    const D = T.overboard.drown;
    expect([D, D * 0.6, D * 0.2].map(a => drownGlyph(a, D))).toEqual(['panting', 'scared', 'bonk']);
  });
  it('swimming over to a floating copter plays the side-view swim, facing the way they swim; drowning flails', () => {
    const { w, p } = swimmer();
    floatAt(w, p.x + 200); run(w, 2);
    expect(passengerPose(p, w)).toMatchObject({ anim: 'swim', flip: false });
    const l = swimmer();
    l.p.x = 1050; floatAt(l.w, 800); run(l.w, 2);
    expect(passengerPose(l.p, l.w)).toMatchObject({ anim: 'swim', flip: true });
    l.p.state = 'drowning';
    expect(passengerPose(l.p, l.w).anim).toBe('drown');
  });
});

describe('stacked pools', () => {
  // an upper pool on a shelf (top 400, 100 deep) over a lower pool (top 800), with flyable air between them
  const stacked = () => testLevel({
    solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 600, y: 500, w: 600, h: 40 }],
    water: [{ x: 600, y: 400, w: 600, h: 100 }, { x: 300, y: 800, w: 1400, h: 100 }],
  });
  it('the air below a raised pool is not underwater', () => {
    const lv = stacked();
    expect(submerged(Object.assign(newCopter(0, 'hero-b', { x: 900, y: 650 }, T), {}), lv.water, T)).toBe(0);
    expect(submerged(newCopter(0, 'hero-b', { x: 900, y: 420 }, T), lv.water, T)).toBeGreaterThan(0);
    expect(submerged(newCopter(0, 'hero-b', { x: 900, y: 820 }, T), lv.water, T)).toBeGreaterThan(0);
  });
  it('someone falling past the upper pool splashes into the lower one', () => {
    const w = world(stacked()), p = w.passengers[0]!;
    Object.assign(p, { state: 'knocked', x: 900, y: 600, vx: 0, vy: 0 });
    runUntil(w, () => p.state !== 'knocked');
    expect(p).toMatchObject({ state: 'swimming', y: 800 });
  });
  it('a swimmer is rescued only by a copter floating on their own pool', () => {
    const w = world(stacked()), p = w.passengers[0]!;
    Object.assign(p, { state: 'swimming', x: 900, y: 800, air: 8, copter: null });
    const c = Object.assign(w.copters[0]!, { x: 1000, y: 400 - H / 2 + 30, vx: 0, vy: 0, ground: false });
    expect(floatingFor(w, p, c)).toBe(false); // floating on the upper pool, right above them
    Object.assign(c, { y: 800 - H / 2 + 30 });
    expect(floatingFor(w, p, c)).toBe(true);
  });
});

describe('a full copter, the level\'s edge, and a hop cut short', () => {
  const swimming = () => { const w = world(), p = w.passengers[0]!; Object.assign(p, { state: 'swimming', x: 900, y: 800, air: 10, copter: null }); return { w, p }; };
  it('bug: a swimmer climbed into a copter whose only seat was taken', () => {
    const { w, p } = swimming();
    w.passengers.push({ ...p, id: 99, state: 'riding', copter: 0, air: 0 });
    for (let i = 0; i < seconds(2); i++) { floatAt(w, 940); run(w, 1); }
    expect(p).toMatchObject({ state: 'swimming', x: 900, copter: null });
  });
  it('they swim to the nearer of two copters', () => {
    const { w, p } = swimming(); w.copters.unshift({ ...newCopter(1, 'hero-c', { x: 760, y: 0 }, T) });
    for (let i = 0; i < 10; i++) { for (const [c, x] of [[w.copters[0]!, 720], [w.copters[1]!, 1000]] as const) Object.assign(c, { x, y: 800 - H / 2 + 30, vx: 0, vy: 0 }); run(w, 1); }
    expect(p.x).toBeGreaterThan(900);
  });
  it('bug: a hop broken off counted as a rescue and halved the fare; only getting in does, once', () => {
    const { w, p } = swimming(), seen: string[] = [];
    floatAt(w, 900); seen.push(...runUntil(w, () => p.state === 'hopIn')); w.copters[0]!.y = 100; seen.push(...run(w, 1));
    expect([p.state, !!p.rescued, w.stats.rescued]).toEqual(['swimming', false, 0]);
    for (let i = 0; i < seconds(2); i++) { floatAt(w, 900); seen.push(...run(w, 1)); }
    expect([p.state, p.rescued, w.stats.rescued]).toEqual(['riding', true, 1]);
    expect(seen.filter(e => e === 'passengerRescued')).toHaveLength(1);
  });
  it('bug: knocked at the level\'s edge, they fell past the rock beside it and out of the world', () => {
    const bad = LEVELS.flatMap(lv => lv.caves.flatMap(c => ([1, -1] as const).map(dir => ({ lv, c, dir, at: knockedLanding(lv, T, c, dir) }))))
      .filter(({ lv, at }) => !at.water && !lv.solids.some(s => s.y === at.y && at.x >= s.x && at.x <= s.x + s.w));
    expect(bad.map(b => `${b.lv.name} ${b.c.n} ${b.dir}`)).toEqual([]);
    const w = world(testLevel()), p = w.passengers[0]!;
    for (const x of [2, 1998]) { Object.assign(p, { state: 'knocked', x, y: 890, vx: x < 1000 ? -300 : 300, vy: 100 }); runUntil(w, () => p.state !== 'knocked'); expect(p).toMatchObject({ state: 'stunned', y: 900 }); }
  });
});
