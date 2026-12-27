import { describe, expect, it } from 'vitest';
import { Ears } from '../src/app/cues';
import { failedLines } from '../src/app/failed';
import { hudBoxes } from '../src/app/debugRender';
import { ghostAt, ghostPixels, Ghosts } from '../src/app/ghost';
import { bubbleOf, passengerPose } from '../src/app/look';
import { minimap } from '../src/app/minimap';
import { textWidth } from '../src/app/pixelFont';
import { levelLines } from '../src/app/results';
import type { GameEvent } from '../src/core/events';
import { hostSystems } from '../src/core/game';
import { overlaps } from '../src/core/geom';
import { isFailed, tally } from '../src/core/goal';
import { testLevel, type Level } from '../src/core/level';
import { bodyOf, copterReach } from '../src/core/overboard';
import { apart, pairSystems } from '../src/core/pair';
import { doorX, waitX } from '../src/core/passengers';
import { averageWait, newStats, pilotStats, rating } from '../src/core/stats';
import { newWorld, stepWorld, type Passenger, type World } from '../src/core/world';
import { decode, snapshotOf } from '../src/net/protocol';
import { LEVELS } from '../src/level/levels';
import { H, seconds, T } from './helpers';
import { pair } from './pair';

/** Cave 1 on a ledge at 600 (300..700), the floor at 900, a second ledge at 600 from 760 on. */
const cliff = (n = 1, over: Partial<Level> = {}) => testLevel({
  solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 400, h: 40 }],
  caves: [{ n: 1, x: 320, w: 360, floor: 600 }, { n: 2, x: 1560, w: 360, floor: 900 }], start: { x: 1400, y: 849 },
  fares: Array.from({ length: n }, () => ({ from: 1, to: 2, weight: 'normal' as const })), beats: Array.from({ length: n }, () => 0.1), ...over });
const run = (w: World, s: number, each = () => {}) => { const seen: GameEvent[] = []; for (let i = 0; i < seconds(s); i++) { stepWorld(w, {}, hostSystems(w.copters.map(c => c.id))); seen.push(...w.events); each(); } return seen; };
const world = (lv = cliff(), pilots = 1) => { const w = newWorld(lv, Array.from({ length: pilots }, () => 'hero-b'), T); run(w, T.dt); return w; };
const shove = (p: Passenger, dir: 1 | -1) => Object.assign(p, { state: 'knocked', vx: dir * T.overboard.knockVx, vy: -T.overboard.knockVy });
const types = (es: GameEvent[]) => es.map(e => e.type);

describe('knocked off onto ground', () => {
  it('lower than their own pad: dead on impact, at that spot, for good', () => {
    const w = world(), p = w.passengers[0]!;
    shove(p, 1);
    const seen = run(w, 1.2, () => { for (const q of w.passengers) expect(q.state).toBe('knocked'); });
    expect(seen.filter(e => e.type === 'passengerFell')).toEqual([{ type: 'passengerFell', passenger: p.id, weight: p.weight, x: p.x, y: 900 }]);
    expect(p.x).toBeGreaterThan(700);
    expect([w.passengers, w.stats.fell, w.stats.drowned]).toEqual([[], 1, 0]);
  });
  it('the copter that knocks them does it too, and nothing is left on the display', () => {
    const w = world(), c = w.copters[0]!, view = { x: 0, y: 0, w: 960, h: 540 };
    Object.assign(c, { x: waitX(w, 1) - 46, y: 600 - H / 2 - 10, vx: 0, vy: 30, ground: false });
    expect(types(run(w, 1.5))).toEqual(expect.arrayContaining(['passengerKnocked', 'passengerFell']));
    expect(w.passengers.some(p => bubbleOf(p, w))).toBe(false);
    expect(minimap(w, 0, view, 100, 100).markers.map(m => m.kind)).not.toContain('waiting');
  });
  it('back on their own ledge: stunned, a walk, and waiting again', () => {
    const w = world(), p = w.passengers[0]!, home = p.x;
    shove(p, -1);
    const states = new Set<string>(); expect(types(run(w, 6, () => states.add(p.state)))).not.toContain('passengerFell');
    expect([...states]).toEqual(['knocked', 'stunned', 'walkingBack', 'waiting']);
    expect([p.x, p.y]).toEqual([home, 600]);
  });
  it('at the same height, but across a gap or behind a rock: no way back, so dead', () => {
    const far = { x: 720, y: 600, w: 300, h: 40 }, w = world(cliff(1, { solids: [...cliff().solids, far] }));
    shove(w.passengers[0]!, 1); expect(types(run(w, 1))).toContain('passengerFell');
    const v = world(cliff(1, { solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 800, h: 40 }, { x: 690, y: 590, w: 10, h: 10 }] }));
    Object.assign(v.passengers[0]!, { state: 'knocked', x: 720, y: 590, vx: 0, vy: 0 }); expect(types(run(v, 1))).toContain('passengerFell');
  });
  it('a ledge of two rocks side by side is one ledge', () => {
    const w = world(cliff(1, { solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 300, y: 600, w: 390, h: 40 }, { x: 690, y: 600, w: 300, h: 40 }] }));
    shove(w.passengers[0]!, 1); run(w, 1); expect(w.passengers[0]!.state).toBe('stunned');
  });
  it('the bottom of the level is ground', () => {
    const w = world(cliff(1, { solids: [cliff().solids[1]!, { x: 1500, y: 900, w: 500, h: 100 }] })), p = w.passengers[0]!;
    shove(p, 1); expect(types(run(w, 2))).toContain('passengerFell'); expect(p.y).toBe(w.level.height);
  });
  it('water is as before: they swim', () => {
    const w = world(cliff(1, { water: [{ x: 700, y: 800, w: 400, h: 100 }] }));
    shove(w.passengers[0]!, 1); expect(types(run(w, 1.2))).not.toContain('passengerFell'); expect(w.passengers[0]!.state).toBe('swimming');
  });
});

