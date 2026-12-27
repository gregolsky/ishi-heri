import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { caveByNumber, padCentre, testLevel, type Level } from '../src/core/level';
import { pteroAt } from '../src/core/ptero';
import { doorX, dueAt, maxWaiting, waitX } from '../src/core/passengers';
import { canopy } from '../src/core/stone';
import { newWorld, stepWorld, type Inputs, type Passenger, type World } from '../src/core/world';
import { H, input, seconds, T, W } from './helpers';

const world = (level: Level = testLevel(), players = 1) => newWorld(level, Array.from({ length: players }, () => 'hero-b'), T);
const run = (w: World, ticks: number, inputs: Inputs = {}) => {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) { stepWorld(w, inputs, hostSystems(w.copters.map(c => c.id))); seen.push(...w.events.map(e => e.type)); }
  return seen;
};
/** Parks copter `id` on a cave's pad, as close to the waiting spot as it can be without touching whoever waits there. */
const parkAt = (w: World, cave: number, id = 0) => Object.assign(w.copters[id]!, padCentre(caveByNumber(w.level, cave), H),
  { x: waitX(w, cave) - T.copter.drawn / 2 - T.overboard.body.w / 2 - 3, ground: true, vx: 0, vy: 0 });

describe('passengers and fares', () => {
  it('a passenger waits at the first fare\'s cave', () => {
    const w = world(); run(w, 1);
    expect(w.passengers).toMatchObject([{ from: 1, to: 2, state: 'waiting' }]);
  });
  it('parking at their cave boards them', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = 105;
    run(w, seconds(T.park.holdTime) + 1);
    expect(w.passengers[0]).toMatchObject({ state: 'boarding', copter: 0 });
    expect(run(w, seconds(7))).toContain('boarded');
    expect(w.passengers[0]).toMatchObject({ state: 'riding', copter: 0, x: w.copters[0]!.x + T.walk.reach }); // climbed in at the near edge
  });
  it('a passenger already beside the copter climbs straight in', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = waitX(w, 1) - 80; // in reach, not touching them
    expect(run(w, seconds(T.park.holdTime + T.walk.hop) + 4)).toContain('boarded');
  });

  it('a boarding passenger walks to the copter at walking speed', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = 105; run(w, seconds(T.park.holdTime) + 1);
    const x0 = w.passengers[0]!.x; run(w, seconds(0.5));
    expect(x0 - w.passengers[0]!.x).toBeCloseTo(T.walk.speed * 0.5, 0); // the copter parks left of the waiting spot
  });
  it('a copter taking off mid-boarding leaves the passenger behind on the pad', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = 105; run(w, seconds(T.park.holdTime) + 5);
    const x = w.passengers[0]!.x;
    Object.assign(w.copters[0]!, { y: 500, ground: false });
    expect(run(w, 2)).not.toContain('boarded');
    expect(w.passengers[0]).toMatchObject({ state: 'walkingBack', copter: null });
    expect(Math.abs(w.passengers[0]!.x - x)).toBeLessThan(2); // from where they stood, still on the pad
    const c = caveByNumber(w.level, 1);
    expect(x).toBeGreaterThan(c.x); expect(x).toBeLessThan(c.x + c.w);
    w.copters[0]!.x = 1000; // it comes down elsewhere
    run(w, seconds(c.w / T.walk.speed));
    expect(w.passengers[0]).toMatchObject({ state: 'waiting', x: waitX(w, 1) }); // bug: they stood in the middle, where the next landing knocked them off
  });
  it('at the copter they hop in over the rim: boarded once the hop is done', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = 105;
    let i = 0;
    for (; i < seconds(8) && w.passengers[0]?.state !== 'hopIn'; i++) run(w, 1);
    expect(w.passengers[0]).toMatchObject({ state: 'hopIn', copter: 0, x: 105 + T.walk.reach });
    expect(run(w, seconds(T.walk.hop) - 2)).not.toContain('boarded');
    expect(run(w, 3)).toContain('boarded');
  });
  // a pair on 06b/18: a copter resting on a pad with its seat taken had the pad's next passengers walk out under it, so its
  // take-off knocked them all into the water, however gently it lifted
  it.each(['emerging', 'walkingBack'] as const)('one %s stops clear of a parked copter with no seat for them, and its take-off knocks nobody', state => {
    const w = world(); run(w, 1);
    const c = Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 1), H), { x: waitX(w, 1) - 60, ground: true, vx: 0, vy: 0 });
    w.passengers.push({ ...w.passengers[0]!, id: 99, from: 2, to: 2, state: 'riding', copter: 0 });
    Object.assign(w.passengers[0]!, { state, x: caveByNumber(w.level, 1).x + 10 });
    run(w, seconds(8));
    const p = w.passengers[0]!, clear = T.copter.drawn / 2 + T.overboard.body.w / 2;
    expect(Math.abs(p.x - c.x)).toBeGreaterThanOrEqual(clear);
    Object.assign(c, { ground: false, vy: -40 });
    expect(run(w, seconds(1))).not.toContain('passengerKnocked');
    Object.assign(c, { x: 1000, y: 300 }); run(w, seconds(8));
    expect(w.passengers[0]).toMatchObject({ state: 'waiting', x: waitX(w, 1) }); // then on to their spot
  });
  describe('beside a full copter', () => {
    /** Copter 0 parked over cave 1's waiting spot with a rider for `to`, and cave 1's passenger just out of the door. */
    const setUp = (players = 1, to = 2, level?: Level) => {
      const w = world(level, players); run(w, 1); w.passengers.splice(1); // just the one out at cave 1
      Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 1), H), { x: waitX(w, 1) - 60, ground: true, vx: 0, vy: 0 });
      w.passengers.push({ ...w.passengers[0]!, id: 99, from: 2, to, state: 'riding', copter: 0 });
      Object.assign(w.passengers[0]!, { state: 'emerging', x: caveByNumber(w.level, 1).x + 10 });
      return w;
    };
    it('a second copter with a free seat on the same pad takes them', () => {
      const w = setUp(2);
      Object.assign(w.copters[1]!, padCentre(caveByNumber(w.level, 1), H), { x: caveByNumber(w.level, 1).x + 40, ground: true, vx: 0, vy: 0 });
      expect(run(w, seconds(12))).toContain('boarded');
      expect(w.passengers[0]).toMatchObject({ state: 'riding', copter: 1 });
    });
    it('one that never leaves: they wait beside it, nobody is knocked, and patience drains as on their spot', () => {
      const w = setUp(), p = w.passengers[0]!;
      const seen = run(w, seconds(30));
      expect(seen).not.toContain('passengerKnocked');
      expect(p.state).toBe('waiting');
      expect(p.value).toBeLessThan(T.fare.start);
    });
    it('its rider getting out here frees the seat: they walk on under it and board', () => {
      const w = setUp(1, 1);
      expect(run(w, seconds(20))).toContain('boarded');
      expect(w.passengers[0]).toMatchObject({ state: 'riding', copter: 0 });
    });
    it('two full copters side by side: they stop clear of both', () => {
      const level = testLevel({ caves: [{ n: 1, x: 100, w: 800, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }] });
      const w = setUp(2, 2, level), clear = T.copter.drawn / 2 + T.overboard.body.w / 2, a = w.copters[0]!;
      Object.assign(w.copters[1]!, padCentre(caveByNumber(w.level, 1), H), { x: a.x - clear - 10, ground: true, vx: 0, vy: 0 });
      w.passengers.push({ ...w.passengers[1]!, id: 98, copter: 1 });
      run(w, seconds(12));
      const p = w.passengers[0]!;
      expect(p.state).toBe('waiting');
      for (const c of w.copters) expect(Math.abs(p.x - c.x)).toBeGreaterThanOrEqual(clear);
    });
    const wide = (w = 700) => testLevel({ caves: [{ n: 1, x: 100, w, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }] });
    const touch = T.copter.drawn / 2 + T.overboard.body.w / 2; // nearer, the copter's reach overlaps their body
    // review, 2026-12-26: back home after a crash or a leaf landing they used to appear on their spot, under the copter
    it('one coming back on foot appears clear of it, and its take-off knocks nobody', () => {
      const w = setUp(1, 2, wide(400)), p = w.passengers[0]!, c = w.copters[0]!;
      Object.assign(p, { state: 'walking', back: T.dt });
      for (let i = 0; i < seconds(10) && p.state !== 'waiting'; i++) run(w, 1);
      expect(p.state).toBe('waiting');
      expect(Math.abs(p.x - c.x)).toBeGreaterThanOrEqual(touch);
      Object.assign(c, { ground: false, vy: -40 });
      expect(run(w, seconds(1))).not.toContain('passengerKnocked');
    });
    // review, 2026-12-26: 132-134 px off they stood safe yet walked under it to the far side
    it.each([132, 133, 133.9])('one already standing clear (%f px off) stays put', d => {
      const w = setUp(1, 2, wide()), p = w.passengers[0]!;
      Object.assign(p, { state: 'waiting', x: waitX(w, 1) }); w.copters[0]!.x = waitX(w, 1) - d;
      run(w, seconds(3));
      expect(p.x).toBe(waitX(w, 1));
    });
    it('of the places clear of the copters they take the nearest', () => {
      // A over their spot, B further left: room left of B, and between B and A
      const xs = [120, 500].map(from => {
        const w = setUp(2, 2, wide(1000)), a = w.copters[0]!;
        Object.assign(w.copters[1]!, padCentre(caveByNumber(w.level, 1), H), { x: a.x - 2 * touch - 200, ground: true, vx: 0, vy: 0 });
        w.passengers.push({ ...w.passengers[1]!, id: 98, copter: 1 });
        Object.assign(w.passengers[0]!, { state: 'walkingBack', x: caveByNumber(w.level, 1).x + from });
        run(w, seconds(15));
        return w.passengers[0]!.x - w.copters[1]!.x;
      });
      expect(xs[0]).toBeLessThan(0); // came from the door: left of B
      expect(xs[1]).toBeGreaterThan(0); // came from between them: stays between
    });
    it('rising water still reaches one who stopped beside it', () => {
      const w = setUp(1, 2); // the water comes after they are out (fare.floodNotice would keep them in)
      w.level = { ...w.level, water: [{ x: 0, y: 900, w: 700, h: 100, rise: { to: 700, speed: 200, delay: 2 } }] };
      run(w, seconds(5));
      expect(['swimming', 'drowning', 'entering']).toContain(w.passengers[0]!.state);
    });
  });
  it('a copter taking off mid-hop leaves the passenger on the pad', () => {
    const w = world(); parkAt(w, 1); w.copters[0]!.x = 105;
    for (let i = 0; i < seconds(8) && w.passengers[0]?.state !== 'hopIn'; i++) run(w, 1);
    Object.assign(w.copters[0]!, { y: 500, ground: false });
    expect(run(w, 2)).not.toContain('boarded');
    expect(w.passengers[0]).toMatchObject({ state: 'walkingBack', copter: null });
  });
  const wide = () => world(testLevel({ caves: [testLevel().caves[0]!, { n: 2, x: 1400, w: 500, floor: 900 }], fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'heavy' }], beats: [0.1, 0.2] }));
  it('a door under the minimum walk away: they hop straight to the door', () => {
    const w = wide(), door = 1650; parkAt(w, 1); run(w, seconds(2));
    Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 2), H), { x: door + T.walk.reach + T.walk.minWalk - 5, ground: true });
    for (let i = 0; i < seconds(2) && w.passengers[0]?.state !== 'hopOut'; i++) run(w, 1);
    expect(w.passengers[0]).toMatchObject({ state: 'hopOut', x: door, copter: 0 });
  });
  it('the next passenger waits while the last rider is getting out, until they are clear of the copter\'s edge', () => {
    const w = wide(); run(w, 1);
    const c = Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 2), H), { x: 1420, ground: true });
    const p = (over: Partial<Passenger>): Passenger => ({ id: 9, from: 2, to: 1, weight: 'normal', state: 'boarding', copter: 0, x: 1700, y: 900, vx: 0, vy: 0, air: 0, value: 100, back: 0, ...over });
    const out = p({ id: 8, from: 1, to: 2, state: 'hopOut', copter: 0, x: c.x + T.walk.reach, back: T.walk.hop }), next = p({});
    w.passengers = [out, next];
    run(w, 2);
    expect(next.x).toBe(1700); // still hopping out
    Object.assign(out, { state: 'leaving', copter: null, x: c.x + T.walk.reach + T.walk.clear - 1 });
    run(w, 1);
    expect(next.x).toBe(1700); // out, but not clear of the edge yet
    out.x = 1650; run(w, 2);
    expect(next.x).toBeLessThan(1700); // clear: walks up
  });
  it('a delivered passenger climbs out, walks to the cave door, thanks, goes in, and is gone', () => {
    const w = world(testLevel({ caves: [testLevel().caves[0]!, { n: 2, x: 1400, w: 500, floor: 900 }] })), door = 1650, far = 1850;
    parkAt(w, 1); run(w, seconds(2));
    Object.assign(w.copters[0]!, padCentre(caveByNumber(w.level, 2), H), { x: far, ground: true });
    let x = NaN;
    for (let i = 0; i < seconds(2) && Number.isNaN(x); i++) { run(w, 1); if (w.passengers[0]!.state === 'leaving') x = w.passengers[0]!.x; }
    expect(x).toBeCloseTo(far - T.walk.reach, 0); // climbed out on the door side, at the copter's edge
    expect(x).toBeGreaterThan(door);
    run(w, seconds((x - door) / T.walk.speed) + 2);
    expect(w.copters[0]!.load).toBe(0);
    expect(w.passengers[0]).toMatchObject({ state: 'thanking', x: door });
    run(w, seconds(T.walk.thanks));
    expect(w.passengers[0]!.state).toBe('entering');
    expect(run(w, seconds(T.walk.enter) + 1)).toContain('levelClear');
    expect(w.passengers).toEqual([]);
  });
  describe('schedule', () => {
    const three = (over: Partial<Level> = {}) => testLevel({
      caves: [...testLevel().caves, { n: 3, x: 800, w: 360, floor: 900 }],
      fares: [{ from: 1, to: 2, weight: 'normal' }, { from: 3, to: 1, weight: 'normal', at: 5 }, { from: 2, to: 3, weight: 'normal', at: 6 }], beats: [0.1, 0.2, 0.2], ...over,
    });
    it('passengers come out on their own clock while the copter is busy elsewhere, and several wait at once', () => {
      const w = world(three()); parkAt(w, 1); run(w, seconds(3));
      expect(w.passengers[0]!.state).toBe('riding');
      Object.assign(w.copters[0]!, { x: 1000, y: 300, ground: false }); // off flying, nowhere near cave 3
      run(w, seconds(2.5));
      expect(w.passengers.map(p => [p.from, p.state])).toEqual([[1, 'riding'], [3, 'emerging']]);
      run(w, seconds(8));
      expect(w.passengers.filter(p => p.state !== 'riding').map(p => [p.from, p.state])).toEqual([[3, 'waiting'], [2, 'waiting']]); // two at once, at two caves
    });
    // floating under a leaf or landed and waiting to walk home still fills a slot: nobody extra comes out meanwhile
    it.each(['floating', 'landed'] as const)('one %s counts as out there', state => {
      const w = world(three({ maxWaiting: 1 })); run(w, 1);
      Object.assign(w.passengers[0]!, { state, y: 300, back: 30 });
      run(w, seconds(8));
      expect(w.passengers.map(p => p.from)).toEqual([1]);
    });
    it('a passenger due while maxWaiting are out holds in the cave until one is picked up', () => {
      const w = world(three({ maxWaiting: 1 })); run(w, seconds(8));
      expect(w.passengers.map(p => p.from)).toEqual([1]); // 3-1 is due at 5 s but must wait for a slot
      expect(maxWaiting(w)).toBe(1);
      parkAt(w, 1); run(w, seconds(3));
      run(w, 2);
      expect(w.passengers.map(p => p.from)).toEqual([1, 3]);
    });
    it('patience starts on the pad: the fare does not drop while they walk out', () => {
      const w = world(three()); w.copters[0]!.x = 1300; run(w, seconds(5) + 1); // off cave 3's pad: there it would take them at once
      const p = w.passengers.find(q => q.from === 3)!;
      run(w, seconds(1));
      expect(p.state).toBe('emerging');
      expect(p.value).toBe(T.fare.start);
    });
    it('an empty copter flies to a waiting passenger and boards them', () => {
      const w = world(three()); w.copters[0]!.x = 1300; run(w, seconds(8)); // 1-2 waiting since takeoff, 3-1 out at 5 s; the copter beside cave 3 never moved
      expect(w.copters[0]!.load).toBe(0);
      parkAt(w, 3); run(w, seconds(3.5));
      expect(w.passengers.find(p => p.from === 3)).toMatchObject({ state: 'riding', copter: 0 });
    });
    it('co-op: one passenger per copter at takeoff, one more may wait, and each copy of the list comes a little later', () => {
      const w = world(three(), 2), plain = world(testLevel({ fares: [{ from: 1, to: 2, weight: 'normal' }, { from: 2, to: 1, weight: 'normal' }], beats: [0.1, 0.2] }), 2);
      run(plain, 1);
      expect(plain.passengers.map(p => [p.from, p.state])).toEqual([[1, 'waiting'], [2, 'waiting']]);
      expect(maxWaiting(w)).toBe(T.fare.schedule.maxWaiting + 1);
      expect(dueAt(w, 4)).toBe(dueAt(w, 1) + T.fare.schedule.coopLag); // the second copy of 3-1
    });
    it('without `at`, fares come one per copter at takeoff, then every 8-12 s', () => {
      const lv = testLevel({ fares: Array.from({ length: 6 }, (_, i) => ({ from: 1 + i % 2, to: 2 - i % 2, weight: 'normal' as const })), beats: [0.1, 0.2, 0.2, 0.2, 0.2, 0.2] });
      const w = world(lv);
      expect(dueAt(w, 0)).toBe(0);
      for (let n = 1; n < 6; n++) { const gap = dueAt(w, n) - dueAt(w, n - 1); expect(gap).toBeGreaterThanOrEqual(8); expect(gap).toBeLessThanOrEqual(12); }
    });
  });
  describe('nobody is left idle: the next passenger comes out early when an empty copter has nobody to fetch', () => {
    const fares = [[1, 2], [3, 1, 60], [2, 3, 70], [1, 3, 80]].map(([from, to, at]) => ({ from: from!, to: to!, weight: 'normal' as const, at }));
    const hall = (over: Partial<Level> = {}) => testLevel({ caves: [...testLevel().caves, { n: 3, x: 800, w: 360, floor: 900 }], fares, beats: [0.1, 0.2, 0.2, 0.2], ...over });
    const out = (w: World) => w.passengers.filter(p => p.copter === null && ['emerging', 'waiting'].includes(p.state)).map(p => p.from);
    /** Picks up at one cave and flies off with them. */
    const pickUp = (w: World, cave: number, id = 0) => { parkAt(w, cave, id); run(w, seconds(3)); expect(w.passengers.some(p => p.state === 'riding' && p.copter === id)).toBe(true); };
    const until = (w: World, type: string) => { for (let i = 0; i < seconds(5); i++) if (run(w, 1).includes(type)) return; throw new Error(`no ${type}`); };

    it('right as the last rider is delivered, and not before', () => {
      const w = world(hall()); pickUp(w, 1); run(w, seconds(5));
      expect(out(w)).toEqual([]); // the copter has a rider: 3-1 keeps to its time
      parkAt(w, 2); until(w, 'delivered'); run(w, 1);
      expect(w.t).toBeLessThan(15);
      expect(w.passengers.find(p => p.from === 3)).toMatchObject({ state: 'emerging' }); // walks out of the door as always
    });
    it('one at a time: nobody more comes early while that one waits or boards', () => {
      const w = world(hall()); pickUp(w, 1); parkAt(w, 2); run(w, seconds(10));
      expect(out(w)).toEqual([3]);
      parkAt(w, 3); until(w, 'boarded');
      expect(w.nextFare).toBe(2);
    });
    it('the later ones keep their own times: no bunching up', () => {
      const w = world(hall()); pickUp(w, 1); parkAt(w, 2); run(w, seconds(69) - Math.round(w.t / T.dt));
      expect(out(w)).toEqual([3]); // due at 60 s, out long before
      run(w, seconds(1.5));
      expect(out(w)).toEqual([3]); // 2-3 due at 70 s, out at 70 s, and straight into the copter waiting there
      expect(w.passengers.find(p => p.from === 2)).toMatchObject({ copter: 0 });
    });
    it('a crashed copter calls nobody out', () => {
      const w = world(hall()); pickUp(w, 1); parkAt(w, 2); until(w, 'delivered');
      w.copters[0]!.dead = 1; run(w, 2);
      expect(w.nextFare).toBe(1);
    });
    it('two copters: one passenger for each empty one', () => {
      const w = world(hall({ start: { x: 600, y: 849 } }), 2); run(w, 2);
      expect(out(w)).toEqual([1, 3]); // 3-1 is due at 60 s, but the second pilot has nobody
      pickUp(w, 1); run(w, seconds(5));
      expect(out(w)).toEqual([3]); // the other copter has someone to fetch
      pickUp(w, 3, 1); run(w, seconds(5));
      expect(out(w)).toEqual([]);
      parkAt(w, 2); until(w, 'delivered'); run(w, 1);
      expect(out(w)).toEqual([2]); // the first is empty again, the second still flying
    });
    it('the list keeps its order: a taken pad still holds the next one back', () => {
      const w = world(hall({ fares: [fares[0]!, { ...fares[3]!, at: 60 }, fares[2]!] , beats: [0.1, 0.2, 0.2] }), 2); run(w, seconds(3));
      expect(out(w)).toEqual([1]); // 1-3 is next, but someone stands on pad 1; 2-3 does not jump the queue
      pickUp(w, 1); run(w, 1);
      expect(out(w)).toEqual([1]);
    });
  });
  it('the next fare comes out of its cave on the level clock, before the first delivery', () => {
    const lv = testLevel({ fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'heavy' }], beats: [0.1, 0.2] });
    const w = world(lv); run(w, seconds(dueAt(w, 1)) + 1);
    expect(w.passengers).toMatchObject([{ state: 'waiting' }, { state: 'emerging', from: 2, to: 1 }]);
    expect(w.passengers[1]!.x).toBeCloseTo(doorX(caveByNumber(lv, 2)) + T.walk.speed * T.dt, 5);
    run(w, seconds(5));
    expect(w.passengers[1]!.state).toBe('waiting');
  });
  it('a copter parked in a wind area stays parked and boards its passenger', () => {
    const w = world(testLevel({ wind: [{ area: { x: 0, y: 0, w: 2000, h: 900 }, ax: 300, ay: 0 }] })); parkAt(w, 1);
    expect(run(w, seconds(2))).toContain('boarded');
  });
  it('sliding along the pad does not count as parked', () => {
    const w = world(); parkAt(w, 1);
    const slide = (ww: World) => { ww.copters[0]!.vx = T.park.maxSpeed * 3; };
    for (let i = 0; i < seconds(1); i++) stepWorld(w, {}, [slide, ...hostSystems([])]);
    expect(w.passengers[0]!.state).toBe('waiting');
  });
  it('touching down for a moment is not enough to board', () => {
    const w = world(); parkAt(w, 1);
    run(w, seconds(T.park.holdTime) - 2);
    expect(w.passengers[0]!.state).toBe('waiting');
  });
  it('parking at their destination delivers them and pays the fare', () => {
    const w = world(); parkAt(w, 1); run(w, seconds(2)); parkAt(w, 2);
    expect(run(w, seconds(1))).toContain('delivered');
    expect(w.score).toBeGreaterThan(T.fare.min / T.fare.nugget);
    expect(w.delivered).toBe(1);
  });
  it('the last delivery clears the level', () => {
    const w = world(); parkAt(w, 1); run(w, seconds(2)); parkAt(w, 2);
    expect(run(w, seconds(8))).toContain('levelClear');
    expect(w.done).toBe(true);
  });
  it('parking at the wrong cave keeps the passenger aboard', () => {
    const lv = testLevel({ caves: [...testLevel().caves, { n: 3, x: 800, w: 200, floor: 900 }] });
    const w = world(lv); parkAt(w, 1); run(w, seconds(2)); parkAt(w, 3); run(w, seconds(1));
    expect(w.passengers[0]!.state).toBe('riding');
  });
  it('the fare drops while they wait, but never below the minimum', () => {
    const w = world(); run(w, seconds(10));
    expect(w.passengers[0]!.value).toBeCloseTo(T.fare.start - 10 * T.fare.decayPerSecond, 0);
    run(w, seconds(1000));
    expect(w.passengers[0]!.value).toBe(T.fare.min);
  });
  it('a rider makes the copter heavier', () => {
    const w = world(); parkAt(w, 1); run(w, seconds(2));
    expect(w.copters[0]!.load).toBe(T.weight.normal);
  });
  it('crashing drops the passenger, who walks back to their cave and waits again', () => {
    const w = world(); parkAt(w, 1); run(w, seconds(2));
    Object.assign(w.copters[0]!, { y: 300, vy: T.crashSpeed * 2, ground: false });
    expect(run(w, seconds(3))).toContain('passengerLost');
    run(w, seconds(T.fare.respawnDelay + 1));
    expect(w.passengers[0]).toMatchObject({ state: 'waiting', copter: null });
  });
  it('co-op: each copter gets its own open fare', () => {
    const lv = testLevel({ fares: [{ from: 1, to: 2, weight: 'light' }, { from: 2, to: 1, weight: 'heavy' }] });
    const w = world(lv, 2); run(w, 1);
    expect(w.passengers.map(p => p.from)).toEqual([1, 2]);
  });
  it('co-op flies twice the passengers: the fare list runs once per copter', () => {
    const w = world(testLevel(), 2); run(w, 1);
    expect(w.passengers.map(p => p.from)).toEqual([1, 1]);
    parkAt(w, 1, 0); run(w, seconds(2)); parkAt(w, 2, 0);
    expect(run(w, seconds(1))).not.toContain('levelClear');
    parkAt(w, 1, 1); run(w, seconds(2)); parkAt(w, 2, 1);
    expect(run(w, seconds(8))).toContain('levelClear');
    expect(w.delivered).toBe(2);
  });
});

