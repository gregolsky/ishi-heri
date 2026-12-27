import { TUNING } from '../core/tuning';
import type { Copter } from '../core/copter';
import type { GameEvent } from '../core/events';
import { payment } from '../core/fare';
import { caveByNumber, type Weight } from '../core/level';
import { doorX, standX, waitX, WALK_IN } from '../core/passengers';
import type { Passenger, World } from '../core/world';
import type { BubbleKind } from './bubble';
import type { Badge, Glyph } from './glyphs';
import { toRoman } from './roman';
import type { Pt } from './sprites';

/** What the art shows, worked out from the game state. Pure: no drawing, no sprites, no clock. */

/** bonk: a bump, crash or hard landing; scared: too fast; cheer: a delivery; heart: one that earned the perfect tip; panting: nearly out of stamina. */
export type Reaction = 'bonk' | 'scared' | 'cheer' | 'heart' | 'panting';
/** The symbol in the pilot's cloud for each reaction. */
export const REACTION_GLYPH: Record<Reaction, Glyph> = { bonk: 'embarrassed', scared: 'bang', cheer: 'note', heart: 'heart', panting: 'panting' };
/** Lasting states (as opposed to events): their cloud shows only for a moment. */
const LASTING: readonly Reaction[] = ['scared', 'panting'];

export const LOOK = {
  /** Facing follows even a small lean; travel sets it only when the copter is level in flight. */
  faceLean: 2, faceSpeed: 60,
  /** 9 turn frames at 60 ms. */
  turnTime: 0.54,
  /** Rotor speed in blade frames a second (8 frames = half a turn); the blur shows from blurAt up. */
  idleSpin: 7, fullSpin: 60, blurAt: 50, spinDown: 40,
  /** Unwinding (Down): the rotor slows to plain blade frames. */
  unwindSpin: 20,
  /** Wings: one beat pattern frame every beatFrame s; climbing / descending past these vertical speeds (px/s). */
  beatFrame: 0.05, climbVy: 60, descendVy: 60,
  /** An event reaction holds this long, flipping with the seated pose every `blink` s. */
  hold: 0.8, blink: 0.12,
  /** Scared above this share of the wall-crash speed; panting below this share of full stamina. */
  scaredShare: 0.8, pantingShare: 0.25,
  /** A wall bounce: travel reverses from above this speed in one look step. */
  bounceSpeed: 60,
  /** The drawn lean: the physics lean scaled to at most this many degrees, in steps (the v4 pitch frames: ±12 by 3). */
  drawnTiltMax: 13, tiltStep: 3,
};
/**
 * The pilot's cloud: a symbol stays at least `min` s (no flicker as reactions change quickly); a lasting state (panting,
 * too fast) shows for `lasting` s from its start and then the pilot keeps calm, until it has been over for `rest` s.
 */
export const THOUGHT = { min: 0.6, lasting: 1.6, rest: 3 };

/** Wing angles of one beat (compose-v4.cjs): 2 frames climbing, 3 hovering, 4 descending. */
export const FLAP = { climb: [60, -40], hover: [60, 20, -40], descend: [60, 20, -20, 20] };
export const flapPattern = (c: Copter): number[] =>
  c.vy < -LOOK.climbVy ? FLAP.climb : c.vy > LOOK.descendVy ? FLAP.descend : FLAP.hover;

/** The 9 turn views, yaw 0 (the side view, "p0") to 180. */
export const TURN_VIEWS = ['p0', 'y22p5', 'y45', 'y67p5', 'y90', 'y112p5', 'y135', 'y157p5', 'y180'];
/** The pitch view for a lean: nose down (+) when leaning the way it faces. */
export function pitchView(ang: number, facing: 1 | -1, maxTilt: number): string {
  const p = drawnTilt(ang, maxTilt) * facing || 0;
  return p ? `p${p > 0 ? '+' : ''}${p}` : 'p0';
}
/** The art angle nearest to a wanted one. */
export const nearest = (angs: readonly number[], a: number) => angs.reduce((m, v) => (Math.abs(v - a) < Math.abs(m - a) ? v : m));