describe('the fallen are lost like the drowned', () => {
  it('the 85 % rule: one may be spared of 7, the second ends the level 2.5 s later', () => {
    const w = world(cliff(7)); shove(w.passengers[0]!, 1); run(w, 1.2);
    expect([tally(w), w.failing]).toEqual([{ total: 7, need: 6, spare: 0 }, 0]);
    run(w, 5, () => { const p = w.passengers.find(q => q.state === 'waiting'); if (p && w.stats.fell < 2) shove(p, 1); });
    expect(w.stats.fell).toBe(2); expect(w.failing).toBeGreaterThan(0);
    expect(types(run(w, T.failShow))).toContain('levelFailed'); expect(isFailed(w)).toBe(true);
  });
  it('stones and the average wait count them', () => {
    const s = Object.assign(newStats(), { fell: 1, waited: 30 }), full = T.fare.start / T.fare.nugget;
    Object.assign(pilotStats(s, 0), { delivered: 2, nuggets: Math.ceil(2 * full * T.rating[1]) });
    expect([averageWait(s), rating(s, T)]).toEqual([10, 2]);
  });
  it('the level is not cleared before the ghost is gone', () => {
    const w = world(cliff(7)); w.nextFare = 7; pilotStats(w.stats, 0).delivered = w.delivered = 6;
    shove(w.passengers[0]!, 1); run(w, 0.3);
    let fell = 0, clear = 0; run(w, 4, () => { if (w.events.some(e => e.type === 'passengerFell')) fell = w.t; if (w.events.some(e => e.type === 'levelClear')) clear = w.t; });
    expect(clear - fell).toBeCloseTo(T.overboard.ghost, 1); expect(isFailed(w)).toBe(false);
  });
  it('the screens name it, and the numbers add up', () => {
    const s = Object.assign(newStats(), { knocked: 5, fell: 1, rescued: 2, drowned: 1 }); pilotStats(s, 0).delivered = 9;
    expect(levelLines(s, 12).slice(1)).toEqual(['Pushed off 5 · Fell 1 · Fell in water 3 · Rescued 2 · Drowned 1', '3 passengers lost: 1 fell, 1 drowned, 1 flooded in']);
    for (const l of levelLines(Object.assign(newStats(), { knocked: 99, fell: 22, rescued: 99, drowned: 22 }), 88)) expect(textWidth(l, 2)).toBeLessThan(860);
    const w = world(cliff(7)); w.stats.fell = 2; expect(failedLines(w)[1]).toBe('2 fell.');
    w.stats.drowned = 1; expect(failedLines(w)[1]).toBe('2 fell, 1 drowned.');
  });
  it('a thud where they landed', () => {
    const w = world(), ears = new Ears(); ears.listen(w, [], T.dt);
    expect(ears.listen(w, [{ type: 'passengerFell', passenger: 7, weight: 'light', x: 710, y: 900 }], T.dt)).toEqual([{ sound: 'land-hard', at: { x: 710, y: 900 } }]);
  });
});