describe('the stone', () => {
  const lv = testLevel({ stone: { x: 1200, y: 900 } });
  const beside = (w: World) => Object.assign(w.copters[0]!, { x: 1200 - W / 2 - 10, y: 900 - H / 2, ground: true });
  it('bug: let go inside rock it could leave the map, and froze the other pilot\'s screen in co-op; it comes home', () => {
    const w = newWorld(lv, ['hero-b'], T);
    Object.assign(w.stone!, { x: lv.width + 12, y: lv.height + 5, vy: 300, resting: false });
    run(w, seconds(T.stone.sinkReturn + 1));
    expect(w.stone).toMatchObject({ x: 1200, resting: true, gone: 0 });
  });
  it('landing beside the stone does not pick it up by itself', () => {
    const w = world(lv); beside(w); run(w, 10);
    expect(w.stone!.heldBy).toBeNull();
  });
  it('pressing drop beside it picks it up, and it makes the copter heavier', () => {
    const w = world(lv); beside(w);
    expect(run(w, 1, { 0: input({ drop: true }) })).toContain('stoneGrabbed');
    run(w, 1);
    expect(w.copters[0]!.load).toBe(T.weight.stone);
  });
  it('a copter on a different ledge cannot pick up the stone', () => {
    const ledge = testLevel({ stone: { x: 1200, y: 900 }, solids: [...testLevel().solids, { x: 1000, y: 800, w: 140, h: 40 }] });
    const w = world(ledge); beside(w); w.copters[0]!.y = 800 - H / 2;
    run(w, 3); run(w, 1, { 0: input({ drop: true }) });
    expect(w.copters[0]!.ground).toBe(true);
    expect(w.stone!.heldBy).toBeNull();
  });
  it('pressing drop again lets it go and it falls', () => {
    const w = world(lv); beside(w); run(w, 1, { 0: input({ drop: true }) });
    Object.assign(w.copters[0]!, { y: 400, ground: false }); run(w, 1);
    expect(run(w, 1, { 0: input({ drop: true }) })).toContain('stoneDropped');
    run(w, 5);
    expect(w.stone!.heldBy).toBeNull();
    expect(w.stone!.vy).toBeGreaterThan(0);
    expect(w.stone!.vx).toBe(0); // no lean: dropped straight down
  });
  it('pressing the stone key while leaning throws it that way, and it flies on until it lands', () => {
    const w = world(lv); beside(w); run(w, 1, { 0: input({ drop: true }) });
    Object.assign(w.copters[0]!, { y: 400, ground: false, vx: 0 }); run(w, 1);
    run(w, 1, { 0: input({ drop: true, left: true }) });
    expect(w.stone!.vx).toBeLessThan(-T.stone.throw + 1);
    const x0 = w.stone!.x; run(w, 10);
    expect(w.stone!.x).toBeLessThan(x0 - 20);
    run(w, seconds(3));
    expect(w.stone).toMatchObject({ resting: true, vx: 0 });
  });
  it('a stone dropped on the pterodactyl knocks it out', () => {
    const level = testLevel({ stone: { x: 1200, y: 900 }, ptero: { points: [{ x: 400, y: 300 }, { x: 1600, y: 300 }], speed: 100 } });
    const w = world(level); run(w, 1);
    const p = pteroAt(level.ptero!, w.t + T.dt, T);
    Object.assign(w.stone!, { x: p.x, y: p.y - 40, vy: 300, resting: false });
    expect(run(w, 10)).toContain('pteroKnockedOut');
    expect(w.ptero!.out).toBeGreaterThan(0);
  });
  it('a stone dropped into the tree shakes down a fruit', () => {
    const level = testLevel({ stone: { x: 1200, y: 900 }, tree: { x: 600, y: 900 } });
    const w = world(level), leaves = canopy(level, T)!;
    Object.assign(w.stone!, { x: 600, y: leaves.y - 30, vy: 100, resting: false });
    expect(run(w, 30)).toContain('fruitFell');
    expect(w.fruit).not.toBeNull();
  });
  it('a stone that sinks in water comes back home', () => {
    const level = testLevel({ stone: { x: 1200, y: 900 }, water: [{ x: 400, y: 700, w: 400, h: 200 }] });
    const w = world(level);
    Object.assign(w.stone!, { x: 600, y: 650, vy: 0, resting: false });
    expect(run(w, 30)).toContain('stoneSunk');
    run(w, seconds(T.stone.sinkReturn + 0.5));
    expect(w.stone).toMatchObject({ x: 1200, resting: true });
  });
  it('a crash lets go of the stone', () => {
    const w = world(lv); beside(w); run(w, 1, { 0: input({ drop: true }) });
    Object.assign(w.copters[0]!, { y: 100, vy: T.crashSpeed * 2, ground: false }); run(w, seconds(3));
    expect(w.stone!.heldBy).toBeNull();
  });
});