/**
 * Copter layers back to front. A pedalling pilot in layers (pedal.cjs) is split around the crank: far leg and body
 * behind it, near leg in front; the tub front still covers both.
 */
export function copterLayers(splitPedal: boolean): string[] {
  return splitPedal
    ? ['body', 'wingB', 'riders', 'pedal-far', 'pedal-body', 'crank', 'pedal-near', 'front', 'wingF', 'tail', 'rotor']
    : ['body', 'wingB', 'crank', 'riders', 'front', 'wingF', 'tail', 'rotor'];
}

export type RiderMode = 'side' | 'front' | 'mirror' | 'none';
/**
 * Which sprite a rider shows in a view, and mirrored or not: side views show the pilot's reaction, else pedalling
 * (if that art exists), else seated; front views (yaw 45-135) the standing front sprite; yaw 157.5/180 the mirrored profile.
 */
export function riderAnim(mode: RiderMode, who: 'pilot' | 'rear', pilot: string, hasPedal: boolean): { anim: string; flip: boolean } | null {
  if (mode === 'none') return null;
  if (mode === 'front') return { anim: 'front', flip: false };
  if (mode === 'mirror') return { anim: 'seated', flip: true };
  if (who === 'rear') return { anim: 'seated', flip: false };
  return { anim: pilot === 'seated' && hasPedal ? 'pedal' : pilot, flip: false };
}

/** Degrees to draw a copter leaning `ang` (physics, up to ±maxTilt): scaled down to ±drawnTiltMax, snapped to tiltStep. */
export function drawnTilt(ang: number, maxTilt: number): number {
  const t = Math.max(-1, Math.min(1, ang / maxTilt)) * LOOK.drawnTiltMax;
  return Math.round(t / LOOK.tiltStep) * LOOK.tiltStep || 0; // || 0: no -0
}

export interface CopterLook {
  facing: 1 | -1;
  /** Seconds into a turn; at turnTime or more it is not turning. */
  turnT: number;
  spin: number;
  /** Rotor and wing phases, in frames and in beats. */
  rotor: number;
  flap: number;
  reaction: Reaction | null;
  reactT: number;
  /** Seconds left on an event reaction; 0 while the reaction (if any) is a lasting condition. */
  held: number;
  vx: number;
  /** The pilot's cloud: its symbol and how long it has shown; how long the lasting state has run and been over (THOUGHT). */
  thought: Glyph | null;
  thoughtT: number;
  onFor: number;
  quiet: number;
}

export const newLook = (): CopterLook =>
  ({ facing: 1, turnT: LOOK.turnTime, spin: LOOK.idleSpin, rotor: 0, flap: 0, reaction: null, reactT: 0, held: 0, vx: 0, thought: null, thoughtT: 0, onFor: 0, quiet: THOUGHT.rest });

/** The way a copter wants to face: where the pilot leans, else where it travels, else unchanged. */
export function facingOf(c: Copter, now: 1 | -1): 1 | -1 {
  if (Math.abs(c.ang) > LOOK.faceLean) return c.ang > 0 ? 1 : -1;
  // A grounded copter can skid or bounce without turning its whole body around.
  if (!c.ground && c.ang === 0 && Math.abs(c.vx) > LOOK.faceSpeed) return c.vx > 0 ? 1 : -1;
  return now;
}

/** The reaction one tick's events cause for this copter's pilot, bonk first. */
export function eventReaction(events: readonly GameEvent[], id: number): Reaction | null {
  const mine = (e: GameEvent) => 'copter' in e && e.copter === id;
  if (events.some(e => mine(e) && (e.type === 'crash' || e.type === 'hardLanding' || e.type === 'pteroHit'))) return 'bonk';
  const done = events.find(e => mine(e) && e.type === 'delivered');
  if (done?.type === 'delivered' && done.pay.tip > 0) return 'heart';
  if (done || events.some(e => e.type === 'levelClear')) return 'cheer';
  return null;
}