describe('online', () => {
  it('the guest loses them at the same moment, and hears where', () => {
    const p = pair([cliff(4)]); p.run(6);
    shove(p.host.world.passengers[0]!, 1);
    const heard: GameEvent[] = []; for (let i = 0; i < seconds(1.5); i++) { p.run(1); heard.push(...p.guest.world.events); }
    expect(heard.filter(e => e.type === 'passengerFell')).toEqual([expect.objectContaining({ weight: 'normal', y: 900 })]);
    expect(p.guest.world.stats.fell).toBe(1); expect(tally(p.guest.world)).toEqual(tally(p.host.world));
  });
  it('a malformed fall or a count left out is refused, and the version before this one is told so', () => {
    const w = world(), snap = (e: object, stats: object = {}) => { const s = snapshotOf(w, 0, 0, []); return decode({ t: 'snap', s: { ...s, stats: { ...s.stats, ...stats }, events: [{ type: 'passengerFell', passenger: 0, weight: 'light', x: 1, y: 1, ...e }] } }); };
    expect(snap({})).not.toBeNull();
    for (const bad of [{ weight: 'huge' }, { x: 'a' }, { y: 1e9 }, { passenger: null }]) expect(snap(bad), JSON.stringify(bad)).toBeNull();
    expect(snap({}, { fell: undefined })).toBeNull();
    expect(decode({ t: 'hello', v: 2, pilot: 'hero-b', gear: {} })).toEqual({ t: 'otherVersion' });
  });
});

describe('in every level', () => {
  const each = LEVELS.map(l => [l.name, l] as const);
  const onRock = (lv: Level, x: number, y: number) => lv.solids.some(s => s.y === y && x >= s.x && x <= s.x + s.w);
  it.each(each)('%s: nobody on foot is ever over nothing, wherever on the pad they are knocked, or on the way home from a crash', (_, lv) => {
    const FEET: Passenger['state'][] = ['emerging', 'waiting', 'boarding', 'stunned', 'walkingBack', 'walking', 'leaving', 'thanking', 'entering'];
    for (const cave of lv.caves) for (const dir of [1, -1] as const) for (const at of ['spot', 'door', 'edge', 'crash'] as const) {
      const dry: Level = { ...lv, fares: [{ from: cave.n, to: cave.n === 1 ? 2 : 1, weight: 'normal' }], ptero: null }, w = newWorld(dry, ['a'], T);
      w.copters[0]!.x = -9999; run(w, T.dt);
      const p = w.passengers[0]!; w.copters = [];
      if (at === 'crash') Object.assign(p, { state: 'walking', back: T.fare.respawnDelay });
      else shove(Object.assign(p, { x: at === 'spot' ? waitX(w, cave.n) : at === 'door' ? doorX(cave) : cave.x + 1 }), dir);
      run(w, 8, () => { for (const q of w.passengers) if (FEET.includes(q.state)) { const pose = passengerPose(q, w); expect(onRock(lv, pose.x, pose.y), `cave ${cave.n} ${at} ${dir}: ${q.state} at ${pose.x},${pose.y}`).toBe(true); } });
    }
  });
  it.each(each)('%s: no copter starts touching whoever waits: alone, online, or two on one computer', (_, lv) => {
    for (const [start, pilots, systems] of [[lv, 1, hostSystems([0])], [lv, 2, hostSystems([0, 1])], [apart(lv, T), 2, pairSystems(lv)]] as const) {
      const w = newWorld(start, Array.from({ length: pilots }, () => 'hero-b'), T);
      for (let i = 0; i < seconds(1); i++) { stepWorld(w, {}, systems); expect(types(w.events)).not.toContain('passengerKnocked'); }
      if (start !== lv) for (const c of w.copters) for (const p of w.passengers) expect(p.state === 'waiting' && overlaps(copterReach(c, T), bodyOf(p, T)), `pilot ${c.id + 1}`).toBe(false);
    }
  });
});

