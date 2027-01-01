import { describe, expect, it } from 'vitest';
import { hostSystems } from '../src/core/game';
import { pressGear } from '../src/core/gearKey';
import { testLevel, type Level, type Spider } from '../src/core/level';
import { spiderAt, spiderBox, spiderRound, spidersNow } from '../src/core/spider';
import { newWorld, stepWorld, type World } from '../src/core/world';
import { decode, snapshotOf } from '../src/net/protocol';
import { levelFromTiled, type TiledMap } from '../src/level/tiled';
import { spiderProblems } from '../src/level/validate';
import { LEVELS } from '../src/level/levels';
import { ACTOR_LAYERS, spiderClip } from '../src/app/worldLook';
import { flightRows, FLIGHT_ROWS } from '../src/app/results';
import { minimap } from '../src/app/minimap';
import { input, seconds, T } from './helpers';
import { pair } from './pair';

const ROOF = { x: 0, y: 0, w: 2000, h: 100 };
const SP: Spider = { x: 1000, top: 100, high: 104, low: 500, speed: 60, phase: 0 };
const level = (over: Partial<Level> = {}) => testLevel({ solids: [ROOF, { x: 0, y: 900, w: 2000, h: 100 }], spiders: [SP], ...over });
const NONE = { since: 0, time: 0, from: 0 };
const travel = (SP.low - SP.high) / SP.speed, rest = T.spider.rest, round = 2 * (rest + travel);
const world = (lv = level(), gear = {}) => newWorld(lv, ['a'], T, [gear]);
const step = (w: World, n = 1, inp = input()) => { const seen: string[] = []; for (let i = 0; i < n; i++) { stepWorld(w, { 0: inp }, hostSystems([0])); seen.push(...w.events.map(e => e.type)); } return seen; };
/** Puts the copter where the spider's body will be next tick. */
const under = (w: World, dx = 0) => { const p = spidersNow(w)[0]!, q = spiderAt(SP, w.spiders![0]!, w.t + T.dt, T); Object.assign(w.copters[0]!, { x: p.x + dx, y: q.y + T.spider.h / 2, vx: 0, vy: 0, ground: false, hurt: 0 }); };

describe('a spider\'s round (a pure function of time)', () => {
  it('rests at the top, slides down eased, rests at the bottom, climbs back: one round, again and again', () => {
    expect(spiderRound(SP, rest / 2, T)).toEqual({ y: SP.high, dir: 0 });
    expect(spiderRound(SP, rest + travel / 2, T).y).toBeCloseTo((SP.high + SP.low) / 2); expect(spiderRound(SP, rest + travel / 2, T).dir).toBe(1);
    expect(spiderRound(SP, 1.5 * rest + travel, T)).toEqual({ y: SP.low, dir: 0 });
    expect(spiderRound(SP, 2 * rest + 1.5 * travel, T).y).toBeCloseTo((SP.high + SP.low) / 2); expect(spiderRound(SP, 2 * rest + 1.5 * travel, T).dir).toBe(-1);
    expect(spiderRound(SP, 7 + round, T).y).toBeCloseTo(spiderRound(SP, 7, T).y);
  });
  it('eases at the ends: slow leaving the top, fastest midway, never faster than pi/2 its average', () => {
    const v = (t: number) => (spiderRound(SP, t + 0.01, T).y - spiderRound(SP, t, T).y) / 0.01;
    expect(v(rest + 0.05)).toBeLessThan(SP.speed / 4);
    expect(v(rest + travel / 2)).toBeCloseTo(SP.speed * Math.PI / 2, 0);
  });
  it('the phase starts it further on in its round', () => expect(spiderRound({ ...SP, phase: 3 }, 0, T).y).toBe(spiderRound(SP, 3, T).y));
});