/** A lasting reaction: too fast to stop, or out of breath. */
export function stateReaction(c: Copter, wallCrashSpeed: number, maxStamina: number): Reaction | null {
  if (Math.hypot(c.vx, c.vy) > LOOK.scaredShare * wallCrashSpeed) return 'scared';
  if (c.stamina < LOOK.pantingShare * maxStamina) return 'panting';
  return null;
}

const bounced = (was: number, c: Copter) => !c.ground && Math.sign(was) === -Math.sign(c.vx) && Math.abs(was) > LOOK.bounceSpeed;

export function stepLook(l: CopterLook, c: Copter, events: readonly GameEvent[], dt: number, T: { wallCrashSpeed: number; stamina: { max: number } }): CopterLook {
  const n = { ...l, vx: c.vx };
  const face = facingOf(c, l.facing);
  if (face !== l.facing) { n.facing = face; n.turnT = 0; } else n.turnT = Math.min(LOOK.turnTime, l.turnT + dt);

  n.spin = c.ground ? Math.max(LOOK.idleSpin, l.spin - LOOK.spinDown * dt) : c.unwind ? LOOK.unwindSpin : LOOK.fullSpin;
  n.rotor = (l.rotor + n.spin * dt) % 24; // 24: a common multiple of the 8 blade and 3 blur frames
  // unwinding back-pedals: the crank and the legs turn backwards
  n.flap = c.ground ? 0 : (l.flap + (c.unwind ? -1 : 1) * dt / (flapPattern(c).length * LOOK.beatFrame) + 1) % 1;

  const hit = eventReaction(events, c.id) ?? (bounced(l.vx, c) ? 'bonk' : null);
  if (hit) Object.assign(n, { reaction: hit, reactT: 0, held: LOOK.hold });
  else if (l.held > 0) { n.held = Math.max(0, l.held - dt); n.reactT = l.reactT + dt; }
  if (!hit && n.held <= 0) {
    const r = stateReaction(c, T.wallCrashSpeed, T.stamina.max);
    n.reactT = r === l.reaction && l.held <= 0 ? l.reactT + dt : 0;
    n.reaction = r;
  }
  return stepThought(n, l, dt);
}

/** The pilot's cloud after a look step (THOUGHT): events for their hold (a new one at once), a lasting state for a moment, nothing else shorter than `min`. */
function stepThought(n: CopterLook, l: CopterLook, dt: number): CopterLook {
  const lasting = n.held <= 0 && n.reaction !== null && LASTING.includes(n.reaction);
  if (lasting) { n.onFor = l.quiet >= THOUGHT.rest ? 0 : l.onFor + dt; n.quiet = 0; } else { n.onFor = l.onFor + dt; n.quiet = l.quiet + dt; }
  const want = !n.reaction ? null : !lasting ? REACTION_GLYPH[n.reaction] : n.onFor < THOUGHT.lasting ? REACTION_GLYPH[n.reaction] : null;
  const fresh = n.held > 0 && n.reactT === 0; // a new bump or delivery speaks up at once
  if (want !== l.thought && (fresh || !(l.thought && l.thoughtT < THOUGHT.min))) { n.thought = want; n.thoughtT = 0; } else n.thoughtT = l.thoughtT + dt;
  return n;
}

export interface CopterPose {
  /** The art view: a pitch ('p-12'..'p+12') or, while turning, a yaw ('y22p5'..'y180'; turn views are drawn unflipped). */
  view: string;
  turning: boolean;
  flip: boolean;
  blur: boolean;
  /** Frame numbers: main rotor (or blur), tail rotor (or blur), crank step (0-7, one turn per wing beat). */
  rotor: number;
  tail: number;
  crank: number;
  /** Wanted wing angle (the renderer takes the nearest the view has). */
  wing: number;
  /** Pilot anim: a reaction (or its variant, PILOT_VARIANTS), or 'seated' on the off beats. */
  pilot: string;
  /** The symbol in the pilot's cloud (THOUGHT). */
  glyph: Glyph | null;
}

