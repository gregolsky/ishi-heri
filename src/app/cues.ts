import { isAlive, type Copter } from '../core/copter';
import type { GameEvent } from '../core/events';
import { clamp, type Point } from '../core/geom';
import { pteroAt } from '../core/ptero';
import { spidersNow } from '../core/spider';
import { tuningOf, type Purse } from '../core/upgrades';
import { inWater, riseEnd, rumbling, waterNow } from '../core/water';
import { strikeNear, weatherAt } from '../core/weather';
import type { Passenger, World } from '../core/world';
import { BACKGROUND, takesOf } from './background';
import type { View } from './camera';
import { castOf, LOOK, moodOf } from './look';
import type { Action, Screen, Step } from './menu';
import type { LOOPS, Sound } from './soundData';
import type { ShopStep } from './workshop';
import { speak, type Saying } from './voices';
import { dinoSpot, gliding, pteroKind } from './worldLook';

/**
 * What the game sounds like: which sound, where and when. Pure; sound.ts plays it. Most comes from the game's events. The
 * rest (take-off, rock, water, calls, thunder) is read here from how the world changed, on the host and on a guest alike:
 * a new event in core would be a new message on the network, which an older build refuses.
 */

/** `at`: where in the world (missing: everywhere); `delay`: seconds from now. */
export interface Cue { sound: Sound; at?: Point; gain?: number; rate?: number; delay?: number }
export type LoopName = keyof typeof LOOPS;
export interface LoopNow { level: number; rate: number; pan: number }

/** What each event plays; null: nothing, or something `listen` picks. */
export const OF_EVENT: Record<GameEvent['type'], Sound | null> = {
  crash: 'crash', hardLanding: 'land-hard', landed: 'land-soft', perfectLanding: 'land-perfect',
  boarded: 'boarded', delivered: 'delivered', passengerLost: null /* the crash */, passengerKnocked: null /* a voice */, passengerRescued: null /* boarded */, passengerDrowned: 'drown', passengerFell: 'land-hard',
  pteroHit: 'ptero-hit', pteroKnockedOut: 'ptero-hit', stoneGrabbed: 'stone-grab', stoneDropped: null /* a throw */, stoneSunk: 'stone-sunk',
  fruitFell: 'tree-shake', fruitEaten: 'eat', fruitKept: null, snack: 'eat', gearUsed: null, zapped: null /* the thunder */, basketCaught: 'shop-buy', levelClear: 'level-clear', levelFailed: 'level-fail',
};

/** From the middle of the picture, in half pictures: how far to the side, and how far at all (1: at its edge). */
function off(at: Point, view: View): { dx: number; r: number } {
  const dx = (at.x - view.x - view.w / 2) / (view.w / 2), dy = (at.y - view.y - view.h / 2) / (view.h / 2);
  return { dx, r: Math.max(Math.abs(dx), Math.abs(dy)) };
}

/** How loud and on which side something at `at` is: full in the middle of the picture, quieter off it, silent a picture and a half away. */
export function hear(at: Point | undefined, view: View): { gain: number; pan: number } {
  if (!at) return { gain: 1, pan: 0 };
  const { dx, r } = off(at, view);
  return { gain: r <= 1 ? 1 - 0.3 * r : Math.max(0, 0.6 * (1 - (r - 1) / 2)), pan: clamp(dx, -1, 1) * 0.6 };
}

/** Speeds (px/s) that make a thud or a splash; seconds in the air before a touch-down is a landing (a new copter drops the last pixel to its pad). */
const BUMP = LOOK.bounceSpeed, SPLASH = 60, AIRBORNE = 0.4;
/** Seconds between: a swimmer's calls and strokes, a waiting passenger's sighs, turns of the crank, wing beats, cries, snores. */
const EVERY = { help: 3.5, stroke: 0.7, sigh: 12, crank: 0.55, flap: 0.8, cry: 10, snore: 4 };
/** How near (px) a pterodactyl cries at a copter. */
const NEAR = 380;
/** Spiders, in half pictures: full up to `full`, silent from `gone`, so heard before their eyes come into the picture. At most `most` at once; `flee`: how much faster the legs of one sent up. */
const CRAWL = { full: 0.3, gone: 1.8, most: 2, flee: 1.6 };

/** The background waits so long (s) after any other sound, and after one of its own, but not for those that go on all the time. */
const HUSH = 2, STEADY: readonly Sound[] = ['pedal', 'ptero-flap', 'dino-snore'];

