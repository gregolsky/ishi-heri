import { isAlive } from './copter';
import { boxAt, overlaps, type Rect } from './geom';
import type { Spider } from './level';
import { shove } from './ptero';
import type { Tuning } from './tuning';
import { tuningOf } from './upgrades';
import type { System, World } from './world';

/**
 * A spider's knock-out (shared with a guest; the rest is a function of time): sent up at `since` for `time` s (0: never, or
 * back on its round) from height `from`. It climbs to the rock, rests there, then comes down until it meets its round.
 */
export interface SpiderState { since: number; time: number; from: number }

/** Where a spider's round has it at time t: its thread's end (top of its body), and -1 climbing, 1 sliding down, 0 resting. */
export function spiderRound(s: Spider, t: number, T: Tuning): { y: number; dir: -1 | 0 | 1 } {
  const rest = T.spider.rest, travel = (s.low - s.high) / s.speed, round = 2 * (rest + travel);
  const u = (((t + s.phase) % round) + round) % round, ease = (k: number) => (1 - Math.cos(Math.PI * k)) / 2;
  if (u < rest) return { y: s.high, dir: 0 };
  if (u < rest + travel) return { y: s.high + (s.low - s.high) * ease((u - rest) / travel), dir: 1 };
  if (u < 2 * rest + travel) return { y: s.low, dir: 0 };
  return { y: s.low - (s.low - s.high) * ease((u - 2 * rest - travel) / travel), dir: -1 };
}

/** The highest its thread's end goes: just under the rock it hangs from. */
const ceiling = (s: Spider) => s.top + 4;

/**
 * Where it is at t, with its knock-out: climbing (`up`: harmless, dizzy) from where it was hit, then down again at the same
 * pace until it meets its round. A pure function of time and the shared state, so every machine agrees; it never jumps.
 */
export function spiderAt(s: Spider, st: SpiderState, t: number, T: Tuning): { x: number; y: number; dir: -1 | 0 | 1; up: boolean } {
  const round = spiderRound(s, t, T);
  if (st.time <= 0) return { x: s.x, ...round, up: false };
  const v = T.spider.climb, end = st.since + st.time, top = Math.max(ceiling(s), st.from - v * st.time);
  if (t < end) { const y = Math.max(ceiling(s), st.from - v * (t - st.since)); return { x: s.x, y, dir: y > ceiling(s) ? -1 : 0, up: true }; }
  const down = top + v * (t - end);
  return down < round.y ? { x: s.x, y: down, dir: 1, up: false } : { x: s.x, ...round, up: false };
}

/** Its box that shoves, hanging from its thread's end. */
export const spiderBox = (x: number, y: number, T: Tuning): Rect => ({ x: x - T.spider.w / 2, y, w: T.spider.w, h: T.spider.h });

/** Every spider's place now, with its box while it can shove (not while sent up). */
export function spidersNow(w: World) {
  return (w.level.spiders ?? []).map((s, i) => {
    const p = spiderAt(s, w.spiders?.[i] ?? NONE, w.t, w.T);
    return { ...p, box: p.up ? undefined : spiderBox(p.x, p.y, w.T) };
  });
}
const NONE: SpiderState = { since: 0, time: 0, from: 0 };

/** Sends spider i up its thread for `time` s (a stone: the pterodactyl's knock-out; the horn: its time); longer if it already is. */
export function sendUp(w: World, i: number, time: number) {
  const st = w.spiders?.[i], s = w.level.spiders?.[i];
  if (!st || !s) return;
  const now = spiderAt(s, st, w.t, w.T);
  if (now.up) st.time = Math.max(st.time, w.t + time - st.since);
  else Object.assign(st, { since: w.t, time, from: now.y });
}

/**
 * They slide on their threads and shove any copter they touch, sideways away from them, as the pterodactyl does (same
 * event, stamina and push). The horn sends them all up; back on their round, their state is cleared.
 */
export const spiders: System = w => {
  const all = w.level.spiders, st = w.spiders;
  if (!all?.length || !st) return;
  for (const e of w.events) {
    const A = e.type === 'gearUsed' ? tuningOf(w, e.copter).active : null;
    if (A?.id === 'horn') all.forEach((_, i) => sendUp(w, i, A.time));
  }
  spidersNow(w).forEach((p, i) => {
    if (st[i]!.time > 0 && !p.up && p.y === spiderRound(all[i]!, w.t, w.T).y) st[i] = { ...NONE };
    if (!p.box) return;
    for (const c of w.copters) {
      if (!isAlive(c) || c.hurt > 0 || !overlaps(p.box, boxAt(c, w.T.copter.w, w.T.copter.h))) continue;
      const dir = c.x >= p.x ? 1 : -1;
      shove(c, dir, w.T);
      w.events.push({ type: 'pteroHit', copter: c.id, dir });
    }
  });
};