/** Reactions drawn in more than one take, used in turn for variety: cheer, seated, cheer2, seated, cheer, ... */
export const PILOT_VARIANTS: Partial<Record<Reaction, string[]>> = { cheer: ['cheer', 'cheer2'], heart: ['cheer', 'cheer2'] };
/** The pilot's anim on this beat of a reaction: the reaction's takes in turn, with 'seated' on the off beats. */
export function pilotBeat(r: Reaction | null, reactT: number): string {
  const k = Math.floor(reactT / LOOK.blink);
  if (!r || k % 2) return 'seated';
  const takes = PILOT_VARIANTS[r] ?? [r];
  return takes[(k / 2) % takes.length]!;
}

/** The order the 4 blur phases show in: half a turn, back a quarter, half a turn (no steady direction). */
const BLUR_ORDER = [0, 2, 1, 3] as const;
export function poseOf(l: CopterLook, c: Copter, maxTilt: number): CopterPose {
  const turning = l.turnT < LOOK.turnTime, n = TURN_VIEWS.length;
  const k = Math.min(n - 1, Math.floor(l.turnT / LOOK.turnTime * n));
  const blur = l.spin >= LOOK.blurAt, pat = flapPattern(c);
  return {
    // yaw 0 faces right, 180 faces left
    view: turning ? TURN_VIEWS[l.facing === -1 ? k : n - 1 - k]! : pitchView(c.ang, l.facing, maxTilt),
    turning,
    flip: !turning && l.facing === -1,
    blur,
    // a new blur phase every tick, scrambled: in order, the faint blade read as turning slowly (a wagon wheel); held, as frozen
    rotor: blur ? BLUR_ORDER[Math.floor(l.rotor) % 4]! : Math.floor(l.rotor),
    tail: blur ? BLUR_ORDER[Math.floor(l.rotor) % 4]! : Math.floor(l.rotor),
    crank: Math.floor(l.flap * 8) % 8,
    wing: c.ground ? 0 : pat[Math.floor(l.flap * pat.length) % pat.length]!,
    pilot: pilotBeat(l.reaction, l.reactT),
    glyph: l.thought,
  };
}

// ---------- characters ----------

export const PILOT_SPRITES = ['hero-b-3h', 'hero-c-3h', 'heroine-b-3h', 'heroine-c-3h'];
/** The lobby's pilot names ('hero-b') map to their 3-heads-tall sprites; anything unknown flies as the first. */
export const pilotSprite = (pilot: string) => PILOT_SPRITES.find(s => s === `${pilot}-3h`) ?? PILOT_SPRITES[0]!;

/** Who can play a fare of each weight: the cast's build matches what the copter feels. */
export const CAST: Record<Weight, string[]> = {
  light: ['youngwoman-a', 'youngwoman-b', 'youngwoman-d', 'mother-a'],
  normal: ['oldman-a', 'oldman-b', 'dinoman-a', 'mother-b'],
  heavy: ['midman-a-v2', 'midman-b-v2', 'pigman-a', 'dinoman-b'],
};
export const castOf = (p: Pick<Passenger, 'id' | 'weight'>) => CAST[p.weight][p.id % CAST[p.weight].length]!;

export interface PassengerPose {
  sprite: string; anim: string; x: number; y: number; flip: boolean; copter: number | null; t: number; alpha: number;
  /** A code bow: how many px the still dips at the head (feet stay put). */
  bow?: number;
  /** In the water: the swim/drown strip anchored on its waterline `drop` px under the surface `line`, cut at the line. */
  swim?: { line: number; drop: number };
  /** Hopping over copter `copter`'s tub rim: `u` 0 on the ground at (x, y), 1 on the seat cushion (the renderer knows where). */
  hop?: { copter: number; u: number };
  /** Under a leaf parachute: how far it is unfolded, 0..1. */
  leaf?: number;
}