interface Flight { vx: number; vy: number; stamina: number; ground: boolean; dead: number; wet: boolean; air: number; flew: number; pedal: number; crank: number }
interface Person { state: Passenger['state']; mood: string; next: number; stroke: number }

const between = (a: number, b: number) => (a < 0) !== (b < 0) && b !== 0;
const pos = (p: Point): Point => ({ x: p.x, y: p.y });

export class Ears {
  private w: World | null = null;
  private flights = new Map<number, Flight>();
  private people = new Map<number, Person>();
  private stone = { resting: true, gone: 0 };
  private fruit: Point | null = null;
  private struck = -1;
  private done = false;
  private wing = 0; private cry = 0; private snore = 0;
  private place: World['level'] | null = null; private waits: number[] = []; private hush = 0; private last = new Map<Sound, Sound>();

  constructor(private rnd: () => number = Math.random) {}

  /** The sounds of the `dt` seconds just played, given their events. Call it only once per tick or batch of ticks. */
  listen(w: World, events: readonly GameEvent[], dt: number): Cue[] {
    if (w !== this.w) { this.flights.clear(); this.people.clear(); this.stone = { resting: true, gone: 0 }; this.fruit = null; this.struck = -1; this.done = false; this.w = w; }
    if (dt <= 0) return []; // a snapshot may have moved the world already; its events come with the next tick
    const cues: Cue[] = [], bumped = this.fly(w, events, dt, cues);
    for (const e of events) this.event(w, e, bumped, cues);
    this.walk(w, dt, cues);
    this.things(w, events, dt, cues);
    return cues;
  }

  /** Take-off, rock, water and the crank; returns the copters that hit rock, and how fast. */
  private fly(w: World, events: readonly GameEvent[], dt: number, cues: Cue[]) {
    const bumped = new Map<number, number>(), water = waterNow(w.level, w.t), T = w.T;
    for (const c of w.copters) {
      const was = this.flights.get(c.id), wet = inWater({ x: c.x, y: c.y + T.copter.h * 0.4 }, water), at = pos(c);
      const n: Flight = { vx: c.vx, vy: c.vy, stamina: c.stamina, ground: c.ground, dead: c.dead, wet, air: c.ground || !isAlive(c) ? 0 : (was?.air ?? 0) + dt, flew: was?.air ?? 0, pedal: Math.max(0, (was?.pedal ?? 0) - dt), crank: (was?.crank ?? 0) - dt };
      this.flights.set(c.id, n);
      if (!was || !isAlive(c) || was.dead > 0) continue;
      // pedalling is not sent over the network, but its cost shows (falling ash burns only while pedalling, so it adds to it)
      if (was.stamina - c.stamina > 0.3 * tuningOf(w, c.id).stamina.tire * dt || (c.stamina === 0 && !c.ground && !c.unwind)) n.pedal = 0.12; // over the gaps between snapshots
      if (n.pedal > 0 && n.crank <= 0) { n.crank = EVERY.crank; cues.push({ sound: 'pedal', at }); }
      if (was.ground && !c.ground && c.vy < 0) cues.push({ sound: 'take-off', at });
      if (wet && !was.wet && was.vy > SPLASH) cues.push({ sound: 'splash', at, gain: clamp(was.vy / 300, 0.3, 1) });
      if (events.some(e => e.type === 'pteroHit' && e.copter === c.id)) continue; // that turned it round, not rock
      const least = BUMP + T.lift * Math.max(0, dt - T.dt); // after a slow frame it may have turned by itself
      const side = between(was.vx, c.vx) && Math.abs(was.vx) > least, up = !c.ground && between(was.vy, c.vy) && Math.abs(was.vy) > least;
      if (side || up) bumped.set(c.id, Math.max(side ? Math.abs(was.vx) : 0, up ? Math.abs(was.vy) : 0));
      const thud = events.some(e => e.type === 'hardLanding' && e.copter === c.id) && !side && was.vy > 0;
      if ((side || up) && !thud) cues.push({ sound: 'bump-rock', at, gain: clamp(bumped.get(c.id)! / 300, 0.3, 1) }); else bumped.delete(c.id);
    }
    return bumped;
  }

