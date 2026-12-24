import type { Copter } from '../core/copter';
import { approach, clamp, type Point } from '../core/geom';
import { PICTURE, placeIn, smallest } from '../core/pair';
import { legDir, standings } from '../core/race';
import { rumbling } from '../core/water';
import type { World } from '../core/world';

/**
 * The part of the world shown. Two pilots on one computer see it at size `z` (1 when missing), drawn at `s` canvas pixels
 * to the world's one: 1, or SMALL or TINY once more would not show on the screen (pairCanvas.ts).
 */
export interface View { x: number; y: number; w: number; h: number; z?: number; s?: number }
export const SMALL = 2 / 3, TINY = 1 / 2;

/**
 * Follows a point, easing towards it, and never shows past the level's edges.
 * `ease` is the share of the gap closed each tick (1 = snap).
 */
export function follow(view: View, target: Point, level: { width: number; height: number }, ease = 0.15): View {
  const want = (t: number, size: number, max: number) => clamp(t - size / 2, 0, Math.max(0, max - size));
  const x = view.x + (want(target.x, view.w, level.width) - view.x) * ease;
  const y = view.y + (want(target.y, view.h, level.height) - view.y) * ease;
  return { ...view, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

/** Room (px) beyond what a copter needs before the picture starts to shrink; how far ahead of a race's leader it shows. */
const ROOM = { x: 110, y: 22 }, AHEAD = 700;
/** Screen px from the picture's top to a copter's middle that keep it clear of the display. */
const CLEAR = 150;
/** Ticks to come that a flying copter's speed is reckoned with, and per tick: shares of the way the size goes down and up, and the most it and the middle may move. */
const EASE = { look: 15, out: 0.08, back: 0.015, dead: 1.06, most: 0.02, slide: 25 };

/**
 * One picture for two pilots on one computer (never split, never sudden): big enough for both, from
 * full size down to the level's `smallest`. It shrinks quickly and grows back slowly, and not at all for a small change, so
 * it does not pump. A crashed copter counts where it will come back. In a race it goes with the leader, and on with the
 * other one once the leader has finished.
 */
export function followPair(view: View, w: World): View {
  const { level, T } = w, race = level.race, flying = race ? standings(w).filter(c => !c.finish) : w.copters, cs = flying.length ? flying : w.copters;
  const at = cs.map(c => placeIn(w, c)), next = cs.map((c, i) => c.dead > 0 ? at[i]! : { x: c.x + c.vx * EASE.look * T.dt, y: c.y + c.vy * EASE.look * T.dt });
  const ahead = race ? [at[0]!.x + legDir(race, cs[0]!.passed) * (AHEAD - PICTURE.side)] : [];
  const span = (ps: readonly Point[]) => {
    const xs = [...ps.map(p => p.x), ...ahead], ys = ps.map(p => p.y);
    return { x0: Math.min(...xs) - PICTURE.side, x1: Math.max(...xs) + PICTURE.side, y0: Math.min(...ys) - PICTURE.top, y1: Math.min(Math.max(...ys) + PICTURE.bottom, race ? Infinity : level.height) };
  };
  const now = span(at), soon = span(next), W = T.screen.w, H = T.screen.h, was = view.z ?? 1;
  const y0 = Math.min(now.y0, soon.y0), y1 = Math.max(now.y1, soon.y1), { flag } = PICTURE;
  const fits = Math.min(W / (Math.max(now.x1, soon.x1) - Math.min(now.x0, soon.x0) + (race ? 0 : 2 * ROOM.x)), H / (y1 - y0 + 2 * ROOM.y),
    (H - flag.h) / (y1 - y0 - PICTURE.top + flag.up + 2 * ROOM.y)); // very small, the flags take up more of the world
  const want = clamp(fits, smallest(level, T), 1), grow = Math.min(1, want === 1 ? 1 : want / EASE.dead);
  const by = want < was ? (want - was) * EASE.out : grow > was ? (grow - was) * EASE.back : 0;
  let z = clamp(was + by, was * (1 - EASE.most), was * (1 + EASE.most));
  if (1 - z < 0.002 && want === 1) z = 1;
  const width = W / z, height = H / z;
  // more than the smallest picture holds (a racer about to be brought back): the leader's end of it
  let cx = (now.x0 + now.x1) / 2;
  const longest = W / PICTURE.smallest;
  if (race && now.x1 - now.x0 > longest) cx = legDir(race, cs[0]!.passed) > 0 ? now.x1 - longest / 2 : now.x0 + longest / 2;
  /** `over`: what it must show above the level, where the display would hide a copter. */
  const along = (from: number, to: number, size: number, max: number, over = 0) => {
    const least = size >= max ? (max - size) / 2 : 0, low = Math.min(least, over);
    const want = size >= max ? low : clamp(to - size / 2, low, max - size), p = approach(from, from + (want - from) * 0.15, EASE.slide);
    return size >= max && low === least && Math.abs(p - least) < 1 ? least : clamp(p, Math.min(from, low), Math.max(least, max - size));
  };
  const over = Math.max(now.y0 + PICTURE.top - CLEAR / z, now.y1 - height);
  return {
    x: along(view.x + (view.w - width) / 2, cx, width, level.width), y: along(view.y + (view.h - height) / 2, (now.y0 + PICTURE.top - Math.max(PICTURE.top, flag.up + flag.h / z) + now.y1) / 2, height, level.height, over), w: width, h: height, z,
  };
}

/** The view to draw with: shaken up to 3 px while water is about to rise (the rumble before it, default). */
export function shake(view: View, w: Pick<World, 'level' | 't'>): View {
  if (!rumbling(w.level, w.t).length) return view;
  const n = Math.floor(w.t * 30);
  const h = Math.imul(n, 2654435761) >>> 0; // a new jolt every 1/30 s
  return { ...view, x: view.x + (h % 7) - 3, y: view.y + ((h >>> 8) % 5) - 2 };
}

/** How far ahead of the copter (px) a race's camera looks, along the leg; `now` swings over to it a little each tick. */
export const aim = (now: number, w: Pick<World, 'level'>, c: Pick<Copter, 'passed'>): number => w.level.race ? approach(now, legDir(w.level.race, c.passed) * 220, 8) : 0;
