import { blockers, sweep } from './collide';
import type { Events } from './events';
import { boxAt, clamp, contains, type Point, type Rect } from './geom';
import type { Level, Wind } from './level';
import type { Tuning } from './tuning';

/**
 * What a pilot does this tick: pedal (up), lean, unwind (down: back-pedal, pulled down faster), and the stone key
 * (`drop`: pick up, drop or throw) and the key that uses a workshop upgrade (`useGear`); both true only on the tick the
 * key went down.
 */
export interface PilotInput { up: boolean; left: boolean; right: boolean; down: boolean; drop: boolean; useGear: boolean }
export const IDLE: PilotInput = { up: false, left: false, right: false, down: false, drop: false, useGear: false };

export interface Copter {
  id: number;
  pilot: string;
  x: number; y: number; vx: number; vy: number;
  /** Lean in degrees, positive leans right. */
  ang: number;
  stamina: number;
  ground: boolean;
  /** Seconds until respawn after a crash; 0 while alive. */
  dead: number;
  /** Seconds of protection left after a respawn or a hit. */
  hurt: number;
  crashes: number;
  /** Extra weight as a share of the empty copter, set by whoever loads it (passenger, stone). */
  load: number;
  /** Weather weight on it (rain soaked up, ice on the rotor) as a share of the empty copter: weather.ts. */
  soak: number;
  /** When the last lightning strike this copter was in the sky for came down, so each hits or misses once (weather.ts). */
  struck: number;
  /** 1 while the pilot unwinds (back-pedals) in the air, for the looks: slow rotor, crank turning backwards. */
  unwind: number;
  /** Bumpers left this level; each takes one crash. */
  plates: number;
  /** Fruit in the pouch. */
  pouch: number;
  /** Seconds until the gear key works again (Tuning.active). */
  wait: number;
  /** In a race (race.ts): how many gates it has passed, and its time at the last one (0 until then). */
  passed: number;
  finish: number;
}

export function newCopter(id: number, pilot: string, at: Point, T: Tuning): Copter {
  return { id, pilot, x: at.x, y: at.y, vx: 0, vy: 0, ang: 0, stamina: T.stamina.max, ground: false, dead: 0, hurt: 0, crashes: 0, load: 0, soak: 0, struck: 0, unwind: 0, plates: T.plates, pouch: T.pouch, wait: 0, passed: 0, finish: 0 };
}

export const isAlive = (c: Copter) => c.dead <= 0;

/** Is what this copter's gear key uses at work now, and is it this? */
export const using = (c: Pick<Copter, 'wait'>, T: Tuning, id: NonNullable<Tuning['active']>['id']) =>
  T.active?.id === id && c.wait > T.active.wait - T.active.time;

/** What eating a fruit does. Shared, so a guest can apply it to its own copter. */
export const eat = (c: Copter, T: Tuning) => { c.stamina = Math.min(T.stamina.max, c.stamina + T.tree.fruitRefill); };

/** Too fast into rock: a bumper takes it if there is one left, else the copter crashes. True if it crashed. */
function crash(c: Copter, T: Tuning, ev: Events): boolean {
  if (c.plates > 0) { c.plates--; return false; }
  c.dead = T.respawnTime; c.crashes++; c.vx = c.vy = 0; c.ground = false;
  ev.push({ type: 'crash', copter: c.id });
  return true;
}

/** Resting refills up to restTo, and never takes from a fuller bar. */
const rest = (c: Copter, T: Tuning, by: number) => { if (c.stamina < T.stamina.restTo) c.stamina = Math.min(T.stamina.restTo, c.stamina + by); };

/** Where a crashed copter comes back, and the least stamina it comes back with (it keeps more if it had more). */
export type Home = Point & { stamina: number };
function respawn(c: Copter, home: Home, T: Tuning) {
  Object.assign(c, { x: home.x, y: home.y, vx: 0, vy: 0, ang: 0, stamina: Math.max(c.stamina, home.stamina), ground: false, dead: 0, soak: 0, hurt: T.invulnerableTime });
}

/**
 * On an edge (user, 2026-12-24: no standing on a skid tip): +1 or -1 if the copter's skids touch rock top only to one side of
 * its middle, the side it slides off to; 0 if its middle is within the ground it touches (adjoining rocks, a gap between two
 * skid ends, a post under the middle), it touches none, or rock beside it on the gap side leaves nowhere to slide.
 * Worked out from the position alone, so every machine agrees.
 */
export function tipping(c: Point, rocks: readonly Rect[], T: Tuning): -1 | 0 | 1 {
  const bottom = c.y + T.copter.h / 2, x0 = c.x - T.copter.w / 2, x1 = c.x + T.copter.w / 2;
  let lo = Infinity, hi = -Infinity;
  for (const r of rocks) if (Math.abs(r.y - bottom) < 0.5 && r.x < x1 && r.x + r.w > x0) { lo = Math.min(lo, Math.max(r.x, x0)); hi = Math.max(hi, Math.min(r.x + r.w, x1)); }
  if (lo > hi || (c.x >= lo && c.x <= hi)) return 0;
  const side = c.x > hi ? 1 : -1, edge = side > 0 ? x1 : x0;
  return rocks.some(r => r.x <= edge + 0.5 && r.x + r.w >= edge - 0.5 && r.y < bottom - 0.5 && r.y + r.h > bottom - 1) ? 0 : side;
}