describe('fruit', () => {
  it('flying into a fruit refills stamina', () => {
    const w = world(); const c = w.copters[0]!;
    c.stamina = 10; w.fruit = { x: c.x, y: c.y, vy: 0, resting: true };
    expect(run(w, 1)).toContain('fruitEaten');
    expect(c.stamina).toBeCloseTo(Math.min(T.stamina.max, 10 + T.tree.fruitRefill), 0);
  });
  it('a fruit that falls into water is lost', () => {
    const w = world(testLevel({ water: [{ x: 200, y: 700, w: 300, h: 200 }] }));
    w.fruit = { x: 300, y: 500, vy: 0, resting: false };
    run(w, seconds(2));
    expect(w.fruit).toBeNull();
  });
  it('a fruit falls to the ground and stays there', () => {
    const w = world(); w.fruit = { x: 300, y: 500, vy: 0, resting: false };
    run(w, seconds(2));
    expect(w.fruit).toMatchObject({ resting: true });
    expect(w.fruit!.y + T.fruit.size / 2).toBe(900);
  });
});

describe('the pterodactyl', () => {
  const path = { points: [{ x: 0, y: 300 }, { x: 1000, y: 300 }], speed: 100 };
  it('flies its path back and forth', () => {
    expect(pteroAt(path, 5, T).x).toBeCloseTo(500);
    expect(pteroAt(path, 15, T).x).toBeCloseTo(500);
    expect(pteroAt(path, 5, T).dir).toBe(1);
    expect(pteroAt(path, 15, T).dir).toBe(-1);
  });
  it('follows every leg of a bent path', () => {
    const bent = { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], speed: 10 };
    const p = pteroAt(bent, 15, { ...T, ptero: { ...T.ptero, bobAmp: 0 } });
    expect(p).toMatchObject({ x: 100, y: 50 });
  });
  it('shoves a copter it touches, costs stamina, then leaves it alone for a moment', () => {
    const level = testLevel({ ptero: path });
    const w = world(level); const c = w.copters[0]!;
    Object.assign(c, pteroAt(path, T.dt, T), { vx: 0, vy: 0 });
    expect(run(w, 1)).toContain('pteroHit');
    expect(c.stamina).toBeLessThan(T.stamina.max);
    expect(run(w, 5)).not.toContain('pteroHit');
  });
  it('a knocked-out pterodactyl does not hit anyone', () => {
    const level = testLevel({ ptero: path });
    const w = world(level); w.ptero!.out = 10;
    Object.assign(w.copters[0]!, pteroAt(path, T.dt, T));
    expect(run(w, 1)).not.toContain('pteroHit');
  });
});