describe('sent up (stone or horn)', () => {
  const hitAt = rest + travel; // at the bottom
  const st = { since: hitAt, time: T.ptero.knockedOut, from: SP.low };
  it('climbs its thread at its climbing pace from where it was hit, no jump; it cannot shove meanwhile', () => {
    expect(spiderAt(SP, st, hitAt, T)).toMatchObject({ y: SP.low, up: true });
    expect(spiderAt(SP, st, hitAt + 1, T).y).toBeCloseTo(SP.low - T.spider.climb);
    expect(spiderAt(SP, st, hitAt + 5.9, T)).toMatchObject({ y: SP.top + 4, up: true }); // waits under the rock
  });
  it('after the time it comes down at the same pace until it meets its round, then follows it again', () => {
    const top = { since: rest / 2, time: 6, from: SP.high }, end = top.since + top.time; // hit resting at the top: back while its round is low
    expect(spiderAt(SP, top, end + 0.5, T)).toMatchObject({ y: SP.top + 4 + T.spider.climb * 0.5, up: false, dir: 1 });
    expect(spiderAt(SP, st, end + 30, T).y).toBe(spiderRound(SP, end + 30, T).y);
  });
  it('never jumps, whenever it is hit', () => {
    for (let at = 0; at < round; at += 0.37) {
      const s = { since: at, time: 6, from: spiderRound(SP, at, T).y };
      let most = 0, y = spiderAt(SP, s, at, T).y; // one check a hit: tens of thousands of them are slow
      for (let t = at; t < at + 20; t += T.dt) { const next = spiderAt(SP, s, t + T.dt, T).y; most = Math.max(most, Math.abs(next - y)); y = next; }
      expect(most, `hit at ${at}`).toBeLessThan(T.spider.climb * T.dt + SP.speed * 2 * T.dt);
    }
  });
});

describe('touching one', () => {
  it('shoves the copter sideways away from it, with the pterodactyl\'s stamina cost and event, once', () => {
    for (const side of [1, -1]) {
      const w = world(); w.t = rest + travel / 2; under(w, side * 20);
      const seen = step(w);
      expect(seen).toContain('pteroHit');
      expect(w.events.find(e => e.type === 'pteroHit')).toMatchObject({ dir: side });
      expect(Math.sign(w.copters[0]!.vx)).toBe(side);
      expect(w.copters[0]!.stamina).toBeLessThanOrEqual(T.stamina.max - T.ptero.stamina);
      expect(step(w, 10)).not.toContain('pteroHit');
    }
  });
  it('the thread is harmless: right beside it above the body, nothing happens', () => {
    const w = world(); w.t = rest + travel + rest / 2; // resting at the bottom, body from 500 down
    Object.assign(w.copters[0]!, { x: SP.x, y: 300, vx: 0, vy: 0, ground: false });
    expect(step(w)).not.toContain('pteroHit');
  });
  it('its box: a bit wider than the art\'s body (inner legs), narrower than its whole leg spread', () => {
    expect(T.spider.w).toBeGreaterThan(46); expect(T.spider.w).toBeLessThan(117 * 0.6);
    expect(spiderBox(1000, 200, T)).toEqual({ x: 1000 - T.spider.w / 2, y: 200, w: T.spider.w, h: T.spider.h });
  });
  it('sent up, it shoves no one', () => {
    const w = world(); w.t = rest + travel / 2; w.spiders![0] = { since: w.t, time: 6, from: spiderRound(SP, w.t, T).y }; under(w);
    expect(step(w)).not.toContain('pteroHit');
  });
});

describe('stone and horn', () => {
  it('a stone falling on it sends it up for the pterodactyl\'s knock-out time, with its event', () => {
    const w = world(level({ stone: { x: 1600, y: 900 } })); w.t = rest + travel + 0.1;
    Object.assign(w.stone!, { x: SP.x, y: SP.low + 20, vx: 0, vy: 50, resting: false, heldBy: null });
    expect(step(w, 3)).toContain('pteroKnockedOut');
    expect(w.spiders![0]).toMatchObject({ time: T.ptero.knockedOut });
    expect(spidersNow(w)[0]!.up).toBe(true);
  });
  it('the horn sends all up; it is worth pressing with a spider about, not with all already up', () => {
    const two = level({ spiders: [SP, { ...SP, x: 400, phase: 2 }] }), w = world(two, { horn: 1 });
    Object.assign(w.copters[0]!, { x: 1500, y: 600, ground: false });
    step(w, 1, input({ useGear: true }));
    expect(spidersNow(w).every(p => p.up)).toBe(true);
    const wait = w.copters[0]!.wait; w.copters[0]!.wait = 0; pressGear(w, w.copters[0]!); // all up: not spent
    expect(w.copters[0]!.wait).toBe(0); expect(wait).toBeGreaterThan(0);
  });
  it('back on its round its state is cleared', () => {
    const w = world(); w.spiders![0] = { since: 0, time: 1, from: SP.high }; step(w, seconds(4));
    expect(w.spiders![0]).toEqual(NONE);
  });
});