  private event(w: World, e: GameEvent, bumped: Map<number, number>, cues: Cue[]) {
    const c = 'copter' in e ? w.copters.find(k => k.id === e.copter) : undefined, p = 'passenger' in e ? w.passengers.find(k => k.id === e.passenger) : undefined;
    const thing = e.type === 'fruitFell' ? w.fruit : e.type === 'stoneSunk' || e.type === 'pteroKnockedOut' ? w.stone : e.type === 'passengerFell' ? e : null, from = c ?? p ?? thing, at = from ? pos(from) : undefined;
    const say = (sound: Sound, more: Partial<Cue> = {}) => cues.push({ sound, ...(at ? { at } : {}), ...more });
    const voice = (who: Passenger | undefined, saying: Saying, delay = 0) => { if (who) cues.push({ ...speak(castOf(who), saying), at: pos(who), delay }); };
    const sound = OF_EVENT[e.type];
    switch (e.type) {
      case 'hardLanding':
        if (!bumped.has(e.copter)) say('land-hard');
        voice(w.passengers.find(q => q.state === 'riding' && q.copter === e.copter), 'angry', 0.25);
        return;
      case 'passengerKnocked': voice(p, 'knocked'); return;
      case 'landed': case 'perfectLanding': if ((this.flights.get(e.copter)?.flew ?? 0) >= AIRBORNE) say(sound!); return;
      case 'stoneDropped': if (w.stone?.vx) say('stone-throw'); return;
      case 'pteroKnockedOut': say('stone-hit'); break;
      case 'fruitFell': say('fruit-fall', { delay: 0.15 }); break;
      case 'delivered': if (e.pay.total > 0) say('pay-nugget', { delay: 0.5 }); break;
      case 'boarded': if (p?.weight === 'heavy') voice(p, 'heavy', 0.3); break;
      case 'levelClear': case 'levelFailed': cues.push({ sound: sound! }); return; // everywhere
    }
    if (sound) say(sound);
  }

  /** The passengers: calls, sighs, thanks and swimming. */
  private walk(w: World, dt: number, cues: Cue[]) {
    const fare = w.T.fare, seen = new Set<number>();
    for (const p of w.passengers) {
      const was = this.people.get(p.id), mood = moodOf(p, fare), at = pos(p);
      const n: Person = { state: p.state, mood, next: (was?.next ?? 0) - dt, stroke: (was?.stroke ?? 0) - dt };
      const say = (sound: Sound) => cues.push({ sound, at }), voice = (saying: Saying, delay = 0) => cues.push({ ...speak(castOf(p), saying), at, delay }), swims = p.state === 'swimming' || p.state === 'drowning';
      seen.add(p.id); this.people.set(p.id, n);
      if (p.state === 'waiting' && (was ? was.state === 'emerging' : p.value > fare.start - fare.decayPerSecond)) voice('call-taxi');
      if (p.state === 'waiting' && mood === 'impatient' && (was?.mood !== 'impatient' ? !!was : n.next <= 0)) { n.next = EVERY.sigh; voice('impatient'); }
      if (swims) {
        if (was && was.state !== 'swimming' && was.state !== 'drowning') { say('splash'); n.next = 0; }
        if (n.next <= 0) { n.next = EVERY.help; voice('call-help', 0.3); }
        if (p.vx !== 0 && n.stroke <= 0) { n.stroke = EVERY.stroke; say('swim'); }
      }
      if (was && was.state !== p.state) {
        if (p.state === 'stunned') voice('angry', 0.3);
        if (p.state === 'floating') say('tree-shake'); // the leaf unfolds
        if (p.state === 'thanking' && p.value >= fare.start / 2) voice('happy');
      }
    }
    for (const id of this.people.keys()) if (!seen.has(id)) this.people.delete(id);
  }