/** Share of the copter's height under water, 0..1. */
export function submerged(c: Copter, water: readonly Rect[], T: Tuning): number {
  const bottom = c.y + T.copter.h / 2, top = c.y - T.copter.h / 2;
  let f = 0;
  // only a pool the copter is in: the air under a raised pool is not underwater
  for (const w of water) if (c.x >= w.x && c.x < w.x + w.w && top < w.y + w.h) f = Math.max(f, clamp((bottom - w.y) / T.copter.h, 0, 1));
  return f;
}

/**
 * One tick of flight (after Airwolf): steering leans the copter, pedalling pushes along the lean,
 * letting go levels it out. Lands on a soft, upright touch; crashes on a fast hit.
 * `water`, `wind`: the level's water and wind as they are now (water.ts waterNow, weather.ts windNow); `home`: default the level's start, rested.
 */
export function stepCopter(c: Copter, inp: PilotInput, level: Level, T: Tuning, ev: Events, water: readonly Rect[] = level.water, wind: readonly Wind[] = level.wind, home: Home = { ...level.start, stamina: T.stamina.restTo }): void {
  const dt = T.dt;
  c.wait = Math.max(0, c.wait - dt);
  if (!isAlive(c)) {
    c.dead -= dt;
    if (c.dead <= 0) respawn(c, home, T);
    return;
  }
  if (c.pouch > 0 && c.stamina <= T.snackAt) { c.pouch--; eat(c, T); ev.push({ type: 'snack', copter: c.id }); }
  const steer = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), rocks = blockers(level);
  const parked = c.ground && !inp.up, tip = tipping(c, rocks, T);
  // A parked copter sits on its skids: it does not lean until it takes off. One on an edge leans toward the gap.
  const aim = parked ? 0 : tip && !steer ? tip * T.edge.tilt : steer * T.maxTilt, turn = (steer && !parked ? T.tiltRate : T.levelRate) * dt;
  c.ang += clamp(aim - c.ang, -turn, turn);
  const rad = c.ang * Math.PI / 180;
  const lift = T.lift * (using(c, T, 'turbo') ? T.turboLift : 1) * (c.stamina > 0 ? 1 : T.stamina.exhaustedLift) / (1 + c.load + c.soak);

  // Down unwinds: back-pedalling pulls the copter down harder than a free fall, for no stamina
  const unwind = inp.down && !inp.up && !c.ground;
  c.unwind = unwind ? 1 : 0;
  let ax = (inp.up ? lift * Math.sin(rad) : 0) + tip * T.edge.push, ay = T.gravity * (unwind ? 1 + T.unwind : 1), drag = 1;
  if (parked) { ax = 0; c.vx *= T.groundFriction; }
  if (inp.up) { ay -= lift * Math.cos(rad); c.stamina = Math.max(0, c.stamina - T.stamina.tire * dt); }
  else if (c.ground) rest(c, T, T.stamina.rest * dt);

  // Wind pushes only a copter in the air, so one resting on a pad stays parked.
  if (!c.ground) for (const w of wind) if (contains(w.area, c)) { ax += w.ax * T.windPush; ay += w.ay; }
  const f = submerged(c, water, T);
  if (f > 0) {
    ay -= T.gravity * T.water.buoyancy * f; drag += T.water.drag * f;
    if (!inp.up) rest(c, T, T.stamina.rest * T.stamina.floatRest * dt);
  }
  c.vx += (ax - c.vx * T.dragX * drag) * dt;
  c.vy += (ay - c.vy * T.dragY * drag) * dt;
  if (unwind) c.vy = Math.min(c.vy, T.gravity / T.dragY); // no faster than the free-fall terminal speed

  const box = boxAt(c, T.copter.w, T.copter.h);
  if (sweep(box, 'x', c.vx * dt, rocks, T.maxSubstep)) {
    if (Math.abs(c.vx) > T.wallCrashSpeed) {
      if (crash(c, T, ev)) return;
      ev.push({ type: 'hardLanding', copter: c.id });
    }
    c.vx *= -T.bounce;
  }
  const wasGround = c.ground;
  c.ground = false;
  if (sweep(box, 'y', c.vy * dt, rocks, T.maxSubstep)) {
    const v = c.vy;
    if (Math.abs(v) > T.crashSpeed && crash(c, T, ev)) return;
    if (v > 0 && v <= T.softLanding && tipping({ x: box.x + T.copter.w / 2, y: box.y + T.copter.h / 2 }, rocks, T)) c.vy = 0; // on a skid tip: slides off, not landed
    else if (v > 0 && v <= T.softLanding && Math.abs(c.ang) <= T.landTilt) {
      c.vy = 0; c.ground = true;
      if (!wasGround) {
        ev.push({ type: 'landed', copter: c.id });
        if (v <= T.perfectLanding.speed && Math.abs(c.ang) <= T.perfectLanding.tilt) ev.push({ type: 'perfectLanding', copter: c.id });
      }
    } else {
      c.vy = -v * T.bounce;
      if (v > T.softLanding) { c.stamina = Math.max(0, c.stamina - T.hardLandingStamina); ev.push({ type: 'hardLanding', copter: c.id }); }
    }
  }
  c.x = box.x + T.copter.w / 2; c.y = box.y + T.copter.h / 2;
  c.hurt = Math.max(0, c.hurt - dt);
}
