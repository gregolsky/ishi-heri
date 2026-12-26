/**
 * Moving decorations as pure functions of the game clock (no state, so every machine and every frame agrees):
 * dust devils, sand lifting off floors and spilling off ledge edges, steam from vents, campfire sparks.
 * Each returns whole-pixel dots (or short streaks) to draw this frame.
 */

/** A dot: position (whole px), a colour index into the caller's palette (0 dark .. 2 light), opacity, and streak length (px, default 1). */
export interface Dot { x: number; y: number; c: 0 | 1 | 2; a?: number; len?: number }

const fract = (v: number) => v - Math.floor(v);
const h1 = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/** How tall a dust devil gets (px, its sprite's height): a little over a passenger, small enough never to read as a wind zone that pushes. */
export const DEVIL_H = 95;

/**
 * Where a dust devil on the floor is, wandering about cx within ±range: it grows out of the ground, twists for `life` s,
 * sinks back and rests (null). x is its foot, grow 0..1 how much of it stands, sway how far it leans per px of height.
 */
export function devilAt(cx: number, t: number, seed: number, range = 40, life = 7, rest = 5): { x: number; grow: number; sway: number } | null {
  const cycle = life + rest, tt = t + seed * 3.1, k = Math.floor(tt / cycle), u = (tt - k * cycle) / life;
  if (u >= 1) return null;
  const x = cx + Math.sin(t * 0.45 + seed + k) * range * 0.75 + Math.sin(t * 1.3 + seed * 2) * range * 0.25;
  return { x, grow: Math.min(1, u * 4, (1 - u) * 4), sway: Math.sin(t * 1.3 + seed) * 0.12 };
}

/** The loose sand around a dust devil (its body is a sprite, drawn by the layer): a cloud churning at its foot and grains flung out. */
export function dustDevil(cx: number, y: number, t: number, seed: number, range = 40, life = 7, rest = 5): Dot[] {
  const s = devilAt(cx, t, seed, range, life, rest);
  if (!s) return [];
  const { x: x0, grow } = s, H = DEVIL_H * grow, out: Dot[] = [];
  for (let i = 0; i < 26; i++) { // the cloud at its foot
    const a = t * 3 + i * 0.97, rr = 8 + (i % 4) * 4 + Math.sin(t * 2 + i) * 2;
    out.push({ x: Math.round(x0 + Math.cos(a) * rr), y: Math.round(y - 1 - Math.abs(Math.sin(a)) * (3 + (i % 3))), c: (i % 3 === 0 ? 2 : 1) as 1 | 2, a: 0.7 * grow, len: 3 });
  }
  for (let i = 0; i < 8; i++) { // grains flung out
    const p = fract(t * 0.9 + h1(seed + i * 9)), side = i % 2 ? 1 : -1;
    out.push({ x: Math.round(x0 + side * (16 + p * 28)), y: Math.round(y - H * (0.4 + h1(i) * 0.5) + p * p * 30), c: i % 3 ? 2 : 0, a: (1 - p) * grow, len: 2 });
  }
  return out;
}

/**
 * Sand lifting off a floor from x0 to x1 at y, blown towards dir (+1 right): soft low streaks rise a little, drift and settle;
 * at the downwind ledge edge grains spill over and fall away. `edge` false where the floor meets a wall (nothing spills).
 */
export function sandLift(x0: number, x1: number, y: number, t: number, seed: number, dir: 1 | -1, edge = true): Dot[] {
  const out: Dot[] = [], n = Math.round((x1 - x0) / 4);
  for (let i = 0; i < n; i++) {
    const period = 1.8 + h1(seed + i * 7) * 1.6, ph0 = h1(seed * 3 + i), ph = fract(t / period + ph0), cyc = Math.floor(t / period + ph0);
    const sx = x0 + h1(seed + i * 13 + cyc * 0.37) * (x1 - x0), dist = 30 + h1(i + cyc) * 40, rise = 4 + h1(i * 5 + cyc) * 12;
    const x = sx + dir * dist * ph, yy = y - Math.sin(Math.PI * ph) * rise - 2;
    if (dir > 0 ? x > x1 : x < x0) continue;
    out.push({ x: Math.round(x - (dir > 0 ? 8 : 0)), y: Math.round(yy), c: i % 3 ? 1 : 0, a: 0.75 * Math.sin(Math.PI * ph), len: 6 + (i % 4) * 3 }); // a soft wisp of sand
  }
  if (edge) for (let i = 0; i < 10; i++) { // spilling off the downwind edge
    const p = fract(t * 0.7 + h1(seed * 5 + i)), ex = dir > 0 ? x1 : x0;
    out.push({ x: Math.round(ex + dir * (2 + p * 22 + i % 3)), y: Math.round(y - 2 + p * p * 46), c: i % 2 ? 1 : 2, a: 0.8 * (1 - p), len: 2 });
  }
  return out;
}

/** Steam puffing from a vent at (x, y): grey-white wisps rising about 40 px and fading, never a column that could push. */
export function steam(x: number, y: number, t: number, seed: number): Dot[] {
  const out: Dot[] = [];
  for (let i = 0; i < 14; i++) {
    const p = fract(t * 0.45 + h1(seed + i * 3)), sway = Math.sin(t * 1.5 + i) * p * 6;
    out.push({ x: Math.round(x + sway + (h1(i) - 0.5) * 6 * (1 + p)), y: Math.round(y - 6 - p * 40), c: p < 0.3 ? 2 : 1, a: 0.6 * (1 - p), len: 2 + Math.round(p * 3) });
  }
  return out;
}