  /** The stone, the fruit, the sky, the animals, and the end of a race. */
  private things(w: World, events: readonly GameEvent[], dt: number, cues: Cue[]) {
    const s = w.stone, near = (at: Point) => Math.min(...w.copters.filter(isAlive).map(c => Math.hypot(c.x - at.x, c.y - at.y)));
    if (s) { if (s.resting && !this.stone.resting && this.stone.gone <= 0 && s.gone <= 0) cues.push({ sound: 'stone-hit', at: pos(s) }); this.stone = { resting: s.resting, gone: s.gone }; }
    if (this.fruit && !w.fruit && !events.some(e => e.type === 'fruitEaten' || e.type === 'fruitKept')) cues.push({ sound: 'splash', at: this.fruit, gain: 0.4 });
    this.fruit = w.fruit && pos(w.fruit);
    const bolt = strikeNear(w.level, w.T, w.t);
    if (bolt && bolt.left <= 0 && bolt.at > this.struck) { this.struck = bolt.at; cues.push({ sound: 'thunder', at: { x: bolt.x, y: bolt.ground } }); }
    this.wing -= dt; this.cry -= dt; this.snore -= dt;
    if (w.ptero && w.ptero.out <= 0 && w.level.ptero) {
      const at = pos(pteroAt(w.level.ptero, w.t, w.T));
      if (this.wing <= 0 && !gliding(pteroKind(w.level.name), w.t)) { this.wing = EVERY.flap; cues.push({ sound: 'ptero-flap', at }); } // silent while it glides
      if (this.cry <= 0 && near(at) < NEAR) { this.cry = EVERY.cry; cues.push({ sound: 'ptero-cry', at }); }
    }
    if (this.snore <= 0 && !w.level.race) { this.snore = EVERY.snore; for (const v of w.level.wind) { const d = dinoSpot(w.level, v); if (d) cues.push({ sound: 'dino-snore', at: pos(d) }); } }
    if (w.level.race && w.done && !this.done) cues.push({ sound: 'level-clear' });
    this.done = w.done;
  }

  /** The bats of the roosts that just woke (`woken`: where). */
  bats(w: World, view: View, woken: readonly Point[]): Cue[] {
    const gain = woken.length && this.loops(w, view)['spider-crawl'] ? 0.4 : 1; // a crawling spider is a warning: the bats must not cover it
    return woken.map(at => ({ sound: 'bat-screech', at: pos(at), gain }));
  }

  /** The biome's background (background.ts), one sound at a time. `others`: this tick's cues; it keeps out of their way, and out of a swimmer's calls and the weather's. */
  background(w: World, view: View, others: readonly Cue[], dt: number): Cue[] {
    if (w.level !== this.place) { this.place = w.level; this.waits = BACKGROUND[w.level.biome].map(b => b.every[0] + this.rnd() * (b.every[1] - b.every[0])); this.hush = 0; }
    this.hush = others.some(c => !STEADY.includes(c.sound)) ? HUSH : this.hush - dt;
    this.waits = this.waits.map(s => s - dt);
    if (this.hush > 0 || weatherAt(w.level, w.T, w.t)?.amount || w.passengers.some(p => p.state === 'swimming' || p.state === 'drowning')) return [];
    const i = this.waits.findIndex(s => s <= 0), b = BACKGROUND[w.level.biome][i];
    if (!b) return [];
    this.waits[i] = b.every[0] + this.rnd() * (b.every[1] - b.every[0]);
    if (b.not === 'wind' && this.loops(w, view)['dino-wind']) return [];
    const x0 = view.x - view.w / 2, x1 = view.x + view.w * 1.5, y0 = view.y - view.h / 2, y1 = view.y + view.h * 1.5;
    const spots = b.place === 'pool' ? waterNow(w.level, w.t).filter(p => p.x < x1 && p.x + p.w > x0 && p.y > y0 && p.y < y1) : [{ x: view.x, y: view.y + view.h / 2, w: view.w }];
    const p = spots[Math.floor(this.rnd() * spots.length)];
    if (!p) return [];
    const from = Math.max(p.x, x0), to = Math.min(p.x + p.w, x1), takes = takesOf(b.sound).filter(s => s !== this.last.get(b.sound)), sound = takes[Math.floor(this.rnd() * takes.length)]!;
    this.last.set(b.sound, sound); this.hush = HUSH;
    return [{ sound, at: { x: from + this.rnd() * (to - from), y: p.y }, gain: b.level }];
  }