describe('sharing with a guest', () => {
  const snapOf = (w: World) => snapshotOf(w, 0, 0, []);
  it('a level without spiders sends what it always did: no spiders field', () => {
    for (const lv of LEVELS.filter(l => !l.spiders?.length)) expect('spiders' in snapOf(newWorld(lv, ['a'], T))).toBe(false);
  });
  it('a level with spiders sends their knock-outs; nonsense or too many is refused', () => {
    const s = snapOf(world());
    expect(s.spiders).toEqual([NONE]);
    expect(decode({ t: 'snap', s })).not.toBeNull();
    expect(decode({ t: 'snap', s: { ...s, spiders: [{ since: 0, time: -1, from: 0 }] } })).toBeNull();
    expect(decode({ t: 'snap', s: { ...s, spiders: Array(9).fill(NONE) } })).toBeNull();
  });
  it('the guest sees a spider sent up by the host, and is shoved by one it touches', () => {
    const { host, guest, run } = pair([level()]); run(2);
    host.world.spiders![0] = { since: host.world.t, time: 6, from: SP.high }; run(seconds(0.5));
    expect(spidersNow(guest.world)[0]!.up).toBe(true);
    host.world.spiders![0] = { ...NONE }; run(seconds(0.5));
    while (spiderRound(SP, guest.world.t, T).y !== SP.low || spiderRound(SP, guest.world.t + 0.8, T).y !== SP.low) run(1); // resting at the bottom
    const own = guest.world.copters.find(c => c.id === 1)!;
    Object.assign(own, { x: SP.x + 10, y: SP.low + T.spider.h / 2, vx: 0, vy: 0, ground: false, hurt: 0 });
    run(seconds(1));
    expect(own.stamina).toBeLessThan(T.stamina.max);
  });
});

describe('spiders in a map', () => {
  const map = (o: object): TiledMap => ({
    width: 20, height: 10, tilewidth: 100, tileheight: 100, properties: [{ name: 'fares', type: 'string', value: '1-2' }], layers: [
      { type: 'objectgroup', name: 'things', objects: [{ id: 1, name: 'start', x: 100, y: 800, width: 0, height: 0, point: true }, { id: 2, name: 'spider', x: 1000, y: 100, width: 0, height: 0, point: true, ...o }] },
    ],
  } as unknown as TiledMap);
  const props = (p: Record<string, number>) => ({ properties: Object.entries(p).map(([name, value]) => ({ name, type: 'float', value })) });
  it('a "spider" point: the rock it hangs from, its slide, speed and phase', () => {
    expect(levelFromTiled(map(props({ high: 104, low: 500, speed: 60, phase: 2 })), 'm').spiders).toEqual([{ ...SP, phase: 2 }]);
    expect(levelFromTiled(map(props({ high: 104, low: 500, speed: 60 })), 'm').spiders![0]!.phase).toBe(0);
    expect(() => levelFromTiled(map(props({ high: 104, speed: 60 })), 'm')).toThrow(/low/);
  });
  it('none: no spiders field', () => expect('spiders' in levelFromTiled(map({ name: 'torch' }), 'm')).toBe(false));
});

