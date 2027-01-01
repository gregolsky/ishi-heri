import type { Copter } from '../core/copter';
import type { Level } from '../core/level';
import type { Point } from '../core/geom';
import type { Decor } from './decor';

/**
 * The caves' bats: they sleep in roosts under the rock (decor.ts places them, kind 'roost', v = how many) and are only a
 * picture, worked out on each computer. A copter or its lantern coming near wakes a roost: its bats flutter off for a few
 * seconds and then each finds its own spot again; a roost sleeps on for a while before it can wake again.
 */
export interface Bat { roost: number; home: Point; x: number; y: number; vx: number; vy: number; awake: number; ph: number }

/** How near a copter (or its lantern) wakes a roost (px); how long the bats fly before they head home (s); how long a roost then sleeps (s). */
export const BAT_WAKE = 190, BAT_FLY = 3, BAT_REST = 6;
const SETTLE = 5, FAST = 150, HOME_SPEED = 110, PULL = 420;

export function batsFor(roosts: readonly Decor[]): Bat[] {
  return roosts.flatMap((d, r) => Array.from({ length: d.v ?? 2 }, (_, k) => {
    const n = d.v ?? 2, home = { x: d.x + Math.round((k - (n - 1) / 2) * 18) + (k % 2) * 3, y: d.y + 1 };
    return { roost: r, home, x: home.x, y: home.y, vx: 0, vy: 0, awake: 0, ph: k * 1.7 + r };
  }));
}

export const asleep = (b: Bat) => b.awake <= 0 && b.x === b.home.x && b.y === b.home.y;

export class Bats {
  bats: Bat[] = [];
  private woken: Point[] = [];
  private rest: number[] = [];
  private roosts: Point[] = [];
  private level: Level | null = null;

  /** `decor`: the level's pieces (decorFor, fitted to the rock); a copter near a roost wakes it (its lantern hangs within reach). */
  update(level: Level, decor: readonly Decor[], copters: readonly Pick<Copter, 'x' | 'y' | 'dead'>[], dt: number) {
    if (level !== this.level) {
      const roosts = decor.filter(d => d.kind === 'roost');
      this.level = level; this.bats = batsFor(roosts); this.roosts = roosts.map(d => ({ x: d.x, y: d.y })); this.rest = roosts.map(() => 0); this.woken = [];
    }
    this.rest = this.rest.map(v => Math.max(0, v - dt));
    const points = copters.filter(c => c.dead <= 0);
    this.roosts.forEach((r, i) => {
      const by = points.find(p => Math.hypot(p.x - r.x, p.y - r.y) < BAT_WAKE);
      if (!by || this.rest[i]! > 0) return;
      for (const b of this.bats) if (b.roost === i && b.awake <= 0) {
        const side = Math.sign(b.home.x - by.x) || 1;
        b.awake = BAT_FLY + (b.ph % 1.5); b.vx = side * (90 + (b.ph * 37) % 60); b.vy = 50 + (b.ph * 53) % 50;
      }
      this.rest[i] = BAT_REST; this.woken.push(r);
    });
    for (const b of this.bats) step(b, dt);
  }

  /** The roosts woken since the last call, each told once (their screech). */
  takeWoken(): Point[] { return this.woken.splice(0); }
}

/** One bat's flight: fluttering about while awake, then pulled home; it hangs again within SETTLE px of its spot. */
export function step(b: Bat, dt: number) {
  if (asleep(b)) return;
  b.ph += dt; b.awake -= dt;
  let ax = Math.sin(b.ph * 2.1) * 140, ay = Math.sin(b.ph * 3.3) * 160;
  if (b.awake <= 0) {
    const dx = b.home.x - b.x, dy = b.home.y - b.y, d = Math.hypot(dx, dy);
    if (d < SETTLE) { b.x = b.home.x; b.y = b.home.y; b.vx = b.vy = 0; b.awake = 0; return; }
    ax += dx / d * PULL; ay += dy / d * PULL;
  }
  b.vx += ax * dt; b.vy += ay * dt;
  const sp = Math.hypot(b.vx, b.vy), cap = b.awake > 0 ? FAST : HOME_SPEED;
  if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
  b.x += b.vx * dt; b.y += b.vy * dt;
}

const px = (g: CanvasRenderingContext2D, c: string, x: number, y: number, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const WINGS: readonly (readonly [number, number][])[] = [
  [[2, -2], [3, -3], [4, -4], [5, -5], [6, -6], [7, -6], [8, -7]], [[2, 0], [3, -1], [4, -1], [5, -1], [6, -1], [7, 0], [8, 0]],
  [[2, 1], [3, 2], [4, 3], [5, 3], [6, 4], [7, 5], [8, 5]], [[2, 0], [3, 0], [4, -1], [5, -2], [6, -2], [7, -2], [8, -1]],
];
/**
 * A bat of our own, in 2x2 art pixels: small and soot-dark with a violet edge, a third of a pterodactyl and without its
 * warning colours. Asleep: hanging from its feet, wings wrapped; awake: 4 wing frames. Its eyes glint when a flame is near.
 */
export function drawBat(g: CanvasRenderingContext2D, b: Bat, t: number, lit: boolean, still = false) {
  const B = '#16121e', E = '#3a2e4c', M = '#241c30', eye = lit ? '#ffe680' : '#3a3044';
  g.save(); g.translate(Math.round(b.x / 2) * 2, Math.round(b.y / 2) * 2); g.scale(2, 2);
  if (asleep(b)) {
    px(g, '#4a3e58', -1, 0); px(g, '#4a3e58', 1, 0); // feet on the rock
    px(g, B, -3, 1, 7, 4); px(g, B, -2, 5, 5, 2); px(g, B, -1, 7, 3, 1); // wrapped wings, wide at the shoulders
    px(g, E, -3, 1, 1, 4); px(g, E, -2, 5, 1, 2); px(g, M, -1, 2, 1, 5); px(g, M, 1, 2, 1, 5); px(g, '#4a3e58', -3, 1); px(g, '#4a3e58', 3, 1); // folds, wing claws
    px(g, B, -1, 8, 3, 2); px(g, B, -2, 10); px(g, B, 2, 10); // head, ears down
    px(g, eye, -1, 9); px(g, eye, 1, 9);
  } else {
    if (b.vx < 0) g.scale(-1, 1);
    px(g, B, -1, -1, 3, 5); px(g, B, -1, -3, 1, 2); px(g, B, 1, -3, 1, 2); px(g, eye, 1, 0); px(g, eye, -1, 0); // body, ears up
    for (const [wx, wy] of WINGS[still ? 1 : Math.floor((t + b.ph) * 14) % 4]!) { const d = wx < 7 ? 3 : 2; px(g, M, wx, wy, 1, d); px(g, M, -wx, wy, 1, d); px(g, E, wx, wy); px(g, E, -wx, wy); }
    px(g, B, -1, 3); px(g, B, 1, 3); // feet tucked
  }
  g.restore();
}