  /** The loops that should be running now, how loud, how fast and on which side; those left out should not. */
  loops(w: World, view: View): Partial<Record<LoopName, LoopNow>> {
    const out: Partial<Record<LoopName, LoopNow>> = {}, add = (name: LoopName, level: number, pan = 0, rate = 1) => { if (level > 0.01) out[name] = { level: Math.min(1, level), rate, pan }; };
    // one rotor for all: as loud as the loudest, so two pilots side by side are not twice as loud
    const rotors = w.copters.filter(isAlive).map(c => { const h = hear(c, view), r = this.rotor(c, w.T.stamina.max); return { ...r, level: r.level * h.gain, pan: h.pan }; });
    const sum = rotors.reduce((a, r) => a + r.level, 0), mean = (of: (r: (typeof rotors)[number]) => number) => rotors.reduce((a, r) => a + of(r) * r.level, 0) / sum;
    if (sum > 0) add('rotor-loop', Math.max(...rotors.map(r => r.level)), mean(r => r.pan), mean(r => r.rate));
    for (const v of w.level.wind) { // from the nearest point of the wind to the middle of the picture
      const a = v.area, h = hear({ x: clamp(view.x + view.w / 2, a.x, a.x + a.w), y: clamp(view.y + view.h / 2, a.y, a.y + a.h) }, view);
      if (h.gain > (out['dino-wind']?.level ?? 0)) add('dino-wind', h.gain, h.pan);
    }
    // the nearest moving spiders are one patter: as loud as the louder, and between them, nearer to it
    const legs = spidersNow(w).filter(p => p.dir !== 0).map(p => { const { dx, r } = off({ x: p.x, y: p.y + w.T.spider.h / 2 }, view); return { level: clamp((CRAWL.gone - r) / (CRAWL.gone - CRAWL.full), 0, 1), pan: clamp(dx, -1, 1) * 0.6, up: p.up }; })
      .filter(l => l.level > 0).sort((a, b) => b.level - a.level).slice(0, CRAWL.most), weight = legs.reduce((a, l) => a + l.level ** 2, 0);
    if (legs.length) add('spider-crawl', legs[0]!.level, legs.reduce((a, l) => a + l.pan * l.level ** 2, 0) / weight, legs.some(l => l.up) ? CRAWL.flee : 1);
    const now = weatherAt(w.level, w.T, w.t), k = now?.amount ?? 0;
    if (now?.kind === 'storm') { add('rain', 0.6 * k); add('dino-wind', Math.max(out['dino-wind']?.level ?? 0, 0.6 * k)); }
    if (now?.kind === 'downpour') add('rain', k);
    if (now?.kind === 'sandstorm') add('sandstorm', k);
    if (now?.kind === 'blizzard') add('blizzard', k);
    add('embers', Math.max(now?.kind === 'ash' ? k : 0, w.level.biome === 'volcano' ? 0.35 : 0));
    const rising = w.level.water.some(b => b.rise && w.t >= b.rise.delay && w.t < riseEnd(b));
    add('water-rise', rumbling(w.level, w.t).length ? 1 : rising ? 0.5 : 0);
    return out;
  }

  /** The rotor follows the pilot: idling on the ground, turning in the air, working when they pedal, slow when they unwind or are spent. */
  private rotor(c: Copter, max: number): { level: number; rate: number } {
    const spent = c.stamina < LOOK.pantingShare * max ? 0.85 : 1;
    if ((this.flights.get(c.id)?.pedal ?? 0) > 0) return { level: 1, rate: 1.1 * spent };
    return c.ground ? { level: 0.2, rate: 0.6 } : c.unwind ? { level: 0.45, rate: 0.7 } : { level: 0.6, rate: 0.85 * spent };
  }
}

/** The sound of a step in the title menu, or null when nothing happened. */
export function menuSound(was: Screen, next: Step, a: Action): Sound | null {
  const now = next.screen;
  if ('error' in now && now.error && now !== was) return 'shop-denied';
  if (typeof a === 'object' && 'learnt' in a || next.effect?.t === 'sound' || next.effect?.t === 'copter') return null; // heard by themselves
  if (was.s === 'pair' && now.s === 'pair' && !next.effect) return was.at.join() !== now.at.join() ? 'menu-move' : JSON.stringify(was) !== JSON.stringify(now) ? 'menu-confirm' : null;
  if (now.s === was.s && !next.effect) return 'cursor' in now && 'cursor' in was && now.cursor !== was.cursor ? 'menu-move' : null;
  return a === 'back' || (typeof a === 'object' && 'by' in a && a.by === 'Escape') ? 'menu-move' : 'menu-confirm';
}

/** The sound of a step in the workshop. */
export function shopSound(was: Purse, next: ShopStep): Sound {
  if (next.purse.nuggets !== was.nuggets) return next.purse.nuggets < was.nuggets ? 'shop-buy' : 'shop-sell';
  return next.leave || next.purse !== was ? 'menu-confirm' : next.shop.note ? 'shop-denied' : 'menu-move';
}