describe('a ghost whose fall ended out of the picture', () => {
  const view = { x: 400, y: 300, w: 960, h: 540 }, BODY = { half: 40, tall: 90 };
  /** Where the ghost of a fall that ended at (x, y) is drawn, frame by frame, as the camera shows `look(s)`. */
  const film = (x: number, y: number, look: (s: number) => { x: number; y: number; w: number; h: number; z?: number } = () => view) => {
    const w = world(), g = new Ghosts(), out: { x: number; y: number }[] = [];
    g.update(w, [{ type: 'passengerFell', passenger: 0, weight: 'light', x, y }], 0);
    for (let s = 0; s < T.overboard.ghost - 0.01; s += T.dt) { const [at] = g.shown(look(s)); out.push({ x: at!.x, y: at!.y }); g.update(w, [], T.dt); }
    return out;
  };
  const whole = (p: { x: number; y: number }, v = view) => p.x - BODY.half >= v.x && p.x + BODY.half <= v.x + v.w && p.y - BODY.tall >= v.y && p.y <= v.y + v.h;
  it('in the picture it is where they fell, near its edges too', () => {
    for (const [x, y] of [[900, 600], [401, 839], [1359, 310]] as const) expect(film(x, y)[0]).toEqual({ x, y });
  });
  it('below, above or beside it, the ghost comes in at the nearest edge, whole for all its time, and off the display', () => {
    const w = world(), at = (x: number, y: number) => { const f = film(x, y); for (const p of f) { expect(whole(p), `${x},${y}: ${p.x},${p.y}`).toBe(true); for (const b of hudBoxes(w, 0)) expect(overlaps({ x: p.x - view.x - BODY.half, y: p.y - view.y - BODY.tall, w: 2 * BODY.half, h: BODY.tall }, b)).toBe(false); } return f[0]!; };
    expect(at(900, 1700)).toMatchObject({ x: 900 }); expect(at(900, 1700).y).toBeGreaterThan(820);
    expect(at(900, 100).x).toBe(900);
    expect(at(100, 750)).toMatchObject({ y: 750 }); expect(at(100, 750).x).toBeLessThan(460);
    expect(at(1900, 750).x).toBeGreaterThan(1300); expect(at(1900, 1700).x).toBe(at(1900, 750).x);
  });
  it('a moving camera makes no jump: it stays at the edge, and at the spot itself once that comes into the picture', () => {
    const f = film(900, 1200, s => ({ ...view, y: 300 + 400 * s })), off = (i: number) => f[i]!.y - (300 + 400 * i * T.dt);
    expect(Math.abs(off(30) - off(0) + 30)).toBeLessThan(2); // still at the edge half a second on: only its own rise shows
    for (let i = 1; i < f.length; i++) expect(Math.abs(f[i]!.y - f[i - 1]!.y)).toBeLessThanOrEqual(400 * T.dt + 3);
    expect(f.at(-1)).toEqual(film(900, 1200, () => ({ ...view, y: 900 })).at(-1));
    const still = film(900, 600); expect(film(900, 600, s => ({ ...view, y: 300 - 900 * s }))).toEqual(still); // it was seen to happen: the place stays
  });
  it('in the smaller picture of two pilots too', () => {
    const v = { x: -300, y: 0, w: 1920, h: 1080, z: 0.5 };
    for (const [x, y] of [[700, 1700], [900, -50]] as const) for (const p of film(x, y, () => v)) expect(whole(p, v)).toBe(true);
  });
});

describe('the ghost', () => {
  it('rises in whole pixels, sways, fades and is gone when its time is up', () => {
    const at = Array.from({ length: 60 }, (_, i) => ghostAt(i / 30, 2)!);
    for (const [i, g] of at.entries()) { expect(Number.isInteger(g.dx) && Number.isInteger(g.dy)).toBe(true); if (i) { expect(g.dy).toBeLessThanOrEqual(at[i - 1]!.dy); expect(g.alpha).toBeLessThanOrEqual(at[i - 1]!.alpha); } }
    expect(at[0]).toMatchObject({ dx: 0, dy: -0, alpha: 1 }); expect(at[59]!.dy).toBeLessThan(-100); expect(at[59]!.alpha).toBeLessThan(0.05);
    expect(new Set(at.map(g => Math.sign(g.dx))).size).toBe(3);
    expect([ghostAt(2, 2), ghostAt(-1, 2)]).toEqual([null, null]);
  });
  it('keeps the light and dark of the face, pale blue and see-through, and narrows to a wisp', () => {
    const w = 20, h = 40, src = new Uint8ClampedArray(w * h * 4).fill(255); // all white, with one black eye
    src.set([0, 0, 0, 255], (5 * w + 10) * 4);
    const g = ghostPixels(src, w, h, 0), at = (x: number, y: number) => [...g.px.subarray(((y + 6) * g.w + x + 6) * 4, ((y + 6) * g.w + x + 6) * 4 + 4)];
    const wide = (y: number) => { let n = 0; for (let x = -6; x < w + 6; x++) if (at(x, y)[2]! > 140 && at(x, y)[3]! > 0) n++; return n; };
    expect(at(10, 5)[0]).toBeLessThan(at(3, 5)[0]! - 100);
    expect(at(3, 5)[2]).toBeGreaterThan(at(3, 5)[0]!); expect(at(3, 5)[3]).toBeLessThan(255);
    expect(wide(5)).toBe(w); expect(wide(30)).toBeLessThan(w * 0.7); expect(wide(39)).toBeLessThanOrEqual(3);
  });
});