/** Passengers whose P6 thank-you take is unusable: they bow in code instead (codeBow). */
export const CODE_BOW = ['youngwoman-d', 'pigman-a', 'youngwoman-a'];
/** The code bow: the front still dips `depth` px and comes back over `frames` frames of `ms`, then stands. */
export const BOW = { depth: 6, frames: 8, ms: 140 };
export function codeBow(t: number): number {
  const k = Math.floor(t * 1000 / BOW.ms);
  return k < 0 || k >= BOW.frames ? 0 : Math.round(BOW.depth * Math.sin(Math.PI * k / (BOW.frames - 1)));
}

/** How high over the straight line a hop arcs, at its middle (px). */
export const HOP_ARC = 34;
/** A hop's feet position, `u` 0..1 from `from` to `to`, on a parabola HOP_ARC over the line between them. */
export const hopPath = (from: Pt, to: Pt, u: number): Pt =>
  [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u - 4 * HOP_ARC * u * (1 - u)];

export type Mood = 'calm' | 'bored' | 'impatient';
/** Seconds of waiting before a passenger gets bored, then impatient. */
export const MOOD = { boredAfter: 8, impatientAfter: TUNING.impatientAfter };
/** How long a passenger has waited, read back from their fare, which drops at a fixed rate from the start. */
export const waited = (p: Pick<Passenger, 'value'>, fare: { start: number; decayPerSecond: number }) => (fare.start - p.value) / fare.decayPerSecond;
export function moodOf(p: Pick<Passenger, 'value'>, fare: { start: number; decayPerSecond: number }): Mood {
  const s = waited(p, fare);
  return s >= MOOD.impatientAfter ? 'impatient' : s >= MOOD.boredAfter ? 'bored' : 'calm';
}
/** The waiting anim for a mood: calm breathes, bored is P1, impatient is P2. (Thanks on delivery is P6.) */
export const MOOD_ANIM: Record<Mood, string> = { calm: 'idle', bored: 'P1', impatient: 'P2' };
export const THANKS_ANIM = 'P6';
/** The badge on a waiting passenger's stop number for a mood: a bit impatient, then very (the cloud shakes too). */
export const MOOD_BADGE: Partial<Record<Mood, Badge>> = { bored: 'hourglass', impatient: 'anger' };
/** Where a dropped passenger starts walking back from, left of the waiting spot (which is at the pad's right end). */
export const WALK_FROM = WALK_IN;

/** Swim and drown strips anchor on their own waterline (their bob is in the art); drowning sinks them up to `sink` px. */
export const SWIM = { sink: 40 };
/** Warnings over a swimmer as their breath runs out: a sweat drop, then "!", then a flashing "!!". */
export function drownGlyph(air: number, drown: number): 'sweat' | 'bang' | 'bang2' {
  return air > drown * 2 / 3 ? 'sweat' : air > drown / 3 ? 'bang' : 'bang2';
}

/**
 * Drawn from the passenger's state and position (host-run in core/passengers): waiting at the end of their pad,
 * breathing, then bored, then impatient (moodOf); boarding and leaving walk towards the copter or the door; thanking
 * plays P6; entering walks in place at the door, fading into it. Walking (dropped) walks back to the waiting spot as the
 * respawn delay runs out. Riding: seated in the copter's rear seat (the copter draws it). Knocked off: tumbling;
 * swimming over to a copter plays the side-view swim (mirrored by direction), treading water and drowning the front-view
 * drown, cut at the water line and sinking as the breath runs out; stunned: a bonk.
 */
/** Waiting for a copter, or riding: they think of their stop. */
const THINKING: readonly Passenger['state'][] = ['emerging', 'waiting', 'boarding', 'walkingBack', 'stunned', 'riding'];
/** A passenger's thought cloud: their stop (`text`) with a mood `badge`, or a symbol alone; `flash`: it blinks (unless still). */
export interface Thought { kind: BubbleKind; text?: string; glyph?: Glyph; badge?: Badge; flash?: boolean }
/**
 * The cloud a passenger shows (user, 2026-12-27): their stop as a Roman numeral, with an hourglass once a bit impatient
 * and the anger mark, shaking, once very; a swimmer's warning; the delivered's thanks, a heart for the perfect tip.
 */