/** Sparks rising from a campfire at (x, y): a handful, each living under a second. */
export function sparks(x: number, y: number, t: number, seed: number): Dot[] {
  const out: Dot[] = [];
  for (let i = 0; i < 5; i++) {
    const p = 0.7 + h1(seed + i) * 0.5, ph = fract(t / p + h1(seed * 2 + i)), cyc = Math.floor(t / p + h1(seed * 2 + i));
    out.push({ x: Math.round(x + (h1(i * 3 + cyc) - 0.5) * 14 + Math.sin(ph * 6 + i) * 2), y: Math.round(y - 14 - ph * 26), c: ph < 0.4 ? 2 : ph < 0.75 ? 1 : 0 });
  }
  return out;
}

/**
 * The eyes in a hollow at time t: null while whatever lives there has drawn back (about 5 s in every 23), else whether
 * they are open (a blink of ~0.15 s every 3-7 s, sometimes twice) and which way they look (-1, 0, 1).
 */
export function eyesAt(t: number, seed: number): { open: boolean; look: -1 | 0 | 1 } | null {
  if ((t + h1(seed) * 23) % 23 < 5) return null;
  const P = 3 + h1(seed + 1) * 4, u = (t + h1(seed + 2) * P) % P, twice = h1(seed + Math.floor((t + h1(seed + 2) * P) / P)) < 0.3;
  const open = !(u < 0.15 || (twice && u > 0.3 && u < 0.45));
  const look = Math.floor((t + seed) / 2.5) % 4;
  return { open, look: look === 1 ? -1 : look === 3 ? 1 : 0 };
}

/** How each small animal moves: speed (px/s), seconds per errand, hop height (0: it walks) and hop length (px). */
export const CRITTER: Record<string, { speed: number; period: number; hop: number; step: number }> = {
  lizard: { speed: 70, period: 5, hop: 0, step: 0 }, beetle: { speed: 10, period: 9, hop: 0, step: 0 }, crab: { speed: 18, period: 6, hop: 0, step: 0 },
  hare: { speed: 45, period: 7, hop: 7, step: 22 }, frog: { speed: 28, period: 6, hop: 5, step: 18 }, bird: { speed: 22, period: 5, hop: 2, step: 8 },
};

/**
 * A small animal at time t, a pure function of its range and the clock (every machine sees the same): each errand it
 * goes from where it was to a new spot in [left, right] (dashing, scuttling or hopping), then waits there doing its idle
 * thing. `lift`: px off the ground mid-hop. `frame`: 0 resting, 1 its idle move (a croak, a peck, an ear twitch, a claw
 * snap), 2-3 moving (steps, or up in the hop).
 */
export function critterAt(kind: string, left: number, right: number, t: number, seed: number): { x: number; lift: number; dir: 1 | -1; moving: boolean; frame: number } {
  const m0 = CRITTER[kind] ?? CRITTER.beetle!, reach = m0.speed * m0.period * 0.8, mid = (left + right) / 2; // every errand ends before the next: a longer range would make it jump
  if (right - left > reach) { left = mid - reach / 2; right = mid + reach / 2; }
  const m = m0, off = h1(seed), k = Math.floor(t / m.period + off), u = t - (k - off) * m.period;
  const at = (n: number) => left + h1(seed * 31 + n) * (right - left), from = at(k - 1), to = at(k), dist = Math.abs(to - from), dur = dist / m.speed;
  const moving = u < dur, f = moving ? u / dur : 1, dir: 1 | -1 = to >= from ? 1 : -1, x = Math.round(from + (to - from) * f);
  const lift = moving && m.hop ? Math.round(Math.abs(Math.sin(f * Math.max(1, Math.round(dist / m.step)) * Math.PI)) * m.hop) : 0;
  const frame = moving ? (m.hop ? (lift > 1 ? 2 : 3) : 2 + (Math.floor(t * (kind === 'beetle' ? 6 : 12)) % 2)) : ((t * 1.3 + seed * 5) % 2.2 < 0.5 ? 1 : 0);
  return { x, lift, dir, moving, frame };
}

/** A scared bird's flight: up and away for FLY s (fading over its last half second), and, from `back`, the same path flown home. */
export interface Flight { t0: number; dir: 1 | -1; back?: number }
export const FLY = 2.5;
/** Where a bird of a flight is at t, off its perch (dx, dy), how visible, and which way it faces; null while it is away. */
export function flightAt(fl: Flight, t: number): { dx: number; dy: number; alpha: number; dir: 1 | -1 } | null {
  const u = fl.back !== undefined ? Math.max(0, FLY - (t - fl.back)) : t - fl.t0; // how far along the path out
  if (u >= FLY) return null;
  return { dx: fl.dir * u * 90, dy: -(u * u * 40 + u * 30), alpha: Math.min(1, (FLY - u) / 0.5), dir: fl.back !== undefined ? (-fl.dir as 1 | -1) : fl.dir };
}