describe('where a spider may hang (validator)', () => {
  const problems = (s: Partial<Spider>, over: Partial<Level> = {}) => spiderProblems(level({ spiders: [{ ...SP, ...s }], ...over }), T);
  it('a good one passes', () => expect(problems({})).toEqual([]));
  it('it hangs from rock', () => expect(problems({ top: 150, high: 154 }).join()).toMatch(/hangs from no rock/));
  it('its slide stays out of rock', () => expect(problems({}, { solids: [ROOF, { x: 0, y: 900, w: 2000, h: 100 }, { x: 980, y: 450, w: 100, h: 40 }] }).join()).toMatch(/runs into rock/));
  it('it keeps the pterodactyl\'s margin from a parked copter and from anyone waiting', () => {
    expect(problems({ x: 300, low: 760 }).join()).toMatch(/parked on pad 1/);
  });
  it('it leaves a moment to pass at every height a copter can cross it, rider and rotor in the copter\'s box', () => {
    expect(problems({ high: 400, low: 440, speed: 20 }).join()).toMatch(/no moment to pass/); // it bobs about one height
  });
  it('it is not too fast to see coming', () => expect(problems({ speed: 200 }).join()).toMatch(/too fast to see/));
  it('at most eight on a level', () => expect(spiderProblems(level({ spiders: Array(9).fill(SP) }), T).join()).toMatch(/9 spiders/));
});

describe('Glow Cave\'s spiders', () => {
  const cave = LEVELS.find(l => l.name === 'Glow Cave')!;
  it('two, out of step, at different speeds, slow enough to read in the dark', () => {
    const [a, b] = cave.spiders!;
    expect(cave.spiders).toHaveLength(2);
    expect(a!.speed).not.toBe(b!.speed); expect(a!.phase).not.toBe(b!.phase);
    for (const s of cave.spiders!) expect(s.speed * Math.PI / 2).toBeLessThan(120);
  });
});

describe('how a spider looks', () => {
  it('down while sliding down, rest while hanging still, up while climbing, startled just after a touch, dizzy while sent up', () => {
    expect(spiderClip({ dir: 1, up: false }, -1, 0.32)).toBe('down');
    expect(spiderClip({ dir: 0, up: false }, -1, 0.32)).toBe('rest');
    expect(spiderClip({ dir: 0, up: false }, 0.1, 0.32)).toBe('startled');
    expect(spiderClip({ dir: 0, up: true }, -1, 0.32)).toBe('dizzy');
    expect(spiderClip({ dir: -1, up: false }, -1, 0.32)).toBe('up');
    expect(spiderClip({ dir: -1, up: false }, 0.1, 0.32)).toBe('startled');
    expect(spiderClip({ dir: 1, up: false }, 0.4, 0.32)).toBe('down');
    expect(spiderClip({ dir: -1, up: true }, 0.1, 0.32)).toBe('dizzy');
  });
  it('drawn with the actors, in front of the copters (it shoves them), behind the pterodactyl', () => {
    expect(ACTOR_LAYERS.indexOf('spiders')).toBeGreaterThan(ACTOR_LAYERS.indexOf('copters'));
    expect(ACTOR_LAYERS.indexOf('spiders')).toBeLessThan(ACTOR_LAYERS.indexOf('ptero'));
  });
  it('the results name its touches: spider hits on a level with spiders, the usual words elsewhere', () => {
    const label = (lv: Pick<Level, 'ptero' | 'spiders'>) => flightRows(lv).find(r => r[1] === 'pteroHits')![0];
    expect(label(level())).toBe('Spider hits');
    expect(label({ ptero: { points: [], speed: 1 }, spiders: [SP] })).toBe('Ptero+spider hits');
    expect(flightRows(testLevel())).toBe(FLIGHT_ROWS);
  });
  it('on the map like the pterodactyl, in the caves only where light has been, not while sent up', () => {
    const w = world(), marks = (seen?: (x: number, y: number) => boolean) => minimap(w, 0, { x: 0, y: 0, w: 960, h: 540 }, 200, 100, false, seen).markers.filter(m => m.kind === 'spider');
    expect(marks()).toHaveLength(1);
    expect(marks(() => false)).toHaveLength(0);
    expect(marks((x, y) => x === SP.x && y > SP.top)).toHaveLength(1);
    w.spiders![0] = { since: 0, time: 6, from: SP.high };
    expect(marks()).toHaveLength(0);
  });
});