describe('straight into a copter already parked at their cave', () => {
  const cave = (w: World) => caveByNumber(w.level, 1);
  /** Cave 1's passenger just out of the door (or in `state` at `x`), and copter `id` parked on the pad at `cx`. */
  const setUp = (cx: number, state: Passenger['state'] = 'emerging', x?: number, players = 1) => {
    const w = world(undefined, players); run(w, 1); w.passengers.splice(1);
    Object.assign(w.passengers[0]!, { state, x: x ?? doorX(cave(w)), back: T.fare.respawnDelay });
    for (const c of w.copters) Object.assign(c, { x: 1000, y: 300, ground: false }); // the others away
    Object.assign(w.copters[0]!, padCentre(cave(w), H), { x: cx, ground: true, vx: 0, vy: 0 });
    return w;
  };
  const states = (w: World, ticks: number) => { const seen = new Set<string>(), ev: string[] = []; for (let i = 0; i < ticks; i++) { ev.push(...run(w, 1)); seen.add(w.passengers[0]?.state ?? 'gone'); } return { seen, ev }; };
  it.each(['emerging', 'walkingBack', 'walking'] as const)('one %s on the pad walks to it and hops in, never stopping at the waiting spot', state => {
    const w = setUp(180, state, 400), { seen, ev } = states(w, seconds(10));
    expect(seen.has('waiting')).toBe(false);
    expect([...seen].slice(0, 3)).toEqual([state, 'boarding', 'hopIn']);
    expect(ev).toContain('boarded');
    expect(w.passengers[0]).toMatchObject({ state: 'riding', copter: 0, x: 180 + T.walk.reach }); // in at its near edge
  });
  it('out of the door right under one parked over it: in at once at the near edge, never walking under it, and nobody knocked', () => {
    const w = setUp(doorX(caveByNumber(world().level, 1))), x0 = w.passengers[0]!.x, { ev } = states(w, seconds(T.park.holdTime + T.walk.hop) + 3);
    expect(ev).toContain('boarded'); expect(ev).not.toContain('passengerKnocked');
    expect(Math.abs(w.passengers[0]!.x - x0)).toBeLessThanOrEqual(T.walk.speed * T.park.holdTime + 1);
  });
  it('it lands while they are on the way: they turn to it', () => {
    const w = setUp(180); Object.assign(w.copters[0]!, { x: 1000, y: 300, ground: false });
    run(w, seconds(1)); expect(w.passengers[0]!.state).toBe('emerging');
    Object.assign(w.copters[0]!, padCentre(cave(w), H), { x: 180, ground: true, vx: 0, vy: 0 });
    const { seen, ev } = states(w, seconds(10));
    expect(seen.has('waiting')).toBe(false); expect(ev).toContain('boarded');
  });
  it('it leaves first: they carry on to the waiting spot as before', () => {
    const w = setUp(130, 'emerging', 400);
    run(w, seconds(T.park.holdTime) + 2); expect(w.passengers[0]!.state).toBe('boarding');
    Object.assign(w.copters[0]!, { y: 300, ground: false, x: 1000 });
    run(w, seconds(10));
    expect(w.passengers[0]).toMatchObject({ state: 'waiting', x: waitX(w, 1) });
  });
  it('touching it but not yet at its edge: they go on walking (nobody boarding is knocked by a lift-off right beside the door)', () => {
    const w = setUp(200, 'emerging', 200 + T.walk.reach + 1); // still in its reach when it has stood long enough
    run(w, seconds(T.park.holdTime) + 1);
    expect(w.passengers[0]!.state).toBe('emerging');
    Object.assign(w.copters[0]!, { ground: false, vy: -40, y: w.copters[0]!.y - 3 });
    expect(run(w, seconds(0.5))).not.toContain('passengerKnocked');
  });
  it('someone already waiting at the spot goes first', () => {
    const w = setUp(180, 'walking', 300);
    w.passengers.push({ ...w.passengers[0]!, id: 77, state: 'waiting', x: waitX(w, 1) });
    run(w, seconds(T.park.holdTime) + 1);
    expect(w.passengers.map(p => [p.id, p.state])).toEqual([[w.passengers[0]!.id, 'walking'], [77, 'boarding']]);
  });
  it('two parked: the nearer with a free seat takes them', () => {
    const w = setUp(380, 'emerging', 150, 2);
    Object.assign(w.copters[1]!, padCentre(cave(w), H), { x: 140, ground: true, vx: 0, vy: 0 });
    run(w, seconds(T.park.holdTime) + 1);
    expect(w.passengers[0]).toMatchObject({ state: 'boarding', copter: 1 });
  });
  it('one with no free seat is passed by, as before', () => {
    const w = setUp(180, 'emerging', 400);
    w.passengers.push({ ...w.passengers[0]!, id: 99, from: 2, to: 2, state: 'riding', copter: 0 });
    run(w, seconds(T.park.holdTime) + 1);
    expect(w.passengers[0]!.state).not.toBe('boarding');
  });
});

describe('two copters parked at someone waiting', () => {
  const cave = (w: World) => caveByNumber(w.level, 1);
  const setUp = (xs: [number, number], id = 0) => {
    const w = world(undefined, 2); run(w, 1); w.passengers.splice(1);
    Object.assign(w.passengers[0]!, { id, state: 'waiting', x: waitX(w, 1) });
    w.copters.forEach((c, i) => Object.assign(c, padCentre(cave(w), H), { x: xs[i], ground: true, vx: 0, vy: 0 }));
    run(w, seconds(T.park.holdTime) + 1);
    return w.passengers[0]!;
  };
  it('the nearer takes them, whichever docks first', () => {
    expect(setUp([140, 300])).toMatchObject({ state: 'boarding', copter: 1 });
    expect(setUp([300, 140])).toMatchObject({ state: 'boarding', copter: 0 });
  });
  it('an exact tie (both parked at takeoff) favours neither pilot', () => {
    const x = waitX(world(), 1), a = setUp([x - 200, x - 200], 0).copter, b = setUp([x - 200, x - 200], 1).copter;
    expect(new Set([a, b])).toEqual(new Set([0, 1]));
  });
});