export function bubbleOf(p: Passenger, w: World): Thought | undefined {
  if (p.state === 'swimming' || p.state === 'drowning') { const glyph = drownGlyph(p.air, w.T.overboard.drown); return { kind: 'cloud', glyph, flash: glyph === 'bang2' }; }
  if (p.state === 'thanking') return { kind: 'cloud', glyph: payment(p, w.T).tip > 0 ? 'heart' : 'note' };
  if (!THINKING.includes(p.state)) return undefined;
  const mood = p.state === 'waiting' ? moodOf(p, w.T.fare) : 'calm', badge = MOOD_BADGE[mood];
  return { kind: mood === 'impatient' ? 'shaky' : 'cloud', text: toRoman(p.to), ...(badge ? { badge } : {}) };
}

export function passengerPose(p: Passenger, w: World): PassengerPose {
  const t = w.t + p.id * 0.37, sprite = castOf(p), T = w.T;
  const at = { sprite, x: p.x, y: p.y, flip: false, copter: null, t, alpha: 1 };
  const towards = (x: number) => x < p.x;
  switch (p.state) {
    case 'riding': return { ...at, anim: 'seated', x: 0, y: 0, copter: p.copter };
    case 'walking': return { ...at, anim: 'walk', flip: towards(standX(w, p)) }; // the world walks them home (core/passengers.ts walkHome)
    case 'knocked': return { ...at, anim: 'idle', t: 0, flip: p.vx < 0 };
    case 'floating': return { ...at, x: p.x + Math.round(4 * Math.sin(t * 2.5)), anim: 'idle', t: 0, flip: p.vx < 0, leaf: 1 - p.back / T.overboard.leaf.open };
    case 'landed': { const on = T.overboard.stun - p.back; return { ...at, anim: 'idle', alpha: Math.min(1, Math.max(0, p.back / 0.5)), ...(on < 0.4 ? { leaf: 1 - on / 0.4 } : {}) }; }
    case 'swimming': case 'drowning': {
      const sink = p.air < T.overboard.warn ? (T.overboard.warn - p.air) / T.overboard.warn * SWIM.sink : 0;
      const stroke = p.state === 'swimming' && p.vx !== 0;
      return { ...at, anim: stroke ? 'swim' : 'drown', flip: stroke && p.vx < 0, swim: { line: p.y, drop: Math.round(sink) } };
    }
    case 'stunned': return { ...at, anim: 'idle', t: 0 };
    case 'walkingBack': case 'emerging': return { ...at, anim: 'walk', flip: towards(standX(w, p)) };
    case 'boarding': return { ...at, anim: 'walk', flip: towards(w.copters.find(c => c.id === p.copter)?.x ?? p.x) };
    case 'hopIn': return { ...at, anim: 'walk', t: 0, flip: towards(w.copters.find(c => c.id === p.copter)?.x ?? p.x), hop: { copter: p.copter!, u: 1 - Math.max(0, p.back) / T.walk.hop } };
    case 'hopOut': return { ...at, anim: 'walk', t: 0, flip: towards(doorX(caveByNumber(w.level, p.to))), hop: { copter: p.copter!, u: Math.max(0, p.back) / T.walk.hop } };
    case 'leaving': return { ...at, anim: 'walk', flip: towards(doorX(caveByNumber(w.level, p.to))) };
    case 'thanking': {
      const t = T.walk.thanks - p.back;
      return CODE_BOW.includes(sprite) ? { ...at, anim: 'idle', t: 0, bow: codeBow(t) } : { ...at, anim: THANKS_ANIM, t };
    }
    case 'entering': return { ...at, anim: 'walk', alpha: Math.max(0, p.back / T.walk.enter) };
    case 'waiting': {
      const to = standX(w, p); // stepping aside for a full copter over their spot, or back to it once it is gone
      if (to !== p.x) return { ...at, anim: 'walk', flip: towards(to) };
      return { ...at, anim: MOOD_ANIM[moodOf(p, T.fare)] };
    }
  }
}
